import {
  CheckCircle2Icon,
  CloudUploadIcon,
  DownloadIcon,
  Loader2Icon,
  MicIcon,
  MicOffIcon,
  MonitorUpIcon,
  RefreshCwIcon,
  SquareIcon,
  TriangleAlertIcon,
  UploadIcon,
} from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { UploadState } from '@/features/recording/lectureUpload'
import { RecordingPlayer } from '@/features/recording/components/RecordingPlayer'
import type { RecordingSource, RecordingUnsupportedReason } from '@/features/recording/recorder'
import { useRecorder, type RecorderStatus } from '@/features/recording/useRecorder'
import { cn } from '@/lib/utils'

// Nagrywanie (docs/flow/record.md, krok 2) z wysyłką na bieżąco do Cloud Storage
// (POST /lectures → paczki 256 KiB do sesji resumable → upload-complete; decyzje 018–021).

const UNSUPPORTED_MESSAGES: Record<RecordingUnsupportedReason, string> = {
  insecure: 'Nagrywanie działa tylko na stronie otwartej przez HTTPS (albo na localhost).',
  'no-capture': 'Ta przeglądarka nie pozwala nagrywać ani dźwięku z karty, ani z mikrofonu.',
  'no-media-recorder': 'Ta przeglądarka nie obsługuje nagrywania audio.',
  'no-mime-type': 'Ta przeglądarka nie nagrywa w obsługiwanym formacie (WebM ani MP4).',
}

