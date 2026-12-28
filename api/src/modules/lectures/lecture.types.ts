import type { Timestamp } from 'firebase-admin/firestore';

import type { LectureSummary } from '../summary/summary.schema.js';

/**
 * Cykl życia wykładu (docs/flow/record.md): created → transcribing → summarizing → done,
 * a przy błędzie `failed` z etapem w `error.stage` (decyzje 023 i 024).
 */
export type LectureStatus = 'created' | 'transcribing' | 'summarizing' | 'done' | 'failed';

export type TranscriptionInfo = {
  /** Brak = start zarezerwowany, BatchRecognize jeszcze nie odpowiedział (chwila). */
  operationName?: string;
  /** Wszystkie operacje, gdy części jest więcej niż 5 (decyzja 028); `operationName` to pierwsza. */
  operationNames?: string[];
  startedAt: Timestamp;
  /** Części dłuższego nagrania wysłane do STT (decyzja 028). Brak = cały plik `audio.path`. */
  parts?: Array<{ path: string; start: number }>;
  finishedAt?: Timestamp;
  transcriptPath?: string;
  /** Akapity z czasem (`transcripts/{uid}/{id}.segments.json`). Brak = transkrypcja sprzed decyzji 027. */
  segmentsPath?: string;
  charCount?: number;
  /** Poprzednia gotowa transkrypcja, tylko w trakcie ponownej (decyzja 027): wraca przy błędzie. */
  previous?: Omit<TranscriptionInfo, 'previous'>;
};

/** Dokument `lectures/{id}` w Firestore. Klient go nie widzi (reguły blokują, decyzja 014). */
export type LectureDoc = {
  ownerUid: string;
  title: string;
  /** Przedmiot wpisany przez użytkownika. Brak pola w starszych dokumentach = null. */
  subject?: string | null;
  status: LectureStatus;
  audio: {
    /** Ścieżka obiektu w buckecie: recordings/{uid}/{id}/audio. */
    path: string;
    contentType: string;
    /** Rozmiar zadeklarowany przy wgrywaniu pliku, a po upload-complete rzeczywisty. */
    sizeBytes?: number;
    /** Kiedy upload-complete potwierdził obiekt w buckecie. */
    uploadedAt?: Timestamp;
  };
  /** Speech-to-Text v2 (BatchRecognize). Tekst leży w buckecie, nie w dokumencie (limit 1 MiB). */
  transcription?: TranscriptionInfo;
  /** Podsumowanie Gemini (decyzja 024). Kilka KB, więc w dokumencie, nie w buckecie. */
  summary?: {
    startedAt: Timestamp;
    finishedAt?: Timestamp;
    /** Wersja modelu zwrócona przez Agent Platform (`modelVersion`). */
    model?: string;
    content?: LectureSummary;
    inputTokens?: number | null;
    outputTokens?: number | null;
  };
  /** Ostatni błąd przetwarzania; czyszczony przy ponowieniu. */
  error?: { stage: 'transcription' | 'summary'; message: string; at: Timestamp } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/** To, co API oddaje frontendowi. Bez ścieżki w buckecie i bez uid właściciela. */
export type LectureResponse = {
  id: string;
  title: string;
  subject: string | null;
  status: LectureStatus;
  audio: { contentType: string; sizeBytes: number | null; uploaded: boolean };
  transcription: {
    startedAt: string;
    finishedAt: string | null;
    charCount: number | null;
    /** Czy transkrypcja ma akapity ze znacznikami czasu (decyzja 027). */
    hasTimestamps: boolean;
  } | null;
  /** Stan podsumowania; samą treść zwraca `GET /lectures/:id/summary`. */
  summary: { startedAt: string; finishedAt: string | null; model: string | null } | null;
  error: { stage: 'transcription' | 'summary'; message: string } | null;
  createdAt: string;
  updatedAt: string;
};

export function toLectureResponse(id: string, doc: LectureDoc): LectureResponse {
  return {
    id,
    title: doc.title,
    subject: doc.subject ?? null,
    status: doc.status,
    audio: {
      contentType: doc.audio.contentType,
      sizeBytes: doc.audio.sizeBytes ?? null,
      uploaded: doc.audio.uploadedAt !== undefined,
    },
    transcription: doc.transcription
      ? {
          startedAt: doc.transcription.startedAt.toDate().toISOString(),
          finishedAt: doc.transcription.finishedAt?.toDate().toISOString() ?? null,
          charCount: doc.transcription.charCount ?? null,
          hasTimestamps: doc.transcription.segmentsPath !== undefined,
        }
      : null,
    summary: doc.summary
      ? {
          startedAt: doc.summary.startedAt.toDate().toISOString(),
          finishedAt: doc.summary.finishedAt?.toDate().toISOString() ?? null,
          model: doc.summary.model ?? null,
        }
      : null,
    error: doc.error ? { stage: doc.error.stage, message: doc.error.message } : null,
    createdAt: doc.createdAt.toDate().toISOString(),
    updatedAt: doc.updatedAt.toDate().toISOString(),
  };
}
