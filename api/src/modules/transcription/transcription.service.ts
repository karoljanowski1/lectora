import { v2, type protos } from '@google-cloud/speech';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../../common/config/env.schema.js';
import { PART_OVERLAP_SECONDS } from './audio-splitter.service.js';
import { buildSegments, durationToSeconds, mergeWords, type TimedWord, type TranscriptSegment } from './transcript-segments.js';

export type TranscriptionCheck =
  | { state: 'running'; progressPercent: number | null }
  | { state: 'failed'; message: string }
  /** `outputUris`: JSON-y z wynikiem w `stt-output/`, w kolejności plików wejściowych. */
  | { state: 'succeeded'; outputUris: string[] };

/** Plik JSON zapisany przez BatchRecognize (BatchRecognizeResults). Czasy jako tekst „1.480s”. */
type SttOutputFile = {
  results?: Array<{
    alternatives?: Array<{
      transcript?: string;
      words?: Array<{ word?: string; startOffset?: unknown; endOffset?: unknown }>;
    }>;
  }>;
};

/** Limit usługi: „Number of files is restricted to 5” (komentarz w proto mówi 15; sprawdzone 2026-12-28). */
const MAX_FILES_PER_OPERATION = 5;

/** Tekst do wyszukiwania i dla Gemini oraz akapity z czasem (null: wynik bez czasów słów). */
export type ParsedTranscript = { text: string; segments: TranscriptSegment[] | null };

/**
 * Speech-to-Text v2: `BatchRecognize` w lokalizacji `eu` (decyzje 005 i 023).
 * Operacja trwa minuty, więc tu tylko ją uruchamiamy i sprawdzamy stan; posuwa ją
 * `POST /lectures/:id/refresh` (decyzja 012).
 */
@Injectable()
export class TranscriptionService implements OnModuleDestroy {
  private readonly logger = new Logger(TranscriptionService.name);
  private readonly client: v2.SpeechClient;
  private readonly recognizer: string;
  private readonly model: string;

  constructor(config: ConfigService<Env, true>) {
    const location = config.get('STT_LOCATION', { infer: true });
    // Endpoint regionalny jest wymagany: globalny nie zna lokalizacji `eu` ani jej operacji.
    this.client = new v2.SpeechClient({ apiEndpoint: `${location}-speech.googleapis.com` });
    // `_`: recognizer domyślny, cała konfiguracja przychodzi w żądaniu.
    this.recognizer = `projects/${config.get('GCP_PROJECT_ID', { infer: true })}/locations/${location}/recognizers/_`;
    this.model = config.get('STT_MODEL', { infer: true });
  }

  /**
   * Uruchamia BatchRecognize dla plików `inputUris` z wynikami w folderze `outputUri`: jedna
   * operacja na 5 plików. Zwraca nazwy operacji (LRO) w kolejności plików. Z `wordTimes` każdy plik może mieć do 20 minut, bez do godziny.
   */
  async start(inputUris: string[], outputUri: string, wordTimes: boolean): Promise<string[]> {
    const names: string[] = [];
    for (let i = 0; i < inputUris.length; i += MAX_FILES_PER_OPERATION) {
      names.push(await this.startOne(inputUris.slice(i, i + MAX_FILES_PER_OPERATION), outputUri, wordTimes));
    }
    return names;
  }

  private async startOne(inputUris: string[], outputUri: string, wordTimes: boolean): Promise<string> {
    const [operation] = await this.client.batchRecognize({
      recognizer: this.recognizer,
      config: {
        // WebM/Opus z MediaRecorder, MP4 i inne: Speech sam rozpoznaje format (decyzja 016).
        autoDecodingConfig: {},
        languageCodes: ['pl-PL'],
        model: this.model,
        // Czasy słów: akapity i znaczniki [mm:ss] w transkrypcji (decyzja 027).
        features: { enableAutomaticPunctuation: true, enableWordTimeOffsets: wordTimes },
      },
      files: inputUris.map((uri) => ({ uri })),
      recognitionOutputConfig: { gcsOutputConfig: { uri: outputUri } },
    });
    if (!operation.name) throw new Error('BatchRecognize nie zwrócił nazwy operacji');
    this.logger.log('Start transkrypcji', { operation: operation.name, model: this.model, files: inputUris.length, wordTimes });
    return operation.name;
  }

