import { Injectable, Logger } from '@nestjs/common';
import { ApiError } from '@google/genai';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

import { StorageService } from '../storage/storage.service.js';
import { storagePaths } from '../storage/storage.paths.js';
import { SummaryService, SummaryTransientError } from '../summary/summary.service.js';
import type { TranscriptSegment } from '../transcription/transcript-segments.js';
import { AudioSplitterService, type AudioPart } from '../transcription/audio-splitter.service.js';
import { TranscriptionService } from '../transcription/transcription.service.js';
import type { LectureDoc, TranscriptionInfo } from './lecture.types.js';
import { LecturesRepository } from './lectures.repository.js';

const errorMessage = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 500);

/** Kody gRPC, po których ponowienie sprawdzania nic nie da (operacja wygasła, brak uprawnień…). */
const PERMANENT_GRPC_CODES = new Set([3 /* INVALID_ARGUMENT */, 5 /* NOT_FOUND */, 7 /* PERMISSION_DENIED */]);

/** Po tym czasie wiszącą transkrypcję można uruchomić od nowa (`retry`). */
const STUCK_AFTER_MS = 60 * 60 * 1000;
/**
 * Rezerwacja startu bez nazwy operacji dłużej niż to = start przerwany (np. restart instancji).
 * Dłużej niż timeout żądania na Cloud Run (5 min), bo start obejmuje podział nagrania.
 */
const START_TIMEOUT_MS = 6 * 60 * 1000;
/**
 * Podsumowanie liczy się w ramach jednego żądania (zwykle kilkanaście sekund). `summarizing`
 * starsze niż to = żądanie przerwane (restart instancji, timeout), następny refresh przejmuje.
 */
const SUMMARY_TAKEOVER_MS = 5 * 60 * 1000;

type Stage = 'transcription' | 'summary';

/** Czy można (ponownie) uruchomić transkrypcję. Sprawdzane w transakcji przy rezerwacji startu. */
export function canStartTranscription(doc: LectureDoc, now = Date.now()): boolean {
  if (!doc.audio.uploadedAt) return false;
  if (doc.status === 'created') return true;
  if (doc.status === 'failed') return doc.error?.stage === 'transcription';
  if (doc.status === 'transcribing' && doc.transcription) {
    return now - doc.transcription.startedAt.toMillis() > STUCK_AFTER_MS;
  }
  return false;
}

/**
 * Ponowna transkrypcja gotowego wykładu sprzed decyzji 027, żeby dostał akapity ze znacznikami
 * czasu. Tylko `done` bez `segmentsPath`. Gotowe podsumowanie zostaje, a przy błędzie wraca
 * poprzednia transkrypcja.
 */
export function canRetranscribe(doc: LectureDoc): boolean {
  return (
    doc.status === 'done' &&
    !!doc.audio.uploadedAt &&
    !!doc.transcription?.transcriptPath &&
    !!doc.transcription.charCount &&
    !doc.transcription.segmentsPath
  );
}

/** Gotowa transkrypcja, do której wracamy, gdy ponowna się nie uda (`failIf`). */
function previousTranscription(doc: LectureDoc): Pick<TranscriptionInfo, 'previous'> {
  if (!doc.transcription) return {};
  const { previous, ...current } = doc.transcription;
  if (previous) return { previous };
  return current.transcriptPath ? { previous: current } : {};
}

/**
 * Czy można (ponownie) zrobić podsumowanie: transkrypcja z tekstem jest gotowa, a podsumowanie
 * się nie udało, nie istnieje (wykłady sprzed fazy 4) albo utknęło w `summarizing`.
 */
export function canStartSummary(doc: LectureDoc, now = Date.now()): boolean {
  if (!doc.transcription?.transcriptPath || !doc.transcription.charCount) return false;
  if (doc.status === 'failed') return doc.error?.stage === 'summary';
  if (doc.status === 'done') return !doc.summary?.finishedAt;
  if (doc.status === 'summarizing' && doc.summary) {
    return now - doc.summary.startedAt.toMillis() > SUMMARY_TAKEOVER_MS;
  }
  return false;
}

/**
 * Przetwarzanie wykładu sterowane żądaniami (decyzja 012): start transkrypcji po
 * `upload-complete`, posuwanie jej przy `refresh`, a po niej podsumowanie Gemini. Bez pracy w tle.
 */
@Injectable()
export class LectureProcessingService {
  private readonly logger = new Logger(LectureProcessingService.name);

