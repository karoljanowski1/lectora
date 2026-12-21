import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { FileAudioIcon, Loader2Icon, MonitorUpIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { deleteLecture, listLectures, type Lecture } from '@/features/lectures/api'
import { LectureStatusBadge } from '@/features/lectures/components/LectureMeta'
import { formatDate, formatMegabytes, formatName } from '@/features/lectures/format'

// /lectures: lista wykładów użytkownika z GET /lectures (Firestore, 50 najnowszych).

type ListState =
  | { status: 'loading' }
  | { status: 'ok'; lectures: Lecture[] }
  | { status: 'error'; message: string }

export function LecturesPage() {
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

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold">Nagrania</h1>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={reload} disabled={state.status === 'loading'}>
            <RefreshCwIcon className="size-4" />
            Odśwież
          </Button>
          <Button size="sm" className="gap-2" asChild>
            <Link to="/record">
              <MonitorUpIcon className="size-4" />
              Nowe nagranie
            </Link>
          </Button>
        </div>
      </div>

      {state.status === 'loading' && (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      )}

      {state.status === 'error' && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Nie udało się pobrać nagrań: {state.message}
        </p>
      )}

      {state.status === 'ok' && state.lectures.length === 0 && (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-center">
          <FileAudioIcon className="size-8 text-muted-foreground" />
          <p className="font-medium">Nie masz jeszcze nagrań</p>
          <p className="text-sm text-muted-foreground">Nagraj wykład z karty przeglądarki, a pojawi się tutaj.</p>
          <Button size="sm" asChild>
            <Link to="/record">Nagraj pierwszy wykład</Link>
          </Button>
        </div>
      )}

      {state.status === 'ok' && state.lectures.length > 0 && (
        <ul className="flex flex-col gap-3">
          {state.lectures.map((lecture) => (
            <li key={lecture.id}>
              <LectureRow lecture={lecture} onDeleted={removeFromList} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function LectureRow({ lecture, onDeleted }: { lecture: Lecture; onDeleted: (id: string) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const remove = async () => {
    setDeleting(true)
    setError(null)
    try {
      await deleteLecture(lecture.id)
      onDeleted(lecture.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć')
      setDeleting(false)
      setConfirming(false)
    }
  }

  return (
    <Card className="relative py-4 transition-colors hover:bg-muted/40">
      <CardContent className="flex flex-wrap items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileAudioIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Link rozciągnięty na całą kartę; przyciski leżą nad nim (relative z-10). */}
            <Link
              to={`/lectures/${lecture.id}`}
              className="truncate font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {lecture.title}
            </Link>
            <LectureStatusBadge lecture={lecture} />
          </div>
          <span className="text-sm text-muted-foreground">
            {lecture.subject && <span className="font-medium text-foreground/80">{lecture.subject} · </span>}
            {formatDate(lecture.createdAt)}
            {lecture.audio.sizeBytes !== null && ` · ${formatMegabytes(lecture.audio.sizeBytes)}`}
            {` · ${formatName(lecture.audio.contentType)}`}
          </span>
          {error && <span className="relative z-10 text-sm text-destructive">{error}</span>}
        </div>
        {confirming ? (
          <div className="relative z-10 flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Usunąć nagranie?</span>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={deleting}>
              Anuluj
            </Button>
            <Button variant="destructive" size="sm" className="gap-2" onClick={() => void remove()} disabled={deleting}>
              {deleting && <Loader2Icon className="size-4 animate-spin" />}
              Usuń
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            className="relative z-10"
            aria-label={`Usuń „${lecture.title}”`}
            onClick={() => setConfirming(true)}
          >
            <Trash2Icon className="size-4" />
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
