// Wysyłka nagrania na bieżąco do sesji resumable w Cloud Storage (docs/flow/record.md, kroki 3–4).
// Kawałki trzymamy tylko w pamięci (decyzja 019). fetch widzi 308 i nagłówek Range (decyzja 021).

/** GCS wymaga, żeby każda paczka poza ostatnią była wielokrotnością 256 KiB. */
const PACKET = 256 * 1024
const MAX_BACKOFF_MS = 60_000

export type UploadStatus = 'waiting' | 'uploading' | 'retrying' | 'done' | 'failed'

export type UploadProgress = {
  status: UploadStatus
  /** Bajty potwierdzone przez GCS. */
  confirmedBytes: number
  /** Wszystkie bajty przekazane do wysyłki (potwierdzone + w buforze). */
  totalBytes: number
  error?: string
}

class SessionGoneError extends Error {}

export class ResumableUploader {
  private sessionUrl: string | null = null
  /** Niepotwierdzone bajty, od `offset` do końca nagrania. */
  private pending = new Blob()
  private offset = 0
  private finished = false
  private status: UploadStatus = 'waiting'
  private error: string | undefined
  private running = false
  private readonly controller = new AbortController()
  private doneResolvers: Array<{ resolve: () => void; reject: (error: Error) => void }> = []

  private readonly onProgress: (progress: UploadProgress) => void

  constructor(onProgress: (progress: UploadProgress) => void = () => {}) {
    this.onProgress = onProgress
  }

  /** Adres sesji z POST /lectures. Kawałki dodane wcześniej czekają w buforze. */
  start(sessionUrl: string) {
    this.sessionUrl = sessionUrl
    this.setStatus('uploading')
    void this.pump()
  }

  push(chunk: Blob) {
    if (chunk.size === 0) return
    if (this.finished) {
      console.warn('ResumableUploader: kawałek po finish() pominięty', chunk.size)
      return
    }
    this.pending = new Blob([this.pending, chunk])
    this.emit()
    void this.pump()
  }

  /** Koniec nagrania: wysyła resztę z rozmiarem całkowitym i czeka, aż GCS zamknie obiekt. */
  finish(): Promise<void> {
    this.finished = true
    const done = new Promise<void>((resolve, reject) => {
      if (this.status === 'done') return resolve()
      if (this.status === 'failed') return reject(new Error(this.error))
      this.doneResolvers.push({ resolve, reject })
    })
    void this.pump()
    return done
  }

  /** Przerywa wysyłkę (np. nie udało się utworzyć wykładu). Sesja w GCS zostaje niezamknięta. */
  abort(message = 'Wysyłka przerwana') {
    this.fail(message)
    this.controller.abort()
  }

  get progress(): UploadProgress {
    return {
      status: this.status,
      confirmedBytes: this.offset,
      totalBytes: this.offset + this.pending.size,
      error: this.error,
    }
  }

  private async pump() {
    if (this.running || !this.sessionUrl || this.isSettled()) return
    this.running = true
    let attempt = 0
    try {
      while (!this.isSettled()) {
        const sendable = this.finished ? this.pending.size : Math.floor(this.pending.size / PACKET) * PACKET
        if (!this.finished && sendable === 0) break // czekamy na kolejne kawałki

        try {
          await this.sendPacket(sendable)
          attempt = 0
          if (this.status === 'retrying') this.setStatus('uploading')
        } catch (error) {
          if (this.controller.signal.aborted) return
          if (error instanceof SessionGoneError) {
            this.fail('Sesja wysyłki wygasła albo nie istnieje. Pobierz nagranie z tej strony.')
            return
          }
          // Błąd sieci, 5xx albo 429: odczekaj i zapytaj GCS, ile już ma.
          this.setStatus('retrying')
          await sleep(Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS), this.controller.signal)
          attempt += 1
          try {
            await this.syncOffset()
          } catch (syncError) {
            if (syncError instanceof SessionGoneError) {
              this.fail('Sesja wysyłki wygasła albo nie istnieje. Pobierz nagranie z tej strony.')
              return
            }
          }
        }
      }
    } finally {
      this.running = false
    }
  }

  /** Wysyła `size` bajtów od `offset`. Przy finished to ostatnia paczka z rozmiarem całkowitym. */
  private async sendPacket(size: number) {
    const total = this.offset + this.pending.size
    const range = this.finished
      ? size === 0
        ? `bytes */${total}`
        : `bytes ${this.offset}-${this.offset + size - 1}/${total}`
      : `bytes ${this.offset}-${this.offset + size - 1}/*`
    const before = this.offset
    const res = await fetch(this.sessionUrl!, {
      method: 'PUT',
      headers: { 'Content-Range': range },
      body: size > 0 ? this.pending.slice(0, size) : null,
      signal: this.controller.signal,
    })
    this.handleResponse(res)
    // 308 bez postępu: traktujemy jak błąd, żeby nie wysyłać w kółko bez przerwy.
    if (!this.isSettled() && size > 0 && this.offset === before) throw new Error('GCS nie przyjął paczki')
  }

  // PUT bez treści z Content-Range "bytes */*" zwraca, ile bajtów GCS już potwierdził.
  private async syncOffset() {
    const total = this.finished ? String(this.offset + this.pending.size) : '*'
    const res = await fetch(this.sessionUrl!, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes */${total}` },
      signal: this.controller.signal,
    })
    this.handleResponse(res)
  }

  private handleResponse(res: Response) {
    if (res.status === 200 || res.status === 201) {
      this.advanceTo(this.offset + this.pending.size)
      this.setStatus('done')
      this.doneResolvers.forEach(({ resolve }) => resolve())
      this.doneResolvers = []
      return
    }
    if (res.status === 308) {
      // "Range: bytes=0-262143" → potwierdzone 262144 bajty. Brak nagłówka = nic nie przyjęto.
      const match = /bytes=0-(\d+)/.exec(res.headers.get('Range') ?? '')
      this.advanceTo(match ? Number(match[1]) + 1 : 0)
      return
    }
    if (res.status === 404 || res.status === 410) throw new SessionGoneError()
    throw new Error(`GCS ${res.status}`)
  }

  /** Metoda zamiast porównania w miejscu: status zmienia się w trakcie await. */
  private isSettled() {
    return this.status === 'done' || this.status === 'failed'
  }

  private advanceTo(confirmed: number) {
    if (confirmed <= this.offset) return
    this.pending = this.pending.slice(confirmed - this.offset)
    this.offset = confirmed
    this.emit()
  }

  private fail(message: string) {
    if (this.status === 'done' || this.status === 'failed') return
    this.error = message
    this.setStatus('failed')
    this.doneResolvers.forEach(({ reject }) => reject(new Error(message)))
    this.doneResolvers = []
  }

  private setStatus(status: UploadStatus) {
    this.status = status
    this.emit()
  }

  private emit() {
    this.onProgress(this.progress)
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}