  constructor(
    private readonly lectures: LecturesRepository,
    private readonly storage: StorageService,
    private readonly transcription: TranscriptionService,
    private readonly splitter: AudioSplitterService,
    private readonly summaries: SummaryService,
  ) {}

  /**
   * Krok 5: BatchRecognize dla nagrania. Najpierw rezerwacja w transakcji (status
   * `transcribing`, znacznik `startedAt`), dopiero potem wywołanie Speech, więc dwa
   * równoległe żądania nie uruchomią dwóch płatnych operacji. Gdy start się nie uda:
   * `failed` z `error.stage: transcription`; potwierdzony upload zostaje.
   */
  async startTranscription(
    id: string,
    allowed: (doc: LectureDoc) => boolean = canStartTranscription,
  ): Promise<LectureDoc | null> {
    const startedAt = Timestamp.now();
    const reserved = await this.lectures.transition(id, (current) =>
      allowed(current)
        ? {
            status: 'transcribing',
            transcription: { startedAt, ...previousTranscription(current) },
            error: null,
            updatedAt: startedAt,
          }
        : null,
    );
    if (!reserved.doc) return null;
    if (!reserved.applied) return reserved.doc; // ktoś inny już uruchomił albo stan na to nie pozwala

    const doc = reserved.doc;
    const isOurStart = (current: LectureDoc) =>
      current.status === 'transcribing' && current.transcription?.startedAt.isEqual(startedAt) === true;

    const partsPrefix = storagePaths.sttInput(doc.ownerUid, id, startedAt.toMillis());
    let started = false;
    try {
      const retranscribing = !!previousTranscription(doc).previous;
      const { parts, wordTimes } = await this.splitForWordTimes(id, doc, partsPrefix, retranscribing);
      const operationNames = await this.transcription.start(
        (parts ?? [doc.audio]).map(({ path }) => this.storage.gsUri(path)),
        this.storage.gsUri(storagePaths.sttOutput(doc.ownerUid, id)),
        wordTimes,
      );
      started = true;
      const { applied } = await this.lectures.transition(id, (current) =>
        isOurStart(current)
          ? {
              'transcription.operationName': operationNames[0],
              ...(operationNames.length > 1 ? { 'transcription.operationNames': operationNames } : {}),
              ...(parts ? { 'transcription.parts': parts } : {}),
            }
          : null,
      );
      if (!applied && parts) await this.deleteParts(partsPrefix);
    } catch (error) {
      // Po starcie operacji Speech czyta te pliki: wtedy zostają do usunięcia wykładu.
      if (!started) await this.deleteParts(partsPrefix);
      const message = errorMessage(error);
      this.logger.error('Nie udało się uruchomić transkrypcji', { lectureId: id, error: message });
      await this.failIf(id, isOurStart, 'transcription', message, doc);
    }
    return this.lectures.get(id);
  }

  /**
   * Czasy słów działają dla plików do 20 minut, więc dłuższe nagranie dzielimy (decyzja 028).
   * Gdy podział się nie uda, nowe nagranie transkrybujemy bez czasów: tekst jest ważniejszy.
   * Ponowna transkrypcja jest tylko po czasy, więc wtedy błąd idzie dalej.
   */
  private async splitForWordTimes(
    id: string,
    doc: LectureDoc,
    prefix: string,
    timesRequired: boolean,
  ): Promise<{ parts: AudioPart[] | null; wordTimes: boolean }> {
    try {
      return { parts: await this.splitter.split(doc.audio, prefix), wordTimes: true };
    } catch (error) {
      this.logger.error('Nie udało się podzielić nagrania', { lectureId: id, error: errorMessage(error) });
      if (timesRequired) throw new Error('Nie udało się przygotować nagrania do znaczników czasu');
      await this.deleteParts(prefix);
      return { parts: null, wordTimes: false };
    }
  }

  /** Sprzątanie części nagrania; błąd nie może zepsuć transkrypcji. */
  private async deleteParts(prefix: string): Promise<void> {
    await this.storage
      .deletePrefix(prefix)
      .catch((error: unknown) => this.logger.warn('Nie usunięto części nagrania', { prefix, error: errorMessage(error) }));
  }

  /**
   * Krok 6 i 7, przy każdym `refresh`: posuwa transkrypcję, a po niej podsumowanie.
   * `summarizing` porzucone przez przerwane żądanie przejmuje po `SUMMARY_TAKEOVER_MS`.
   */
  async advance(id: string, doc: LectureDoc): Promise<LectureDoc> {
    if (doc.status === 'summarizing') {
      return canStartSummary(doc) ? ((await this.startSummary(id)) ?? doc) : doc;
    }
    return this.advanceTranscription(id, doc);
  }

