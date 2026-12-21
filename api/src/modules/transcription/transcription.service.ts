import { v2, type protos } from '@google-cloud/speech';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../../common/config/env.schema.js';

export type TranscriptionCheck =
  | { state: 'running'; progressPercent: number | null }
  | { state: 'failed'; message: string }
  /** `outputUri`: JSON z wynikiem zapisany przez Speech w `stt-output/`. */
  | { state: 'succeeded'; outputUri: string };

/** Jeden wynik z pliku JSON zapisanego przez BatchRecognize (BatchRecognizeResults). */
type SttOutputFile = { results?: Array<{ alternatives?: Array<{ transcript?: string }> }> };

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

  /** Uruchamia BatchRecognize dla `inputUri` z wynikiem w folderze `outputUri`. Zwraca nazwę operacji (LRO). */
  async start(inputUri: string, outputUri: string): Promise<string> {
    const [operation] = await this.client.batchRecognize({
      recognizer: this.recognizer,
      config: {
        // WebM/Opus z MediaRecorder, MP4 i inne: Speech sam rozpoznaje format (decyzja 016).
        autoDecodingConfig: {},
        languageCodes: ['pl-PL'],
        model: this.model,
        features: { enableAutomaticPunctuation: true },
      },
      files: [{ uri: inputUri }],
      recognitionOutputConfig: { gcsOutputConfig: { uri: outputUri } },
    });
    if (!operation.name) throw new Error('BatchRecognize nie zwrócił nazwy operacji');
    this.logger.log('Start transkrypcji', { operation: operation.name, model: this.model });
    return operation.name;
  }

  async check(operationName: string, inputUri: string): Promise<TranscriptionCheck> {
    const operation = await this.client.checkBatchRecognizeProgress(operationName);
    // gax typuje result i metadata luźno; to są BatchRecognizeResponse i OperationMetadata.
    const metadata = operation.metadata as protos.google.cloud.speech.v2.IOperationMetadata | null;
    const response = operation.result as protos.google.cloud.speech.v2.IBatchRecognizeResponse | null;
    if (!operation.done) {
      const percent = metadata?.batchRecognizeMetadata?.transcriptionMetadata?.[inputUri]?.progressPercent;
      return { state: 'running', progressPercent: typeof percent === 'number' ? percent : null };
    }
    if (operation.error) {
      return { state: 'failed', message: operation.error.message ?? 'Operacja BatchRecognize zakończona błędem' };
    }
    const fileResult = response?.results?.[inputUri];
    if (!fileResult) return { state: 'failed', message: 'Brak wyniku dla pliku nagrania' };
    if (fileResult.error) {
      return { state: 'failed', message: fileResult.error.message ?? 'Speech-to-Text nie przetworzył nagrania' };
    }
    // `cloudStorageResult.uri` w nowszym API, `uri` w starszym.
    const outputUri = fileResult.cloudStorageResult?.uri ?? fileResult.uri;
    if (!outputUri) return { state: 'failed', message: 'Speech-to-Text nie podał pliku z wynikiem' };
    return { state: 'succeeded', outputUri };
  }

  /** Skleja `alternatives[0]` z kolejnych fragmentów w akapity. */
  parseOutput(json: string): string {
    const output = JSON.parse(json) as SttOutputFile;
    return (output.results ?? [])
      .map((result) => result.alternatives?.[0]?.transcript?.trim() ?? '')
      .filter(Boolean)
      .join('\n\n');
  }

  async onModuleDestroy() {
    await this.client.close();
  }
}
