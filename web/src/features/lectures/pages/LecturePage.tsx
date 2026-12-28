import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, AudioLinesIcon, DownloadIcon, FileTextIcon, PauseIcon, PlayIcon, SparklesIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError } from '@/lib/api'
import { getAudioUrl, getLecture, refreshLecture, type AudioUrl, type Lecture } from '@/features/lectures/api'
import { LectureHeader } from '@/features/lectures/components/LectureHeader'
import { SummaryTab } from '@/features/lectures/components/SummaryTab'
import { TranscriptTab } from '@/features/lectures/components/TranscriptTab'
import { formatMegabytes, formatName, formatTime } from '@/features/lectures/format'
import {
  RecordingPlayer,
  type PlaybackState,
  type SeekRequest,
} from '@/features/recording/components/RecordingPlayer'

// /lectures/:id: dane wykładu z GET /lectures/:id i odsłuch prosto z Cloud Storage
// przez podpisany URL z GET /lectures/:id/audio-url (decyzja 022), transkrypcja z polling
// statusu (decyzje 012 i 023), a po niej podsumowanie Gemini (decyzja 024).

const isProcessing = (lecture: Lecture) => lecture.status === 'transcribing' || lecture.status === 'summarizing'

type LectureState =
  | { status: 'loading' }
  | { status: 'ok'; lecture: Lecture }
  | { status: 'not-found' }
  | { status: 'error'; message: string }

type AudioState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; audio: AudioUrl }
  | { status: 'error'; message: string }

const POLL_MS = 10_000

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Nieznany błąd')

export function LecturePage() {
  const { id = '' } = useParams()
  // key: przy przejściu na inny wykład stan zaczyna się od zera.
  return <LectureView key={id} id={id} />
}

