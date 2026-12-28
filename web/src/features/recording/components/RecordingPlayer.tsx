import { useEffect, useRef, type RefObject } from 'react'

/** Prośba o przewinięcie (np. klik w znacznik czasu); `n` rośnie, żeby ten sam czas zadziałał drugi raz. */
export type SeekRequest = { time: number; n: number }

export type PlaybackState = { playing: boolean; time: number }

// WebM z MediaRecorder (Chrome) nie ma długości w nagłówku, więc <audio> pokazuje
// najpierw 1 s, potem 2, 3… Przewinięcie daleko za koniec zmusza przeglądarkę do
// przeczytania całego pliku; gdy długość jest znana, wracamy na początek.
export function RecordingPlayer({
  src,
  onError,
  seekRequest,
  onPlayback,
  elementRef,
}: {
  src: string
  onError?: () => void
  seekRequest?: SeekRequest | null
  onPlayback?: (state: PlaybackState) => void
  /** Element <audio> dla rodzica (pauza z mini odtwarzacza). */
  elementRef?: RefObject<HTMLAudioElement | null>
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    if (!elementRef) return
    elementRef.current = audioRef.current
    return () => {
      elementRef.current = null
    }
  }, [elementRef, src])
  /** Dokąd wrócić po ustaleniu długości (0 albo czas z prośby, która przyszła w trakcie). */
  const targetRef = useRef(0)
  const fixingRef = useRef(false)
  const onPlaybackRef = useRef(onPlayback)
  useEffect(() => {
    onPlaybackRef.current = onPlayback
  }, [onPlayback])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    fixingRef.current = false
    targetRef.current = 0

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration)) return
      fixingRef.current = true
      audio.currentTime = Number.MAX_SAFE_INTEGER
    }
    const onDurationKnown = () => {
      if (!fixingRef.current || !Number.isFinite(audio.duration)) return
      fixingRef.current = false
      audio.currentTime = targetRef.current
    }
    // Gdy plik jest ucięty i długości nie da się ustalić, i tak wracamy (na początek albo do celu).
    const onSeeked = () => {
      if (!fixingRef.current) return
      fixingRef.current = false
      audio.currentTime = targetRef.current
    }

    audio.addEventListener('loadedmetadata', onLoadedMetadata)
    audio.addEventListener('durationchange', onDurationKnown)
    audio.addEventListener('timeupdate', onDurationKnown)
    audio.addEventListener('seeked', onSeeked)
    // Metadane mogły przyjść, zanim podpięliśmy nasłuch.
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) onLoadedMetadata()
    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
      audio.removeEventListener('durationchange', onDurationKnown)
      audio.removeEventListener('timeupdate', onDurationKnown)
      audio.removeEventListener('seeked', onSeeked)
    }
  }, [src])

  // Klik w znacznik czasu: przewiń i odtwarzaj. W trakcie ustalania długości tylko zapamiętaj cel.
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !seekRequest) return
    targetRef.current = seekRequest.time
    if (!fixingRef.current) audio.currentTime = seekRequest.time
    audio.play().catch(() => {})
  }, [seekRequest])

  const report = () => {
    const audio = audioRef.current
    // Podczas ustalania długości currentTime wskazuje koniec pliku: nie raportujemy.
    if (!audio || fixingRef.current) return
    onPlaybackRef.current?.({ playing: !audio.paused, time: audio.currentTime })
  }

  return (
    <audio
      ref={audioRef}
      controls
      preload="metadata"
      src={src}
      onError={onError}
      onPlay={report}
      onPause={report}
      onTimeUpdate={report}
      onSeeked={report}
      className="w-full"
    />
  )
}
