import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from 'lucide-react'

import { formatTime } from '@/features/lectures/format'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// Tekst z wyszukiwarką: podświetla trafienia, przechodzi między nimi (Enter / Shift+Enter)
// i przewija do bieżącego. Szukanie bez wielkości liter i polskich znaków („zrodlo” = „źródło”).
// Transkrypcja podaje zwykły tekst (akapity), Podsumowanie bloki z nagłówkami i pojęciami.

const MIN_QUERY = 2

/** Zwija jeden znak do małej litery bez znaków diakrytycznych. Długość zostaje 1:1 z tekstem. */
function foldChar(char: string) {
  const lower = char.toLowerCase()
  if (lower === 'ł') return 'l'
  return lower.normalize('NFD')[0] ?? lower
}

// split(''), nie Array.from: indeksy muszą się zgadzać z jednostkami UTF-16 oryginału.
const fold = (value: string) => value.split('').map(foldChar).join('')

/** Fragment tekstu z własnym wyglądem. Trafienie nie przechodzi przez granicę bloków. */
export type TextBlock = {
  text: string
  kind?: 'paragraph' | 'heading' | 'term' | 'label' | 'quote'
  /** Odstęp nad blokiem, gdy zaczyna nową grupę (np. kolejne pojęcie). */
  spaced?: boolean
  /** Początek akapitu w nagraniu (s): znacznik [m:ss] przed tekstem (decyzja 027). */
  time?: number
}

type Placed = TextBlock & { start: number }

const SEPARATOR = '\n\n'

function place(blocks: TextBlock[]): Placed[] {
  let start = 0
  return blocks.map((block) => {
    const placed = { ...block, start }
    start += block.text.length + SEPARATOR.length
    return placed
  })
}

const BLOCK_CLASS: Record<NonNullable<TextBlock['kind']>, string> = {
  paragraph: '',
  heading: 'pt-2 text-base font-semibold tracking-tight first:pt-0',
  term: 'font-medium',
  label: 'text-xs font-medium tracking-wide text-muted-foreground uppercase',
  quote: 'border-l-2 pl-3 text-sm text-muted-foreground italic',
}

function Block({ block, children }: { block: Placed; children: ReactNode }) {
  const kind = block.kind ?? 'paragraph'
  const className = [BLOCK_CLASS[kind], block.spaced ? 'mt-3' : ''].filter(Boolean).join(' ')
  if (kind === 'heading') return <h3 className={className}>{children}</h3>
  if (kind === 'quote') return <blockquote className={className}>{children}</blockquote>
  return <p className={className}>{children}</p>
}

