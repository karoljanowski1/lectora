import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';

import type { Env } from '../../common/config/env.schema.js';
import { buildSummaryPrompt, SUMMARY_SYSTEM_PROMPT } from './summary.prompt.js';
import { lectureSummaryJsonSchema, lectureSummarySchema, type LectureSummary } from './summary.schema.js';

export type SummaryResult = {
  summary: LectureSummary;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

/** Błąd, po którym ponowienie (retry) ma sens: limit, chwilowa niedostępność. */
export class SummaryTransientError extends Error {}

/** Statusy HTTP Agent Platform, przy których ponawiamy w ramach jednego żądania. */
const TRANSIENT_STATUS = new Set([429, 500, 503, 504]);
const BACKOFF_MS = [2_000, 8_000];
/** Limit jednego wywołania: całość z ponowieniami mieści się w timeoucie Cloud Run (300 s). */
const CALL_TIMEOUT_MS = 90_000;

/**
 * Gemini przez Agent Platform API (`aiplatform.googleapis.com`, dawniej Vertex AI).
 * Uwierzytelnienie przez ADC (konto lectora-api, rola `roles/aiplatform.user`), bez kluczy API.
 */
@Injectable()
export class SummaryService {
  private readonly logger = new Logger(SummaryService.name);
  private readonly ai: GoogleGenAI;
  private readonly model: string;
  private readonly location: string;

  constructor(config: ConfigService<Env, true>) {
    this.model = config.get('GEMINI_MODEL', { infer: true });
    this.location = config.get('GEMINI_LOCATION', { infer: true });
    this.ai = new GoogleGenAI({
      vertexai: true,
      project: config.get('GCP_PROJECT_ID', { infer: true }),
      location: this.location,
    });
  }

  async summarize(input: { title: string; subject: string | null; transcript: string }): Promise<SummaryResult> {
    const started = Date.now();
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await this.ai.models.generateContent({
          model: this.model,
          contents: buildSummaryPrompt(input.title, input.subject, input.transcript),
          config: {
            systemInstruction: SUMMARY_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseJsonSchema: lectureSummaryJsonSchema,
            temperature: 0.2,
            maxOutputTokens: 16_384,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
          },
        });

        const finish = response.candidates?.[0]?.finishReason;
        const text = response.text;
        if (finish === 'MAX_TOKENS') throw new Error('Odpowiedź modelu została ucięta (limit tokenów)');
        if (!text) throw new Error(`Model nie zwrócił podsumowania (finishReason: ${finish ?? 'brak'})`);
        const parsed = lectureSummarySchema.safeParse(JSON.parse(text));
        if (!parsed.success) throw new Error('Odpowiedź modelu niezgodna ze schematem podsumowania');

        const usage = response.usageMetadata;
        this.logger.log('Podsumowanie gotowe', {
          model: response.modelVersion ?? this.model,
          location: this.location,
          ms: Date.now() - started,
          inputTokens: usage?.promptTokenCount,
          outputTokens: usage?.candidatesTokenCount,
          thoughtsTokens: usage?.thoughtsTokenCount,
        });
        return {
          summary: parsed.data,
          model: response.modelVersion ?? this.model,
          inputTokens: usage?.promptTokenCount ?? null,
          outputTokens: usage?.candidatesTokenCount ?? null,
        };
      } catch (error) {
        // ApiError: HTTP od Agent Platform; TypeError/AbortError: sieć albo nasz timeout, też chwilowe.
        const status = error instanceof ApiError ? error.status : undefined;
        const network = !(error instanceof ApiError) && error instanceof Error && ['TypeError', 'AbortError', 'TimeoutError'].includes(error.name);
        if (network || (status !== undefined && TRANSIENT_STATUS.has(status))) {
          if (attempt < BACKOFF_MS.length) {
            this.logger.warn('Gemini chwilowo niedostępne, ponawiam', { status: status ?? (error as Error).name, attempt: attempt + 1 });
            await new Promise((resolve) => setTimeout(resolve, BACKOFF_MS[attempt]));
            continue;
          }
          throw new SummaryTransientError(
            status ? `Gemini chwilowo niedostępne (HTTP ${status}), spróbuj ponownie` : 'Brak połączenia z Gemini, spróbuj ponownie',
          );
        }
        throw error;
      }
    }
  }
}
