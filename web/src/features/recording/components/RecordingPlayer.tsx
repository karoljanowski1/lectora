import { useEffect, useRef } from 'react'

// WebM z MediaRecorder (Chrome) nie ma długości w nagłówku, więc <audio> pokazuje
// najpierw 1 s, potem 2, 3… Przewinięcie daleko za koniec zmusza przeglądarkę do
// przeczytania całego pliku; gdy długość jest znana, wracamy na początek.
export function RecordingPlayer({ src, onError }: { src: string; onError?: () => void }) {
  const audioRef = useRef<HTMLAudioElement>(null)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    let fixing = false

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration)) return
      fixing = true
      audio.currentTime = Number.MAX_SAFE_INTEGER
    }
    const onDurationKnown = () => {
      if (!fixing || !Number.isFinite(audio.duration)) return
      fixing = false
      audio.currentTime = 0
    }
    // Gdy plik jest ucięty i długości nie da się ustalić, i tak wracamy na początek.
    const onSeeked = () => {
      if (!fixing) return
      fixing = false
      audio.currentTime = 0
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

  return <audio ref={audioRef} controls preload="metadata" src={src} onError={onError} className="w-full" />
}