export function SearchableText({
  text,
  blocks: givenBlocks,
  placeholder,
  actions,
  onTimeClick,
  activeTime,
}: {
  /** Zwykły tekst: akapity rozdzielone pustą linią. */
  text?: string
  /** Albo gotowe bloki (podsumowanie). */
  blocks?: TextBlock[]
  placeholder: string
  /** Przyciski na końcu paska wyszukiwania (np. kopiowanie). */
  actions?: ReactNode
  /** Klik w znacznik czasu (przewinięcie nagrania). */
  onTimeClick?: (time: number) => void
  /** Bieżący czas odtwarzania: podświetla czytany akapit; null = nie gra. */
  activeTime?: number | null
}) {
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const textRef = useRef<HTMLDivElement>(null)

  const paragraphs = useMemo(
    () => place(givenBlocks ?? (text ?? '').split(SEPARATOR).map((part) => ({ text: part }))),
    [givenBlocks, text],
  )
  const foldedText = useMemo(() => fold(paragraphs.map((block) => block.text).join(SEPARATOR)), [paragraphs])

  const needle = fold(query.trim())
  const matches = useMemo(() => {
    if (needle.length < MIN_QUERY) return []
    const found: number[] = []
    for (let i = foldedText.indexOf(needle); i !== -1; i = foldedText.indexOf(needle, i + needle.length)) {
      found.push(i)
    }
    return found
  }, [foldedText, needle])

  const active = matches.length ? Math.min(current, matches.length - 1) : -1
  const timed = paragraphs.some((block) => block.time !== undefined)

  // Czas akapitu z bieżącym trafieniem: „3 z 12 · 14:05”.
  const activeMatchTime = useMemo(() => {
    if (active < 0) return undefined
    const offset = matches[active]
    let found: Placed | undefined
    for (const block of paragraphs) {
      if (block.start > offset) break
      found = block
    }
    return found?.time
  }, [active, matches, paragraphs])

  // Akapit, który właśnie gra: ostatni z czasem <= bieżący czas odtwarzania.
  const playingStart = useMemo(() => {
    if (activeTime === null || activeTime === undefined) return undefined
    let found: number | undefined
    for (const block of paragraphs) {
      if (block.time === undefined) continue
      if (block.time > activeTime) break
      found = block.start
    }
    return found
  }, [activeTime, paragraphs])

  // Podczas odtwarzania (bez wyszukiwania) przewijamy do czytanego akapitu.
  useEffect(() => {
    if (playingStart === undefined || needle.length >= MIN_QUERY) return
    textRef.current?.querySelector('[data-playing]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [playingStart, needle])

  useEffect(() => {
    textRef.current?.querySelector('mark[data-current]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [active, needle])

  const go = (step: number) => {
    if (!matches.length) return
    setCurrent((active + step + matches.length) % matches.length)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      go(event.shiftKey ? -1 : 1)
    } else if (event.key === 'Escape') {
      setQuery('')
    }
  }

  const searching = needle.length >= MIN_QUERY

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 -mx-1 flex items-center gap-2 bg-background/95 px-1 py-1 backdrop-blur">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            placeholder={placeholder}
            aria-label={placeholder}
            className={`pl-8 [&::-webkit-search-cancel-button]:hidden ${query ? 'pr-36' : ''}`}
            onChange={(event) => {
              setQuery(event.target.value)
              setCurrent(0)
            }}
            onKeyDown={onKeyDown}
          />
          <span
            aria-live="polite"
            className="pointer-events-none absolute top-1/2 right-9 -translate-y-1/2 text-xs text-muted-foreground tabular-nums"
          >
            {searching &&
              (matches.length
                ? `${active + 1} z ${matches.length}${activeMatchTime !== undefined ? ` · ${formatTime(activeMatchTime)}` : ''}`
                : 'Brak wyników')}
          </span>
          {query && (
            <button
              type="button"
              aria-label="Wyczyść wyszukiwanie"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
              onClick={() => setQuery('')}
            >
              <XIcon className="size-4" />
            </button>
          )}
        </div>
        <Button variant="outline" size="icon" aria-label="Poprzednie trafienie" disabled={!matches.length} onClick={() => go(-1)}>
          <ChevronUpIcon className="size-4" />
        </Button>
        <Button variant="outline" size="icon" aria-label="Następne trafienie" disabled={!matches.length} onClick={() => go(1)}>
          <ChevronDownIcon className="size-4" />
        </Button>
        {actions}
      </div>

      <div
        ref={textRef}
        className={`flex flex-col text-[15px] leading-7 ${timed ? 'max-w-[calc(65ch+4.25rem)] gap-1' : 'max-w-prose'} ${givenBlocks && !timed ? 'gap-1.5' : ''} ${!givenBlocks ? 'gap-4' : ''}`}
      >
        {paragraphs.map((paragraph) => {
          const content = (
            <Block key={paragraph.start} block={paragraph}>
              {highlight(paragraph, searching ? matches : [], needle.length, active)}
            </Block>
          )
          if (paragraph.time === undefined) return content
          const time = paragraph.time
          const playing = paragraph.start === playingStart
          return (
            <div
              key={paragraph.start}
              data-playing={playing ? '' : undefined}
              className={`-mx-2 grid rounded-md sm:grid-cols-[3.75rem_1fr] sm:gap-2 px-2 py-1 transition-colors ${playing ? 'bg-primary/5' : ''}`}
            >
              <button
                type="button"
                onClick={() => onTimeClick?.(time)}
                disabled={!onTimeClick}
                title={onTimeClick ? `Odtwórz od ${formatTime(time)}` : undefined}
                className={`h-7 self-start rounded-sm pt-0.5 text-left font-mono text-xs tabular-nums transition-colors enabled:hover:text-primary enabled:hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${playing ? 'font-semibold text-primary' : 'text-muted-foreground'}`}
              >
                {formatTime(time)}
              </button>
              {content}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function highlight(
  paragraph: Placed,
  matches: number[],
  length: number,
  active: number,
) {
  const end = paragraph.start + paragraph.text.length
  const parts: ReactNode[] = []
  let cursor = paragraph.start
  matches.forEach((matchStart, index) => {
    if (matchStart < paragraph.start || matchStart >= end) return
    const matchEnd = Math.min(matchStart + length, end)
    if (matchStart > cursor) parts.push(paragraph.text.slice(cursor - paragraph.start, matchStart - paragraph.start))
    const isActive = index === active
    parts.push(
      <mark
        key={matchStart}
        data-current={isActive ? '' : undefined}
        className={
          isActive
            ? 'rounded-[2px] bg-amber-400 text-foreground dark:bg-amber-500'
            : 'rounded-[2px] bg-amber-200/70 text-foreground dark:bg-amber-500/30'
        }
      >
        {paragraph.text.slice(matchStart - paragraph.start, matchEnd - paragraph.start)}
      </mark>,
    )
    cursor = matchEnd
  })
  if (cursor < end) parts.push(paragraph.text.slice(cursor - paragraph.start))
  return parts
}