  /** Stan wszystkich operacji z `start` razem: błąd jednej to błąd całości, wynik dopiero po ostatniej. */
  async check(operationNames: string[], inputUris: string[]): Promise<TranscriptionCheck> {
    const checks = await Promise.all(
      operationNames.map((name, i) =>
        this.checkOne(name, inputUris.slice(i * MAX_FILES_PER_OPERATION, (i + 1) * MAX_FILES_PER_OPERATION)),
      ),
    );
    const outputUris: string[] = [];
    let running: TranscriptionCheck | null = null;
    for (const check of checks) {
      if (check.state === 'failed') return check;
      if (check.state === 'running') running ??= check;
      else outputUris.push(...check.outputUris);
    }
    return running ?? { state: 'succeeded', outputUris };
  }

  private async checkOne(operationName: string, inputUris: string[]): Promise<TranscriptionCheck> {
    const operation = await this.client.checkBatchRecognizeProgress(operationName);
    // gax typuje result i metadata luźno; to są BatchRecognizeResponse i OperationMetadata.
    const metadata = operation.metadata as protos.google.cloud.speech.v2.IOperationMetadata | null;
    const response = operation.result as protos.google.cloud.speech.v2.IBatchRecognizeResponse | null;
    if (!operation.done) {
      const files = metadata?.batchRecognizeMetadata?.transcriptionMetadata;
      const percents = inputUris.map((uri) => files?.[uri]?.progressPercent ?? 0);
      return { state: 'running', progressPercent: percents.reduce((sum, p) => sum + p, 0) / percents.length };
    }
    if (operation.error) {
      return { state: 'failed', message: operation.error.message ?? 'Operacja BatchRecognize zakończona błędem' };
    }
    const outputUris: string[] = [];
    for (const inputUri of inputUris) {
      const fileResult = response?.results?.[inputUri];
      if (!fileResult) return { state: 'failed', message: 'Brak wyniku dla pliku nagrania' };
      if (fileResult.error) {
        return { state: 'failed', message: fileResult.error.message ?? 'Speech-to-Text nie przetworzył nagrania' };
      }
      // `cloudStorageResult.uri` w nowszym API, `uri` w starszym.
      const outputUri = fileResult.cloudStorageResult?.uri ?? fileResult.uri;
      if (!outputUri) return { state: 'failed', message: 'Speech-to-Text nie podał pliku z wynikiem' };
      outputUris.push(outputUri);
    }
    return { state: 'succeeded', outputUris };
  }

  /**
   * Gdy są czasy słów: akapity z `buildSegments`, a tekst to akapity rozdzielone pustą linią.
   * Części dłuższego nagrania (`start` każdej) łączy `mergeWords`.
   * Bez czasów (starsze wyniki): `alternatives[0]` z kolejnych fragmentów jako akapity.
   */
  parseOutput(files: Array<{ json: string; start: number }>): ParsedTranscript {
    const parts = files.map(({ json, start }) => {
      const output = JSON.parse(json) as SttOutputFile;
      const alternatives = (output.results ?? []).map((result) => result.alternatives?.[0]);
      const words: TimedWord[] = alternatives.flatMap((alternative) =>
        (alternative?.words ?? [])
          .filter((w) => w.word?.trim())
          .map((w) => ({
            word: w.word!.trim(),
            start: durationToSeconds(w.startOffset),
            end: durationToSeconds(w.endOffset),
          })),
      );
      return { start, alternatives, words };
    });

    const words = mergeWords(parts, PART_OVERLAP_SECONDS);
    if (words.length > 0) {
      const segments = buildSegments(words);
      return { text: segments.map((segment) => segment.text).join('\n\n'), segments };
    }

    const text = parts
      .flatMap((part) => part.alternatives)
      .map((alternative) => alternative?.transcript?.trim() ?? '')
      .filter(Boolean)
      .join('\n\n');
    return { text, segments: null };
  }

  async onModuleDestroy() {
    await this.client.close();
  }
}
