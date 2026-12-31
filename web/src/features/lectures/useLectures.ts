import { useCallback, useEffect, useState } from 'react'

import { listLectures, type Lecture } from '@/features/lectures/api'

// Lista wykładów użytkownika z GET /lectures (Firestore, 50 najnowszych).
// Wspólna dla /lectures i /dashboard.

type ListState =
  | { status: 'loading' }
  | { status: 'ok'; lectures: Lecture[] }
  | { status: 'error'; message: string }

export function useLectures() {
  const [state, setState] = useState<ListState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    listLectures()
      .then((lectures) => !cancelled && setState({ status: 'ok', lectures }))
      .catch((error: unknown) => {
        if (cancelled) return
        setState({ status: 'error', message: error instanceof Error ? error.message : 'Nieznany błąd' })
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const reload = () => {
    setState({ status: 'loading' })
    setReloadKey((key) => key + 1)
  }

  const removeFromList = useCallback((id: string) => {
    setState((prev) =>
      prev.status === 'ok' ? { status: 'ok', lectures: prev.lectures.filter((l) => l.id !== id) } : prev,
    )
  }, [])

  const updateInList = useCallback((lecture: Lecture) => {
    setState((prev) =>
      prev.status === 'ok'
        ? { status: 'ok', lectures: prev.lectures.map((l) => (l.id === lecture.id ? lecture : l)) }
        : prev,
    )
  }, [])

  return { state, reload, updateInList, removeFromList }
}