  /**
   * Krok 7: rezerwuje podsumowanie w transakcji (status `summarizing`, znacznik `startedAt`)
   * i liczy je od razu. Dla `retry` i przejęcia porzuconego `summarizing`.
   */
  async startSummary(id: string): Promise<LectureDoc | null> {
    const startedAt = Timestamp.now();
    const reserved = await this.lectures.transition(id, (current) =>
      canStartSummary(current)
        ? { status: 'summarizing', summary: { startedAt }, error: null, updatedAt: startedAt }
        : null,
    );
    if (!reserved.doc) return null;
    if (!reserved.applied) return reserved.doc;
    return this.runSummary(id, startedAt, reserved.doc);
  }

  /** Krok 6: sprawdza operację STT; po sukcesie zapisuje tekst w buckecie i przechodzi do podsumowania. */
  private async advanceTranscription(id: string, doc: LectureDoc): Promise<LectureDoc> {
    if (doc.status !== 'transcribing' || !doc.transcription) return doc;
    const { operationName, startedAt } = doc.transcription;
    const isThisRun = (current: LectureDoc) =>
      current.status === 'transcribing' && current.transcription?.startedAt.isEqual(startedAt) === true;

    if (!operationName) {
      // Start zarezerwowany, ale nazwa operacji nie dotarła: chwilę czekamy, potem błąd do ponowienia.
      if (Date.now() - startedAt.toMillis() < START_TIMEOUT_MS) return doc;
      return this.failIf(id, isThisRun, 'transcription', 'Start transkrypcji przerwany, spróbuj ponownie', doc);
    }

    const parts = doc.transcription.parts ?? [{ path: doc.audio.path, start: 0 }];
    const cleanUp = async () => {
      if (doc.transcription?.parts) {
        await this.deleteParts(storagePaths.sttInput(doc.ownerUid, id, startedAt.toMillis()));
      }
    };
    let result;
    try {
      result = await this.transcription.check(
        doc.transcription.operationNames ?? [operationName],
        parts.map(({ path }) => this.storage.gsUri(path)),
      );
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code !== undefined && PERMANENT_GRPC_CODES.has(code)) {
        return this.failIf(id, isThisRun, 'transcription', `Nie można sprawdzić transkrypcji: ${errorMessage(error)}`, doc);
      }
      // Chwilowy błąd (sieć, limit): status bez zmian, następny refresh spróbuje znowu.
      this.logger.warn('Nie udało się sprawdzić transkrypcji', { lectureId: id, error: errorMessage(error) });
      return doc;
    }

    if (result.state === 'running') return doc;
    await cleanUp();
    if (result.state === 'failed') {
      this.logger.warn('Transkrypcja nieudana', { lectureId: id, error: result.message });
      return this.failIf(id, isThisRun, 'transcription', result.message, doc);
    }

    let text: string;
    let segments: TranscriptSegment[] | null;
    try {
      const files = await Promise.all(
        result.outputUris.map(async (uri, index) => {
          const outputPath = this.storage.pathFromGsUri(uri);
          if (!outputPath) throw new Error('Wynik transkrypcji poza bucketem nagrań');
          return { json: await this.storage.readText(outputPath), start: parts[index].start };
        }),
      );
      ({ text, segments } = this.transcription.parseOutput(files));
    } catch (error) {
      return this.failIf(id, isThisRun, 'transcription', `Nie udało się odczytać wyniku: ${errorMessage(error)}`, doc);
    }

    // Wykład mógł zostać usunięty w trakcie: wtedy nie odtwarzamy pliku z tekstem.
    const current = await this.lectures.get(id);
    if (!current || !isThisRun(current)) return current ?? doc;

    // Ponowna transkrypcja bez czasów słów (albo pusta) nic nie daje: zostaje poprzednia.
    if (current.transcription?.previous && !segments) {
      return this.failIf(id, isThisRun, 'transcription', 'Speech-to-Text nie zwrócił znaczników czasu', doc);
    }

    const transcriptPath = current.transcription?.previous
      ? storagePaths.retranscript(doc.ownerUid, id)
      : storagePaths.transcript(doc.ownerUid, id);
    // Zapis pliku jest idempotentny, więc dwa równoległe refresh mogą go nadpisać bez szkody.
    await this.storage.writeText(transcriptPath, text);
    const segmentsPath = segments ? storagePaths.transcriptSegments(doc.ownerUid, id) : null;
    if (segments && segmentsPath) await this.storage.writeJson(segmentsPath, segments);

