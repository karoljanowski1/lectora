import { useCallback, useEffect, useRef, useState } from 'react'

import {
  NoAudioSelectedError,
  getAvailableSources,
  getUnsupportedReason,
  startRecording,
  type RecordingHandle,
  type RecordingSource,
  type RecordingUnsupportedReason,
} from '@/features/recording/recorder'
import { startLectureUpload, type LectureUpload, type UploadState } from '@/features/recording/lectureUpload'

export const LEVEL_BARS = 32
const TICK_MS = 80

export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'stopping' | 'stopped'

export type RecordingResult = {
  blob: Blob
  url: string
  mimeType: string
  durationMs: number
}

const EMPTY_LEVELS: number[] = Array.from({ length: LEVEL_BARS }, () => 0)

export function useRecorder() {
  const [unsupported] = useState<RecordingUnsupportedReason | null>(getUnsupportedReason)
  const [availableSources] = useState<RecordingSource[]>(getAvailableSources)
  // Domyślnie karta/okno (wykład online); bez getDisplayMedia (telefon) od razu mikrofon.
  const [source, setSourceState] = useState<RecordingSource>(() =>
    getAvailableSources().includes('display') ? 'display' : 'microphone',
  )
  /** Źródło trwającego nagrania (komunikat przy przerwaniu). */
  const activeSourceRef = useRef<RecordingSource>('display')
  const [status, setStatus] = useState<RecorderStatus>('idle')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [recordedBytes, setRecordedBytes] = useState(0)
  const [levels, setLevels] = useState<number[]>(EMPTY_LEVELS)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<RecordingResult | null>(null)
  const [upload, setUpload] = useState<UploadState | null>(null)

  const handleRef = useRef<RecordingHandle | null>(null)
  const startingRef = useRef(false)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)
  const tickRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const resultUrlRef = useRef<string | null>(null)
  const mountedRef = useRef(false)
  const wakeLockPendingRef = useRef(false)
  const stopRef = useRef<(interrupted?: boolean) => Promise<void>>(async () => {})
  const uploadRef = useRef<LectureUpload | null>(null)
  /** Numer nagrania: stan wysyłki starego nagrania nie nadpisze nowego. */
  const generationRef = useRef(0)
  /** Czy trwa wysyłka (do blokady nowego nagrania i „Odrzuć”). */
  const uploadActiveRef = useRef(false)

  // Zwalnia wszystko poza samym nagraniem. Bezpieczne do wołania wielokrotnie.
  const releaseResources = useCallback(() => {
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current)
      tickRef.current = null
    }
    audioCtxRef.current?.close().catch(() => {})
    audioCtxRef.current = null
    wakeLockRef.current?.release().catch(() => {})
    wakeLockRef.current = null
  }, [])

  const revokeResultUrl = useCallback(() => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    resultUrlRef.current = null
  }, [])

  const requestWakeLock = useCallback(async () => {
    if (!navigator.wakeLock || wakeLockPendingRef.current) return
    wakeLockPendingRef.current = true
    try {
      const sentinel = await navigator.wakeLock.request('screen')
      // Nagrywanie skończyło się, zanim przeglądarka dała blokadę.
      if (!handleRef.current || !mountedRef.current) {
        sentinel.release().catch(() => {})
        return
      }
      // Przeglądarka zwalnia blokadę sama, gdy karta jest ukryta.
      sentinel.addEventListener('release', () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null
      })
      wakeLockRef.current = sentinel
    } catch {
      // Brak wake lock nie przerywa nagrywania.
    } finally {
      wakeLockPendingRef.current = false
    }
  }, [])

  const start = useCallback(async () => {
    // Nowe nagranie dopiero po zakończeniu wysyłki poprzedniego.
    if (unsupported || handleRef.current || startingRef.current || uploadActiveRef.current) return
    startingRef.current = true
    setError(null)
    setStatus('starting')

    // Upload tego nagrania. Domknięcie, a nie ref: ostatni kawałek przychodzi już po stopie.
    let lectureUpload: LectureUpload | null = null
    let handle: RecordingHandle
    try {
      activeSourceRef.current = source
      handle = await startRecording({
        source,
        onChunk: (chunk) => {
          setRecordedBytes((bytes) => bytes + chunk.size)
          lectureUpload?.push(chunk)
        },
        onInterrupted: () => void stopRef.current(true),
      })
    } catch (err) {
      if (mountedRef.current) {
        setError(describeStartError(err, source))
        // Anulowany wybór nie kasuje poprzedniego nagrania.
        setStatus(resultUrlRef.current ? 'stopped' : 'idle')
      }
      return
    } finally {
      startingRef.current = false
    }
    // Użytkownik wyszedł ze strony, zanim wybrał źródło.
    if (!mountedRef.current) {
      handle.abort()
      return
    }
    handleRef.current = handle
    startedAtRef.current = performance.now()
    // Poprzednie nagranie zastępujemy dopiero, gdy nowe naprawdę ruszyło.
    revokeResultUrl()
    setResult(null)
    setElapsedMs(0)
    setRecordedBytes(0)
    setLevels(EMPTY_LEVELS)

    // Wysyłka na bieżąco: wykład + sesja resumable, potem paczki z onChunk (pierwszy kawałek po 10 s).
    const generation = ++generationRef.current
    lectureUpload = startLectureUpload(handle.mimeType, (state) => {
      if (mountedRef.current && generationRef.current === generation) setUpload(state)
    })
    uploadRef.current = lectureUpload

    // Wskaźnik poziomu: analyser bez podłączenia do głośników.
    let analyser: AnalyserNode | null = null
    let ctx: AudioContext | null = null
    try {
      ctx = new AudioContext()
      ctx.resume().catch(() => {})
      analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      ctx.createMediaStreamSource(handle.stream).connect(analyser)
      audioCtxRef.current = ctx
    } catch {
      ctx?.close().catch(() => {})
      analyser = null
    }
    const samples = analyser ? new Uint8Array(analyser.fftSize) : null

    tickRef.current = window.setInterval(() => {
      setElapsedMs(performance.now() - startedAtRef.current)
      if (!analyser || !samples) return
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) {
        const v = (sample - 128) / 128
        sum += v * v
      }
      // RMS mowy to zwykle 0.01–0.3, więc wzmacniamy i przycinamy do 0–1.
      const level = Math.min(1, Math.sqrt(sum / samples.length) * 4)
      setLevels((prev) => [...prev.slice(1), level])
    }, TICK_MS)

    setStatus('recording')
    void requestWakeLock()
  }, [unsupported, source, requestWakeLock, revokeResultUrl])

  const stop = useCallback(
    async (interrupted = false) => {
      const handle = handleRef.current
      if (!handle) return
      handleRef.current = null
      const lectureUpload = uploadRef.current
      uploadRef.current = null
      setStatus('stopping')
      const durationMs = performance.now() - startedAtRef.current
      releaseResources()
      try {
        const blob = await handle.stop()
        // Wszystkie kawałki są już w uploaderze: wyślij resztę i potwierdź w API.
        void lectureUpload?.finish()
        if (!mountedRef.current) return
        const url = URL.createObjectURL(blob)
        resultUrlRef.current = url
        setResult({ blob, url, mimeType: handle.mimeType, durationMs })
        setElapsedMs(durationMs)
        setStatus('stopped')
        if (interrupted) {
          setError(
            activeSourceRef.current === 'microphone'
              ? 'Mikrofon przestał działać (odłączony albo zablokowany), więc nagrywanie się skończyło. To, co zdążyło się nagrać, jest niżej.'
              : 'Udostępnianie zostało zatrzymane, więc nagrywanie się skończyło. To, co zdążyło się nagrać, jest niżej.',
          )
        }
      } catch (err) {
        // Recorder padł: i tak domknij wysyłkę tym, co już dotarło.
        void lectureUpload?.finish()
        if (!mountedRef.current) return
        setError((err instanceof Error && err.message) || 'Nie udało się zakończyć nagrywania.')
        setStatus('idle')
      } finally {
        if (mountedRef.current) setLevels(EMPTY_LEVELS)
      }
    },
    [releaseResources],
  )

  useEffect(() => {
    stopRef.current = stop
  }, [stop])

  const reset = useCallback(() => {
    if (handleRef.current || startingRef.current || uploadActiveRef.current) return
    revokeResultUrl()
    setResult(null)
    setElapsedMs(0)
    setRecordedBytes(0)
    setError(null)
    setStatus('idle')
    // Wysyłka trwa dalej w tle; tylko przestajemy ją pokazywać.
    generationRef.current += 1
    setUpload(null)
  }, [revokeResultUrl])

  const isRecording = status === 'recording'
  const isUploading =
    upload !== null && upload.phase !== 'done' && upload.phase !== 'failed'
  useEffect(() => {
    uploadActiveRef.current = isUploading
  }, [isUploading])

  // Zamknięcie karty przerwałoby wysyłkę: ostrzegamy także po stopie, aż upload się skończy.
  useEffect(() => {
    if (!isRecording && !isUploading) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isRecording, isUploading])

  // Ponowny wake lock po powrocie do karty.
  useEffect(() => {
    if (!isRecording) return
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !wakeLockRef.current) void requestWakeLock()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [isRecording, requestWakeLock])

  // Wyjście ze strony: zwolnij zasoby, a trwające nagranie zakończ i wyślij w tle.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      // Wyjście ze strony w trakcie: kończymy nagranie i wysyłamy to, co już jest (w tle).
      const handle = handleRef.current
      const lectureUpload = uploadRef.current
      handleRef.current = null
      uploadRef.current = null
      if (handle) {
        void handle
          .stop()
          .catch(() => {})
          .then(() => lectureUpload?.finish())
      }
      releaseResources()
      revokeResultUrl()
    }
  }, [releaseResources, revokeResultUrl])

  const setSource = useCallback((next: RecordingSource) => {
    // Źródła nie zmieniamy w trakcie nagrywania.
    if (handleRef.current || startingRef.current) return
    setSourceState(next)
  }, [])

  return {
    unsupported,
    availableSources,
    source,
    setSource,
    status,
    elapsedMs,
    recordedBytes,
    levels,
    error,
    result,
    upload,
    isUploading,
    start,
    stop: () => stop(),
    reset,
  }
}

