import type { ReactNode } from 'react'
import {
  AudioWaveformIcon,
  CircleHelpIcon,
  FileAudioIcon,
  FileTextIcon,
  LaptopIcon,
  MicIcon,
  SparklesIcon,
  SquareIcon,
  UploadIcon,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '@/lib/utils'

/** Trzy panele pod hero: nagrywanie w przeglądarce → schemat źródło → Lectora → wynik → przykładowe podsumowanie. */
export function FlowPanels() {
  return (
    <section className="mx-auto mt-16 grid max-w-6xl gap-4 lg:grid-cols-[1fr_1.15fr_1fr]">
      <RecorderPanel />
      <PipelinePanel />
      <SummaryPanel />
    </section>
  )
}

function Panel({ children, caption, className }: { children: ReactNode; caption: string; className?: string }) {
  return (
    <div className={cn('flex flex-col justify-between gap-8 rounded-3xl border bg-background p-6', className)}>
      {children}
      <p className="text-sm text-muted-foreground">{caption}</p>
    </div>
  )
}

const LEVELS = [0.35, 0.6, 0.85, 0.5, 0.95, 0.7, 0.4, 0.8, 0.55, 0.3, 0.65, 0.9, 0.45, 0.25, 0.15, 0.1]

function RecorderPanel() {
  return (
    <Panel caption="Nagrywasz wykład w przeglądarce i wysyłasz go jednym kliknięciem.">
      <div className="flex flex-col gap-5">
        <div className="flex gap-1.5" aria-hidden>
          <span className="size-3 rounded-full bg-muted-foreground/25" />
          <span className="size-3 rounded-full bg-muted-foreground/25" />
          <span className="size-3 rounded-full bg-muted-foreground/25" />
        </div>
        <div>
          <p className="font-medium">Bazy danych — wykład 7</p>
          <p className="mt-1 flex items-center gap-2 font-mono text-sm text-red-600">
            <span className="size-2 animate-pulse rounded-full bg-red-600" />
            REC 00:12:41
          </p>
        </div>
        <div className="flex h-10 items-center gap-1" aria-label="Poziom dźwięku">
          {LEVELS.map((l, i) => (
            <span
              key={i}
              className={cn('w-1.5 rounded-full', i < 12 ? 'bg-primary' : 'bg-muted')}
              style={{ height: `${Math.round(l * 100)}%` }}
            />
          ))}
        </div>
        <div className="flex gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground">
            <SquareIcon className="size-3.5 fill-current" /> Zakończ
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm text-muted-foreground">
            <UploadIcon className="size-3.5" /> Wgraj plik
          </span>
        </div>
        <p className="text-sm text-muted-foreground">✓ Wysłano: Bazy danych W7</p>
      </div>
    </Panel>
  )
}

function Node({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <span className="flex size-14 items-center justify-center rounded-2xl border bg-background shadow-xs">
        <Icon className="size-6 text-primary" />
      </span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  )
}

/** Przerywane linie z trzech kolumn do środka (direction="down") albo ze środka do trzech kolumn ("up"). */
function Connectors({ direction }: { direction: 'down' | 'up' }) {
  const [top, bottom] = direction === 'down' ? [0, 40] : [40, 0]
  return (
    <svg viewBox="0 0 300 40" preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
      {[50, 150, 250].map((x) => (
        <path
          key={x}
          d={`M${x} ${top} C ${x} 20, 150 20, 150 ${bottom}`}
          fill="none"
          className="stroke-primary/40"
          strokeWidth="1.5"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

function PipelinePanel() {
  return (
    <Panel caption="Nagranie z mikrofonu albo gotowy plik: transkrypcja, podsumowanie i pytania do powtórki.">
      <div className="flex flex-col">
        <div className="grid grid-cols-3">
          <Node icon={MicIcon} label="mikrofon" />
          <Node icon={LaptopIcon} label="przeglądarka" />
          <Node icon={FileAudioIcon} label="plik audio" />
        </div>
        <Connectors direction="down" />
        <div className="mx-auto flex items-center gap-3 rounded-2xl bg-primary py-3 pl-3 pr-6 text-primary-foreground ring-6 ring-primary/15">
          <span className="flex size-11 items-center justify-center rounded-xl bg-white/15">
            <AudioWaveformIcon className="size-6" />
          </span>
          <span className="text-left leading-tight">
            <span className="block text-lg font-medium">Lectora</span>
            <span className="text-sm opacity-80">STT + Gemini</span>
          </span>
        </div>
        <Connectors direction="up" />
        <div className="grid grid-cols-3">
          <Node icon={FileTextIcon} label="transkrypcja" />
          <Node icon={SparklesIcon} label="podsumowanie" />
          <Node icon={CircleHelpIcon} label="powtórka" />
        </div>
      </div>
    </Panel>
  )
}

function SummaryPanel() {
  return (
    <Panel caption="Po nagraniu: transkrypcja i podsumowanie w panelu.">
      <div className="flex flex-col gap-5">
        <div>
          <p className="text-lg font-medium">Bazy danych — wykład 7</p>
          <p className="text-sm text-muted-foreground">58 min · gotowe</p>
        </div>
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">Streszczenie:</span> indeksy B-drzew, kiedy
          przyspieszają zapytania i jaki mają koszt przy zapisie.
        </p>
        <div className="flex flex-col gap-3">
          <p className="font-medium">Do powtórki</p>
          {['Kiedy indeks spowalnia zapis?', 'Czym B-drzewo różni się od hasha?'].map((q) => (
            <p key={q} className="flex items-center gap-2.5">
              <CircleHelpIcon className="size-4 shrink-0 text-primary" />
              {q}
            </p>
          ))}
        </div>
      </div>
    </Panel>
  )
}
