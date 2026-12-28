import { api } from '@/lib/api'

// Typy odpowiadają LectureResponse z API (api/src/modules/lectures/lecture.types.ts).
export type LectureStatus = 'created' | 'transcribing' | 'summarizing' | 'done' | 'failed'

export interface Lecture {
  id: string
  title: string
  /** Przedmiot, np. „Analiza matematyczna”. */
  subject: string | null
  status: LectureStatus
  audio: { contentType: string; sizeBytes: number | null; uploaded: boolean }
  /** Speech-to-Text: start po upload-complete, koniec przy `refresh` (status `done`). */
  transcription: {
    startedAt: string
    finishedAt: string | null
    charCount: number | null
    /** Akapity ze znacznikami czasu (decyzja 027). */
    hasTimestamps: boolean
  } | null
  /** Stan podsumowania Gemini; treść z GET /lectures/:id/summary. */
  summary: { startedAt: string; finishedAt: string | null; model: string | null } | null
  error: { stage: 'transcription' | 'summary'; message: string } | null
  createdAt: string
  updatedAt: string
}

export interface CreatedLecture {
  lecture: Lecture
  /** Adres sesji resumable w GCS: pozwala zapisać tylko to nagranie. Nie logujemy go. */
  upload: { sessionUrl: string }
}

/** Podpisany URL V4 do odsłuchu prosto z Cloud Storage, ważny ok. 30 min. */
export interface AudioUrl {
  url: string
  expiresAt: string
}

export const listLectures = () => api<Lecture[]>('/lectures')

export const getLecture = (id: string) => api<Lecture>(`/lectures/${id}`)

/** Posuwa przetwarzanie (sprawdza operację STT) i zwraca aktualny wykład. */
export const refreshLecture = (id: string) => api<Lecture>(`/lectures/${id}/refresh`, { method: 'POST' })

/**
 * Ponawia etap, który się nie udał albo nie ruszył: transkrypcję (błąd, nagranie sprzed fazy 3)
 * albo podsumowanie (błąd, wykład sprzed fazy 4). Podsumowanie liczy się w tym żądaniu (kilka sekund).
 */
export const retryLecture = (id: string) => api<Lecture>(`/lectures/${id}/retry`, { method: 'POST' })

/** Podsumowanie Gemini (decyzja 024): wstęp, pojęcia, egzamin i zaliczenie (pusta lista, gdy nic nie padło). */
export interface LectureSummary {
  intro: string
  concepts: { term: string; explanation: string }[]
  assessment: { kind: 'egzamin' | 'zaliczenie' | 'termin' | 'inne'; text: string; quote: string }[]
}

export const getSummary = (id: string) => api<LectureSummary>(`/lectures/${id}/summary`)

/** Akapit transkrypcji z czasem w sekundach od początku nagrania (decyzja 027). */
export interface TranscriptSegment {
  start: number
  end: number
  text: string
}

/** `segments: null` dla transkrypcji sprzed znaczników czasu. */
export const getTranscript = (id: string) =>
  api<{ text: string; segments: TranscriptSegment[] | null }>(`/lectures/${id}/transcript`)

/** Ponowna transkrypcja gotowego wykładu, żeby dostał znaczniki czasu (płatna jak pierwsza). */
export const retranscribeLecture = (id: string) => api<Lecture>(`/lectures/${id}/retranscribe`, { method: 'POST' })

export const getAudioUrl = (id: string) => api<AudioUrl>(`/lectures/${id}/audio-url`)

/** Pusty `subject` (albo null) czyści przedmiot. */
export const updateLecture = (id: string, changes: { title?: string; subject?: string | null }) =>
  api<Lecture>(`/lectures/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })

export const createLecture = (input: { title: string; contentType: string; sizeBytes?: number }) =>
  api<CreatedLecture>('/lectures', { method: 'POST', body: JSON.stringify(input) })

export const completeUpload = (id: string) =>
  api<Lecture>(`/lectures/${id}/upload-complete`, { method: 'POST' })

export const deleteLecture = (id: string) => api<void>(`/lectures/${id}`, { method: 'DELETE' })