    // Pusta transkrypcja (cisza, sam dźwięk bez mowy): nie ma czego podsumować, od razu `done`.
    const hasText = text.trim().length > 0;
    const now = Timestamp.now();
    // Ponowna transkrypcja wykładu z gotowym podsumowaniem: nie liczymy go drugi raz.
    const needsSummary = hasText && !current.summary?.content;
    const { applied } = await this.lectures.transition(id, (latest) =>
      isThisRun(latest)
        ? {
            status: needsSummary ? 'summarizing' : 'done',
            'transcription.previous': FieldValue.delete(),
            'transcription.finishedAt': now,
            'transcription.transcriptPath': transcriptPath,
            'transcription.charCount': text.length,
            ...(segmentsPath ? { 'transcription.segmentsPath': segmentsPath } : {}),
            ...(needsSummary ? { summary: { startedAt: now } } : {}),
            error: null,
            updatedAt: now,
          }
        : null,
    );
    if (!applied) return (await this.lectures.get(id)) ?? doc;
    this.logger.log('Transkrypcja gotowa', { lectureId: id, charCount: text.length, paragraphs: segments?.length ?? null });
    if (!needsSummary) return (await this.lectures.get(id)) ?? doc;
    // Podsumowanie w tym samym żądaniu: tekst jest już w pamięci, bez czekania na następny refresh.
    return this.runSummary(id, now, (await this.lectures.get(id)) ?? doc, text);
  }

  /**
   * Gemini na całej transkrypcji (decyzja 024), zapis w dokumencie i `done`. Zapis tylko,
   * jeśli wykład nadal należy do tego uruchomienia (`startedAt`), jak przy transkrypcji.
   */
  private async runSummary(id: string, startedAt: Timestamp, doc: LectureDoc, transcript?: string): Promise<LectureDoc> {
    const isThisRun = (current: LectureDoc) =>
      current.status === 'summarizing' && current.summary?.startedAt.isEqual(startedAt) === true;

    try {
      const path = doc.transcription?.transcriptPath;
      if (!path) throw new Error('Brak transkrypcji do podsumowania');
      const text = transcript ?? (await this.storage.readText(path));
      this.logger.log('Start podsumowania', { lectureId: id, charCount: text.length });
      const result = await this.summaries.summarize({ title: doc.title, subject: doc.subject ?? null, transcript: text });

      const now = Timestamp.now();
      const { applied } = await this.lectures.transition(id, (current) =>
        isThisRun(current)
          ? {
              status: 'done',
              'summary.finishedAt': now,
              'summary.model': result.model,
              'summary.content': result.summary,
              'summary.inputTokens': result.inputTokens,
              'summary.outputTokens': result.outputTokens,
              error: null,
              updatedAt: now,
            }
          : null,
      );
      if (!applied) this.logger.warn('Podsumowanie nie zapisane: wykład zmienił się w trakcie', { lectureId: id });
    } catch (error) {
      // Do UI tylko nasze komunikaty; surowy błąd Agent Platform (projekt, model) zostaje w logach.
      const message =
        error instanceof SummaryTransientError
          ? error.message
          : error instanceof ApiError
            ? `Nie udało się utworzyć podsumowania (HTTP ${error.status})`
            : `Nie udało się utworzyć podsumowania: ${errorMessage(error)}`;
      this.logger.error('Podsumowanie nieudane', { lectureId: id, error: errorMessage(error) });
      return this.failIf(id, isThisRun, 'summary', message, doc);
    }
    return (await this.lectures.get(id)) ?? doc;
  }

  /**
   * `failed` tylko wtedy, gdy wykład nadal dotyczy tego uruchomienia (`isRun`). Nieudana ponowna
   * transkrypcja nie psuje wykładu: wraca poprzednia i status `done`, a `error` mówi, co się stało.
   */
  private async failIf(
    id: string,
    isRun: (current: LectureDoc) => boolean,
    stage: Stage,
    message: string,
    fallback: LectureDoc,
  ): Promise<LectureDoc> {
    const now = Timestamp.now();
    await this.lectures.transition(id, (current) => {
      if (!isRun(current)) return null;
      const error = { stage, message, at: now };
      const previous = stage === 'transcription' ? current.transcription?.previous : undefined;
      if (previous) return { status: 'done', transcription: previous, error, updatedAt: now };
      return { status: 'failed', error, updatedAt: now };
    });
    return (await this.lectures.get(id)) ?? fallback;
  }
}
