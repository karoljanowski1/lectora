// Nagrywanie dźwięku z dwóch źródeł (decyzja 026):
// - karta, okno lub ekran wybrane w oknie udostępniania przeglądarki (getDisplayMedia),
//   obraz od razu odrzucamy, zapisujemy tylko audio;
// - mikrofon (getUserMedia), np. wykład na sali.
// Bez Reacta.
// Kawałki idą do onChunk co CHUNK_MS; później podepnie się tu upload (decyzja 019: bez IndexedDB).

const CHUNK_MS = 10_000
const BITS_PER_SECOND = 48_000
const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/mp4']

export type RecordingUnsupportedReason = 'insecure' | 'no-capture' | 'no-media-recorder' | 'no-mime-type'

/** Skąd bierzemy dźwięk. */
export type RecordingSource = 'display' | 'microphone'

/** Wybrane źródło nie ma dźwięku (np. nie zaznaczono „Udostępnij dźwięk”). */
export class NoAudioSelectedError extends Error {
  constructor() {
    super('Wybrane źródło nie udostępnia dźwięku.')
    this.name = 'NoAudioSelectedError'
  }
}

export function pickMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null
}

/** Źródła, które ta przeglądarka umie przechwycić (np. telefony nie mają getDisplayMedia). */
export function getAvailableSources(): RecordingSource[] {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices) return []
  const sources: RecordingSource[] = []
  if (typeof navigator.mediaDevices.getDisplayMedia === 'function') sources.push('display')
  if (typeof navigator.mediaDevices.getUserMedia === 'function') sources.push('microphone')
  return sources
}

/** null, gdy nagrywanie działa (choć jednym źródłem); inaczej powód, dla którego nie zadziała. */
export function getUnsupportedReason(): RecordingUnsupportedReason | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return 'insecure'
  if (getAvailableSources().length === 0) return 'no-capture'
  if (typeof MediaRecorder === 'undefined') return 'no-media-recorder'
  if (!pickMimeType()) return 'no-mime-type'
  return null
}

export type RecordingHandle = {
  stream: MediaStream
  mimeType: string
  /** Zatrzymuje nagrywanie i zwraca całe nagranie (wszystkie kawałki po kolei). */
  stop: () => Promise<Blob>
  /** Przerywa bez składania nagrania (np. przy opuszczeniu strony). */
  abort: () => void
}

export type StartRecordingOptions = {
  source?: RecordingSource
  onChunk?: (chunk: Blob, index: number) => void
  /** Nagrywanie skończyło się samo (zatrzymane udostępnianie, zamknięta karta, błąd). */
  onInterrupted?: () => void
}

export async function startRecording({
  source = 'display',
  onChunk,
  onInterrupted,
}: StartRecordingOptions = {}): Promise<RecordingHandle> {
  const mimeType = pickMimeType()
  if (!mimeType) throw new Error('Ta przeglądarka nie obsługuje nagrywania audio.')

  const stream = source === 'microphone' ? await captureMicrophone() : await captureDisplayAudio()
  return recordStream(stream, mimeType, onChunk, onInterrupted)
}

/**
 * Mikrofon. Przetwarzanie przeglądarki włączone (redukcja echa i szumu, automatyczne wzmocnienie):
 * na sali prowadzący stoi daleko, a STT lepiej radzi sobie z wyrównaną głośnością.
 */
async function captureMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  })
}

async function captureDisplayAudio(): Promise<MediaStream> {
  // Chrome wymaga video: true, żeby pokazać okno wyboru; obraz zaraz zatrzymujemy.
  const captured = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    // Opcje Chrome: dźwięk systemu w wyborze ekranu, bez tej karty na liście,
    // a dźwięk nagrywanej karty dalej słychać w głośnikach.
    systemAudio: 'include',
    selfBrowserSurface: 'exclude',
    suppressLocalAudioPlayback: false,
  } as DisplayMediaStreamOptions)
  captured.getVideoTracks().forEach((track) => track.stop())
  const audioTracks = captured.getAudioTracks()
  if (audioTracks.length === 0) {
    stopTracks(captured)
    throw new NoAudioSelectedError()
  }
  return new MediaStream(audioTracks)
}

function recordStream(
  stream: MediaStream,
  mimeType: string,
  onChunk: StartRecordingOptions['onChunk'],
  onInterrupted: StartRecordingOptions['onInterrupted'],
): RecordingHandle {
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS_PER_SECOND })
  } catch (error) {
    stopTracks(stream)
    throw error
  }

  const chunks: Blob[] = []
  let stopRequested = false
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size === 0) return
    chunks.push(event.data)
    onChunk?.(event.data, chunks.length - 1)
  })

  // Ostatni dataavailable przychodzi tuż przed 'stop', więc blob składamy dopiero tutaj.
  const stopped = new Promise<Blob>((resolve) => {
    recorder.addEventListener('stop', () => {
      stopTracks(stream)
      if (!stopRequested) onInterrupted?.()
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }))
    })
    recorder.addEventListener('error', (event) => {
      // Po błędzie przychodzi jeszcze ostatni dataavailable i 'stop', który składa nagranie.
      console.error('MediaRecorder error', (event as ErrorEvent).error ?? event)
    })
  })

  // „Zatrzymaj udostępnianie”, zamknięta karta albo odłączony mikrofon: kończymy nagranie, żeby nie zgubić kawałków.
  stream.getAudioTracks().forEach((track) =>
    track.addEventListener('ended', () => {
      if (recorder.state !== 'inactive') recorder.stop()
    }),
  )

  try {
    recorder.start(CHUNK_MS)
  } catch (error) {
    stopTracks(stream)
    throw error
  }

  return {
    stream,
    mimeType: recorder.mimeType || mimeType,
    stop: () => {
      stopRequested = true
      if (recorder.state !== 'inactive') recorder.stop()
      return stopped
    },
    abort: () => {
      stopRequested = true
      if (recorder.state !== 'inactive') recorder.stop()
      stopTracks(stream)
    },
  }
}

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop())
}