function describeStartError(err: unknown, source: RecordingSource): string {
  if (source === 'microphone' && err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
        return 'Brak dostępu do mikrofonu. Zezwól na mikrofon w ustawieniach strony (ikona obok adresu) i spróbuj jeszcze raz.'
      case 'NotFoundError':
      case 'OverconstrainedError':
        return 'Nie znaleziono mikrofonu. Podłącz mikrofon i spróbuj jeszcze raz.'
      case 'NotReadableError':
      case 'AbortError':
        return 'Mikrofon jest zajęty przez inny program albo niedostępny. Zamknij go i spróbuj jeszcze raz.'
      case 'SecurityError':
        return 'Przeglądarka nie pozwala na dostęp do mikrofonu na tej stronie.'
    }
  }
  if (err instanceof NoAudioSelectedError) {
    return 'Wybrane źródło nie ma dźwięku. W Chrome wybierz kartę i zaznacz „Udostępnij też dźwięk karty”. Firefox i Safari nie nagrywają dźwięku z karty.'
  }
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
        // Anulowane okno wyboru albo zablokowane udostępnianie ekranu.
        return 'Nie wybrano źródła nagrania. Kliknij przycisk jeszcze raz i wybierz kartę.'
      case 'SecurityError':
        return 'Przeglądarka nie pozwala tu na udostępnianie ekranu.'
      case 'NotReadableError':
      case 'NotFoundError':
      case 'InvalidStateError':
      case 'AbortError':
        return 'Nie udało się przechwycić wybranego źródła. Spróbuj jeszcze raz.'
    }
  }
  return (err instanceof Error && err.message) || 'Nie udało się rozpocząć nagrywania.'
}
