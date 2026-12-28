import { useEffect, useMemo, useState } from 'react'
import { CheckIcon, ClockIcon, CopyIcon, Loader2Icon, RotateCcwIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  getLecture,
  getTranscript,
  retranscribeLecture,
  retryLecture,
  type Lecture,
  type TranscriptSegment,
} from '@/features/lectures/api'
import { SearchableText, type TextBlock } from '@/features/lectures/components/SearchableText'

// Tab „Transkrypcja” na /lectures/:id. Status przychodzi z LecturePage (polling refresh),
// a tekst pobieramy z GET /lectures/:id/transcript dopiero, gdy jest gotowy. Akapity mają
// znaczniki czasu (decyzja 027): klik przewija nagranie, a czytany akapit jest podświetlony.

type TextState =
  | { status: 'loading' }
  | { status: 'ok'; text: string; segments: TranscriptSegment[] | null }
  | { status: 'error'; message: string }

/** Odtwarzanie dla transkrypcji: przewinięcie i bieżący czas (null, gdy nie gra). */
export type TranscriptPlayback = { onSeek?: (time: number) => void; playingTime: number | null }

const STUCK_AFTER_MS = 60 * 60 * 1000

/** Aktualny czas odświeżany co `intervalMs` (Date.now w renderze nie jest czysty). */
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Nieznany błąd')

export function TranscriptTab({
  lecture,
  onChange,
  playback,
}: {
  lecture: Lecture
  onChange: (lecture: Lecture) => void
  playback: TranscriptPlayback
}) {
  const ready = lecture.transcription?.finishedAt != null
  return (
    <Card className="overflow-visible">
      <CardContent className="flex flex-col gap-4">
        {ready && lecture.status === 'done' && !!lecture.transcription?.charCount && !lecture.transcription.hasTimestamps && (
          <AddTimestamps lecture={lecture} onChange={onChange} />
        )}
        {ready ? (
          <TranscriptText lectureId={lecture.id} playback={playback} />
        ) : (
          <TranscriptPending lecture={lecture} onChange={onChange} />
        )}
      </CardContent>
    </Card>
  )
}

/** Transkrypcja sprzed znaczników czasu: można ją zrobić od nowa (POST /retranscribe). */
function AddTimestamps({ lecture, onChange }: { lecture: Lecture; onChange: (lecture: Lecture) => void }) {
  const [starting, setStarting] = useState(false)
  const [requestError, setError] = useState<string | null>(null)
  // Nieudana ponowna transkrypcja: wykład zostaje `done` ze starym tekstem, a błąd jest w `error`.
  const error =
    requestError ??
    (lecture.error?.stage === 'transcription' ? `Nie udało się dodać znaczników: ${lecture.error.message}` : null)
  const start = async () => {
    setStarting(true)
    setError(null)
    try {
      onChange(await retranscribeLecture(lecture.id))
    } catch (err) {
      setError(errorMessage(err))
      getLecture(lecture.id).then(onChange, () => {})
    } finally {
      setStarting(false)
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground">
        Ta transkrypcja nie ma akapitów ani znaczników czasu. Można ją zrobić od nowa (kilka minut), podsumowanie
        zostanie.
      </p>
      <Button size="sm" variant="outline" className="shrink-0 gap-2" onClick={() => void start()} disabled={starting}>
        {starting ? <Loader2Icon className="size-4 animate-spin" /> : <ClockIcon className="size-4" />}
        Dodaj znaczniki czasu
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function TranscriptPending({ lecture, onChange }: { lecture: Lecture; onChange: (lecture: Lecture) => void }) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const now = useNow(60_000)

  const start = async () => {
    setStarting(true)
    setError(null)
    try {
      onChange(await retryLecture(lecture.id))
    } catch (err) {
      setError(errorMessage(err))
      // Żądanie mogło dojść do serwera mimo błędu (np. zerwane połączenie): pobieramy aktualny stan.
      getLecture(lecture.id).then(onChange, () => {})
    } finally {
      setStarting(false)
    }
  }

  const startButton = (label: string) => (
    <Button size="sm" variant="outline" className="w-fit gap-2" onClick={() => void start()} disabled={starting}>
      {starting ? <Loader2Icon className="size-4 animate-spin" /> : <RotateCcwIcon className="size-4" />}
      {label}
    </Button>
  )

  let body
  if (!lecture.audio.uploaded) {
    body = <p className="text-sm text-muted-foreground">Nagranie nie dotarło w całości, więc nie ma czego transkrybować.</p>
  } else if (lecture.status === 'transcribing') {
    // Po godzinie backend pozwala uruchomić transkrypcję od nowa (canStartTranscription).
    const stuck =
      lecture.transcription !== null && now - new Date(lecture.transcription.startedAt).getTime() > STUCK_AFTER_MS
    body = (
      <div className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          {stuck ? 'Transkrypcja trwa podejrzanie długo.' : 'Trwa transkrypcja. Może to potrwać kilka minut.'}
        </p>
        {stuck && startButton('Uruchom od nowa')}
      </div>
    )
  } else if (lecture.status === 'failed' && lecture.error?.stage === 'transcription') {
    body = (
      <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm text-destructive">
          Transkrypcja nie powiodła się: {lecture.error.message}
        </p>
        {startButton('Spróbuj ponownie')}
      </div>
    )
  } else {
    // `created` z wysłanym nagraniem: nagrane przed włączeniem transkrypcji.
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">To nagranie nie ma jeszcze transkrypcji.</p>
        {startButton('Transkrybuj')}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {body}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function TranscriptText({ lectureId, playback }: { lectureId: string; playback: TranscriptPlayback }) {
  const [state, setState] = useState<TextState>({ status: 'loading' })
  const blocks = useMemo<TextBlock[] | undefined>(
    () =>
      state.status === 'ok' && state.segments
        ? state.segments.map((segment) => ({ text: segment.text, time: segment.start }))
        : undefined,
    [state],
  )

  useEffect(() => {
    let cancelled = false
    getTranscript(lectureId)
      .then(({ text, segments }) => !cancelled && setState({ status: 'ok', text, segments }))
      .catch((error: unknown) => !cancelled && setState({ status: 'error', message: errorMessage(error) }))
    return () => {
      cancelled = true
    }
  }, [lectureId])

  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <p role="alert" className="text-sm text-destructive">
        Nie udało się pobrać transkrypcji: {state.message}
      </p>
    )
  }
  if (!state.text) {
    return <p className="text-sm text-muted-foreground">W nagraniu nie rozpoznano mowy.</p>
  }
  return (
    <SearchableText
      text={blocks ? undefined : state.text}
      blocks={blocks}
      placeholder="Szukaj w transkrypcji"
      actions={<CopyButton text={state.text} />}
      onTimeClick={playback.onSeek}
      activeTime={playback.playingTime}
    />
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={copied ? 'Skopiowano' : 'Kopiuj transkrypcję'}
      title={copied ? 'Skopiowano' : 'Kopiuj transkrypcję'}
      onClick={() => void copy().catch(() => {})}
    >
      {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
    </Button>
  )
}