function LectureView({ id }: { id: string }) {
  const [state, setState] = useState<LectureState>({ status: 'loading' })
  const [audio, setAudio] = useState<AudioState>({ status: 'idle' })
  const [tab, setTab] = useState('transcript')
  // Znaczniki czasu w transkrypcji (decyzja 027): przewinięcie i stan odtwarzacza z tabu Nagranie.
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null)
  const [playback, setPlayback] = useState<PlaybackState>({ playing: false, time: 0 })
  const audioElementRef = useRef<HTMLAudioElement | null>(null)
  const seek = useCallback((time: number) => setSeekRequest((previous) => ({ time, n: (previous?.n ?? 0) + 1 })), [])
  const audioReady = audio.status === 'ok'
  const transcriptPlayback = useMemo(
    () => ({ onSeek: audioReady ? seek : undefined, playingTime: playback.playing ? playback.time : null }),
    [audioReady, seek, playback],
  )

  useEffect(() => {
    let cancelled = false
    getLecture(id)
      .then((lecture) => !cancelled && setState({ status: 'ok', lecture }))
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof ApiError && error.status === 404) setState({ status: 'not-found' })
        else setState({ status: 'error', message: errorMessage(error) })
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const uploaded = state.status === 'ok' && state.lecture.audio.uploaded
  const processing = state.status === 'ok' && isProcessing(state.lecture)

  const setLecture = useCallback((lecture: Lecture) => setState({ status: 'ok', lecture }), [])

  // Polling (decyzja 012): co 10 s POST /refresh, dopóki trwa transkrypcja albo podsumowanie. Pętla setTimeout,
  // żeby kolejne żądanie szło dopiero po odpowiedzi na poprzednie.
  useEffect(() => {
    if (!processing) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const tick = (delay: number) => {
      timer = setTimeout(() => {
        refreshLecture(id)
          .then((lecture) => {
            if (cancelled) return
            setState({ status: 'ok', lecture })
            if (isProcessing(lecture)) tick(POLL_MS)
          })
          .catch((error: unknown) => {
            if (cancelled) return
            // Wykład usunięty (np. w innej karcie): koniec. Inny błąd: próbujemy rzadziej, do 1 min.
            if (error instanceof ApiError && error.status === 404) setState({ status: 'not-found' })
            else tick(Math.min(delay * 2, 60_000))
          })
      }, delay)
    }
    tick(POLL_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, processing])

  const loadAudio = useCallback(() => {
    setAudio({ status: 'loading' })
    getAudioUrl(id)
      .then((result) => setAudio({ status: 'ok', audio: result }))
      .catch((error: unknown) => setAudio({ status: 'error', message: errorMessage(error) }))
  }, [id])

  useEffect(() => {
    if (!uploaded) return
    let cancelled = false
    getAudioUrl(id)
      .then((result) => !cancelled && setAudio({ status: 'ok', audio: result }))
      .catch((error: unknown) => !cancelled && setAudio({ status: 'error', message: errorMessage(error) }))
    return () => {
      cancelled = true
    }
  }, [id, uploaded])

  // Adres wygasa po ~30 min. Gdy odtwarzacz zgłosi błąd po wygaśnięciu, pobieramy nowy;
  // wcześniejszy błąd (np. zepsuty plik) pokazujemy, żeby nie pytać API w pętli.
  const onPlayerError = () => {
    if (audio.status !== 'ok') return
    if (Date.now() >= new Date(audio.audio.expiresAt).getTime() - 60_000) {
      // Nowy odtwarzacz wykona seekRequest przy montowaniu: ma wrócić tam, gdzie grał,
      // a nie do ostatnio klikniętego znacznika.
      const element = audioElementRef.current
      if (element && !element.paused) seek(element.currentTime)
      else setSeekRequest(null)
      loadAudio()
    } else {
      setSeekRequest(null)
      setAudio({ status: 'error', message: 'Przeglądarka nie mogła odtworzyć tego nagrania.' })
    }
  }

  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    )
  }

  if (state.status === 'not-found' || state.status === 'error') {
    return (
      <div className="flex flex-col items-start gap-4">
        <BackLink />
        <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {state.status === 'not-found'
            ? 'Nie ma takiego nagrania albo nie należy do Ciebie.'
            : `Nie udało się pobrać nagrania: ${state.message}`}
        </p>
      </div>
    )
  }

  const { lecture } = state

  return (
    <>
      <BackLink />
      <LectureHeader lecture={lecture} onChange={setLecture} />

      {/* forceMount: przełączenie tabu nie zatrzymuje odtwarzania ani nie kasuje wyszukiwania. */}
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="recording">
            <AudioLinesIcon />
            Nagranie
          </TabsTrigger>
          <TabsTrigger value="transcript">
            <FileTextIcon />
            Transkrypcja
          </TabsTrigger>
          <TabsTrigger value="summary">
            <SparklesIcon />
            Podsumowanie
          </TabsTrigger>
        </TabsList>

        <TabsContent value="recording" forceMount className="data-[state=inactive]:hidden">
          <Card>
            <CardContent className="flex flex-col gap-3">
              {!lecture.audio.uploaded && (
                <p className="text-sm text-muted-foreground">
                  Nagranie nie dotarło w całości (np. karta została zamknięta w trakcie wysyłki).
                </p>
              )}
              {lecture.audio.uploaded && (audio.status === 'idle' || audio.status === 'loading') && (
                <Skeleton className="h-14 w-full rounded-full" />
              )}
              {audio.status === 'error' && (
                <div className="flex flex-wrap items-center gap-3">
                  <p role="alert" className="text-sm text-destructive">
                    Nie udało się wczytać nagrania: {audio.message}
                  </p>
                  <Button variant="outline" size="sm" onClick={loadAudio}>
                    Spróbuj ponownie
                  </Button>
                </div>
              )}
              {audio.status === 'ok' && (
                <>
                  <RecordingPlayer
                    src={audio.audio.url}
                    onError={onPlayerError}
                    seekRequest={seekRequest}
                    onPlayback={setPlayback}
                    elementRef={audioElementRef}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>
                      {lecture.audio.sizeBytes !== null && `${formatMegabytes(lecture.audio.sizeBytes)} · `}
                      {formatName(lecture.audio.contentType)}
                    </span>
                    <Button variant="ghost" size="sm" className="gap-2" asChild>
                      <a href={audio.audio.url} target="_blank" rel="noreferrer">
                        <DownloadIcon className="size-4" />
                        Otwórz plik
                      </a>
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="transcript" forceMount className="data-[state=inactive]:hidden">
          <TranscriptTab lecture={lecture} onChange={setLecture} playback={transcriptPlayback} />
        </TabsContent>

        <TabsContent value="summary" forceMount className="data-[state=inactive]:hidden">
          <SummaryTab lecture={lecture} onChange={setLecture} />
        </TabsContent>
      </Tabs>

      {/* Mini odtwarzacz: po kliknięciu znacznika czasu nagranie gra w ukrytym tabie Nagranie. */}
      {tab !== 'recording' && (playback.playing || playback.time > 0) && audioReady && (
        <div className="fixed right-4 bottom-4 z-20 flex items-center gap-1 rounded-full border bg-background/95 py-1 pr-3 pl-1 shadow-lg backdrop-blur">
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            aria-label={playback.playing ? 'Pauza' : 'Odtwarzaj'}
            onClick={() => {
              const element = audioElementRef.current
              if (!element) return
              if (element.paused) element.play().catch(() => {})
              else element.pause()
            }}
          >
            {playback.playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
          </Button>
          <button
            type="button"
            className="font-mono text-sm tabular-nums hover:underline"
            title="Pokaż odtwarzacz"
            onClick={() => setTab('recording')}
          >
            {formatTime(playback.time)}
          </button>
        </div>
      )}
    </>
  )
}

function BackLink() {
  return (
    <Button variant="ghost" size="sm" className="-ml-2 w-fit gap-2" asChild>
      <Link to="/lectures">
        <ArrowLeftIcon className="size-4" />
        Nagrania
      </Link>
    </Button>
  )
}