export function RecordPage() {
  const recorder = useRecorder()
  const { status, unsupported, error, result } = recorder
  const recording = status === 'recording'
  const busy = status === 'starting' || status === 'stopping'
  const bytes = result ? result.blob.size : recorder.recordedBytes
  const upload = recorder.upload
  const uploading = upload !== null && upload.phase !== 'done' && upload.phase !== 'failed'

  return (
    <>
      <h1 className="text-2xl font-semibold">Nagrywanie</h1>

      <div role="status">
        {(recording || uploading) && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
            <TriangleAlertIcon className="size-4 shrink-0" />
            Nie zamykaj karty, dopóki nagrywanie i wysyłka się nie skończą.
          </div>
        )}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <CardTitle>Nowe nagranie</CardTitle>
            <StatusBadge status={status} />
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-8 py-6">
            {unsupported ? (
              <div className="flex w-full flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
                <MicOffIcon className="size-8" />
                <p>{UNSUPPORTED_MESSAGES[unsupported]}</p>
              </div>
            ) : (
              <>
                <SourcePicker
                  sources={recorder.availableSources}
                  value={recorder.source}
                  onChange={recorder.setSource}
                  disabled={recording || busy}
                />

                <div className="font-mono text-5xl font-semibold tabular-nums tracking-tight sm:text-6xl">
                  {formatDuration(recorder.elapsedMs)}
                </div>

                <div className="flex h-12 w-full max-w-md items-center justify-center gap-1" aria-hidden>
                  {recorder.levels.map((level, i) => (
                    <span
                      key={i}
                      className={cn(
                        'w-1.5 rounded-full bg-muted-foreground/25 transition-[height] duration-75',
                        recording && 'bg-primary/70',
                      )}
                      style={{ height: `${Math.max(12, Math.round(level * 100))}%` }}
                    />
                  ))}
                </div>

                {error && (
                  <p role="alert" className="w-full rounded-lg bg-destructive/10 px-4 py-3 text-center text-sm text-destructive">
                    {error}
                  </p>
                )}

                {recording || status === 'stopping' ? (
                  <Button
                    size="lg"
                    variant="destructive"
                    className="h-14 gap-2 rounded-full px-8 text-base"
                    disabled={busy}
                    onClick={() => void recorder.stop()}
                  >
                    {busy ? <Loader2Icon className="size-5 animate-spin" /> : <SquareIcon className="size-5" />}
                    {busy ? 'Kończenie…' : 'Zakończ nagrywanie'}
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    className="h-14 gap-2 rounded-full px-8 text-base"
                    disabled={busy || uploading}
                    title={uploading ? 'Poczekaj, aż poprzednie nagranie się wyśle' : undefined}
                    onClick={() => void recorder.start()}
                  >
                    {busy ? (
                      <Loader2Icon className="size-5 animate-spin" />
                    ) : recorder.source === 'microphone' ? (
                      <MicIcon className="size-5" />
                    ) : (
                      <MonitorUpIcon className="size-5" />
                    )}
                    {busy
                      ? recorder.source === 'microphone'
                        ? 'Łączenie z mikrofonem…'
                        : 'Wybierz źródło…'
                      : result
                        ? 'Nagraj od nowa'
                        : recorder.source === 'microphone'
                          ? 'Nagrywaj z mikrofonu'
                          : 'Wybierz kartę i nagrywaj'}
                  </Button>
                )}

                {result && (
                  <div className="flex w-full flex-col gap-3 rounded-lg border bg-muted/40 p-4">
                    <RecordingPlayer src={result.url} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-muted-foreground">
                        {formatDuration(result.durationMs)} · {formatMegabytes(result.blob.size)} ·{' '}
                        {fileExtension(result.mimeType).toUpperCase()}
                      </span>
                      <div className="flex gap-2">
                        <Button variant="ghost" size="sm" onClick={recorder.reset} disabled={uploading}>
                          Odrzuć
                        </Button>
                        <Button variant="outline" size="sm" className="gap-2" asChild>
                          <a href={result.url} download={downloadName(result.mimeType)}>
                            <DownloadIcon className="size-4" />
                            Pobierz
                          </a>
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t pt-4 text-sm text-muted-foreground">
                  <span>
                    Nagrano{' '}
                    <span className="font-medium text-foreground tabular-nums">{formatMegabytes(bytes)}</span>
                    {upload && (
                      <>
                        {' · '}Wysłano{' '}
                        <span className="font-medium text-foreground tabular-nums">
                          {formatMegabytes(upload.confirmedBytes)}
                        </span>
                      </>
                    )}
                  </span>
                  {upload && <UploadStatus upload={upload} />}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Wgraj plik</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="audio-file">Plik audio</Label>
                <Input id="audio-file" type="file" accept="audio/*" />
              </div>
              <div className="flex flex-col gap-1.5">
                <div
                  role="progressbar"
                  aria-label="Postęp wysyłania"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={0}
                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full w-0 rounded-full bg-primary transition-all" />
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">0%</span>
              </div>
              <Button variant="outline" className="gap-2" disabled>
                <UploadIcon className="size-4" />
                Wyślij
              </Button>
            </CardContent>
          </Card>

        </div>
      </div>
    </>
  )
}

const SOURCE_OPTIONS: { value: RecordingSource; label: string; Icon: typeof MicIcon }[] = [
  { value: 'display', label: 'Karta lub okno', Icon: MonitorUpIcon },
  { value: 'microphone', label: 'Mikrofon', Icon: MicIcon },
]

/** Przełącznik źródła: karta/okno (wykład online) albo mikrofon (sala). */
function SourcePicker({
  sources,
  value,
  onChange,
  disabled,
}: {
  sources: RecordingSource[]
  value: RecordingSource
  onChange: (source: RecordingSource) => void
  disabled: boolean
}) {
  return (
    <div role="radiogroup" aria-label="Źródło dźwięku" className="inline-flex rounded-full border bg-muted/50 p-1">
      {SOURCE_OPTIONS.filter((option) => sources.includes(option.value)).map(({ value: option, label, Icon }) => {
        const selected = option === value
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(option)}
            className={cn(
              'flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
              selected ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        )
      })}
    </div>
  )
}

function StatusBadge({ status }: { status: RecorderStatus }) {
  switch (status) {
    case 'recording':
      return (
        <Badge variant="destructive">
          <span className="size-1.5 animate-pulse rounded-full bg-destructive" />
          Nagrywanie
        </Badge>
      )
    case 'starting':
    case 'stopping':
      return <Badge variant="outline">Chwila…</Badge>
    case 'stopped':
      return <Badge variant="secondary">Nagrane</Badge>
    default:
      return <Badge variant="secondary">Gotowy</Badge>
  }
}

function formatDuration(ms: number) {
  const total = Math.floor(ms / 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`
}

function formatMegabytes(bytes: number) {
  const mb = bytes / (1024 * 1024)
  return `${mb.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
}

function fileExtension(mimeType: string) {
  return mimeType.startsWith('audio/mp4') ? 'm4a' : 'webm'
}

function downloadName(mimeType: string) {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  return `nagranie-${stamp}.${fileExtension(mimeType)}`
}

function UploadStatus({ upload }: { upload: UploadState }) {
  switch (upload.phase) {
    case 'creating':
      return (
        <span className="flex items-center gap-1.5">
          <Loader2Icon className="size-4 animate-spin" />
          Tworzenie wykładu…
        </span>
      )
    case 'uploading':
      return (
        <span className="flex items-center gap-1.5">
          <CloudUploadIcon className="size-4" />
          Wysyłanie na bieżąco
        </span>
      )
    case 'retrying':
      return (
        <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
          <RefreshCwIcon className="size-4 animate-spin" />
          Brak połączenia, ponawiam…
        </span>
      )
    case 'finishing':
      return (
        <span className="flex items-center gap-1.5">
          <Loader2Icon className="size-4 animate-spin" />
          Kończenie wysyłki…
        </span>
      )
    case 'done':
      return (
        <span className="flex items-center gap-1.5 text-primary">
          <CheckCircle2Icon className="size-4" />
          Wysłane, transkrypcja w toku.{' '}
          <Link
            to={upload.lectureId ? `/lectures/${upload.lectureId}` : '/lectures'}
            className="font-medium underline underline-offset-4"
          >
            Otwórz nagranie
          </Link>
        </span>
      )
    case 'failed':
      return (
        <span className="flex items-center gap-1.5 text-destructive" title={upload.error ?? undefined}>
          <TriangleAlertIcon className="size-4" />
          {upload.error ?? 'Wysyłka nie powiodła się'}
        </span>
      )
  }
}
