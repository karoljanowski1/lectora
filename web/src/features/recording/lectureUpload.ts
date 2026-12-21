import { completeUpload, createLecture } from '@/features/lectures/api'
import { ResumableUploader, type UploadProgress } from '@/features/recording/upload'

// Cały upload jednego nagrania: POST /lectures → paczki do GCS → upload-complete
// (docs/flow/record.md, kroki 1, 3 i 4). Bez Reacta, więc trwa dalej po wyjściu ze strony.

export type UploadPhase =
  | 'creating' // POST /lectures
  | 'uploading' // paczki w trakcie nagrywania
  | 'retrying' // błąd sieci, ponawiamy
  | 'finishing' // po stopie: ostatnia paczka i upload-complete
  | 'done'
  | 'failed'

export type UploadState = {
  phase: UploadPhase
  confirmedBytes: number
  totalBytes: number
  lectureId: string | null
  error: string | null
}

export type LectureUpload = {
  push: (chunk: Blob) => void
  /** Wołane po zatrzymaniu nagrywania, gdy wszystkie kawałki są już w push. */
  finish: () => Promise<void>
}

export function startLectureUpload(
  contentType: string,
  onState: (state: UploadState) => void,
): LectureUpload {
  const state: UploadState = { phase: 'creating', confirmedBytes: 0, totalBytes: 0, lectureId: null, error: null }
  let stopped = false
  const emit = (patch: Partial<UploadState>) => {
    Object.assign(state, patch)
    onState({ ...state })
  }

  const uploader = new ResumableUploader((p: UploadProgress) => {
    const phase =
      p.status === 'failed'
        ? 'failed'
        : p.status === 'done'
          ? state.phase // 'done' ustawiamy dopiero po upload-complete
          : p.status === 'retrying'
            ? 'retrying'
            : stopped
              ? 'finishing'
              : state.phase === 'creating'
                ? 'creating'
                : 'uploading'
    emit({ phase, confirmedBytes: p.confirmedBytes, totalBytes: p.totalBytes, error: p.error ?? null })
  })

  const lecture = createLecture({ title: defaultTitle(new Date()), contentType })
    .then(({ lecture, upload }) => {
      emit({ phase: stopped ? 'finishing' : 'uploading', lectureId: lecture.id })
      uploader.start(upload.sessionUrl)
      return lecture.id
    })
    .catch((error: unknown) => {
      const message = `Nie udało się utworzyć wykładu: ${error instanceof Error ? error.message : 'błąd'}`
      uploader.abort(message)
      emit({ phase: 'failed', error: message })
      return null
    })

  emit({})
  return {
    push: (chunk) => uploader.push(chunk),
    finish: async () => {
      stopped = true
      if (state.phase !== 'failed') emit({ phase: 'finishing' })
      const lectureId = await lecture
      if (!lectureId) return
      try {
        await uploader.finish()
        // Obiekt jest już w GCS: potwierdzenie w API ponawiamy kilka razy.
        await withRetry(() => completeUpload(lectureId), 3)
        emit({ phase: 'done', error: null })
      } catch (error) {
        emit({ phase: 'failed', error: error instanceof Error ? error.message : 'Wysyłka nie powiodła się' })
      }
    },
  }
}

async function withRetry<T>(fn: () => Promise<T>, attempts: number): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (error) {
      if (i >= attempts) throw error
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** i))
    }
  }
}

/** Tytuł domyślny z datą, np. „Nagranie 21.12, 14:05” (można go zmienić później). */
function defaultTitle(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `Nagranie ${pad(date.getDate())}.${pad(date.getMonth() + 1)}, ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
