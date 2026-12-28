import { useEffect } from 'react'

import { ApiError } from '@/lib/api'
import { refreshLecture, type Lecture } from '@/features/lectures/api'

const POLL_MS = 10_000
const MAX_POLL_MS = 60_000

const isProcessing = (lecture: Lecture) => lecture.status === 'transcribing' || lecture.status === 'summarizing'

/**
 * Polling (decyzja 012): co 10 s POST /refresh, dopóki trwa transkrypcja albo podsumowanie.
 * Pętla setTimeout, żeby kolejne żądanie szło dopiero po odpowiedzi na poprzednie.
 * `onUpdate` i `onNotFound` muszą być stabilne (useCallback), bo ich zmiana zaczyna odliczanie od nowa.
 */
export function useLecturePolling(
  lecture: Lecture | null,
  onUpdate: (lecture: Lecture) => void,
  onNotFound: (id: string) => void,
) {
  const id = lecture && isProcessing(lecture) ? lecture.id : null

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const tick = (delay: number) => {
      timer = setTimeout(() => {
        refreshLecture(id)
          .then((updated) => {
            if (cancelled) return
            onUpdate(updated)
            if (isProcessing(updated)) tick(POLL_MS)
          })
          .catch((error: unknown) => {
            if (cancelled) return
            // Wykład usunięty (np. w innej karcie): koniec. Inny błąd: próbujemy rzadziej, do 1 min.
            if (error instanceof ApiError && error.status === 404) onNotFound(id)
            else tick(Math.min(delay * 2, MAX_POLL_MS))
          })
      }, delay)
    }
    tick(POLL_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, onUpdate, onNotFound])
}
