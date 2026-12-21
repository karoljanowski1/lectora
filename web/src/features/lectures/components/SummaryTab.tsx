import { useEffect, useMemo, useState } from 'react'
import { CheckIcon, CopyIcon, Loader2Icon, RotateCcwIcon, SparklesIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getLecture, getSummary, retryLecture, type Lecture, type LectureSummary } from '@/features/lectures/api'
import { SearchableText, type TextBlock } from '@/features/lectures/components/SearchableText'

// Tab „Podsumowanie” na /lectures/:id (decyzja 024). Status przychodzi z LecturePage
// (polling refresh), a treść z GET /lectures/:id/summary, gdy podsumowanie jest gotowe.

type SummaryState = { status: 'loading' } | { status: 'ok'; summary: LectureSummary } | { status: 'error'; message: string }

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Nieznany błąd')

const ASSESSMENT_LABEL: Record<LectureSummary['assessment'][number]['kind'], string> = {
  egzamin: 'Egzamin',
  zaliczenie: 'Zaliczenie',
  termin: 'Termin',
  inne: 'Organizacyjne',
}

export function SummaryTab({ lecture, onChange }: { lecture: Lecture; onChange: (lecture: Lecture) => void }) {
  const ready = lecture.summary?.finishedAt != null
  return (
    <Card className="overflow-visible">
      <CardContent>
        {ready ? (
          <SummaryContent lectureId={lecture.id} finishedAt={lecture.summary?.finishedAt ?? ''} />
        ) : (
          <SummaryPending lecture={lecture} onChange={onChange} />
        )}
      </CardContent>
    </Card>
  )
}

function SummaryPending({ lecture, onChange }: { lecture: Lecture; onChange: (lecture: Lecture) => void }) {
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  const startButton = (label: string, Icon = RotateCcwIcon) => (
    <Button size="sm" variant="outline" className="w-fit gap-2" onClick={() => void start()} disabled={starting}>
      {starting ? <Loader2Icon className="size-4 animate-spin" /> : <Icon className="size-4" />}
      {starting ? 'Tworzę podsumowanie…' : label}
    </Button>
  )

  const transcriptReady = lecture.transcription?.finishedAt != null
  let body
  if (lecture.status === 'summarizing') {
    body = (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        Tworzę podsumowanie. To zwykle kilka sekund.
      </p>
    )
  } else if (lecture.status === 'failed' && lecture.error?.stage === 'summary') {
    body = (
      <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm text-destructive">
          {lecture.error.message}
        </p>
        {startButton('Spróbuj ponownie')}
      </div>
    )
  } else if (lecture.status === 'failed') {
    body = <p className="text-sm text-muted-foreground">Podsumowanie powstanie po udanej transkrypcji.</p>
  } else if (!transcriptReady) {
    body = <p className="text-sm text-muted-foreground">Podsumowanie powstanie automatycznie po transkrypcji.</p>
  } else if (!lecture.transcription?.charCount) {
    body = <p className="text-sm text-muted-foreground">W nagraniu nie rozpoznano mowy, więc nie ma czego podsumować.</p>
  } else {
    // `done` bez podsumowania: wykład przetworzony przed włączeniem podsumowań.
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">To nagranie nie ma jeszcze podsumowania.</p>
        {startButton('Utwórz podsumowanie', SparklesIcon)}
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

function SummaryContent({ lectureId, finishedAt }: { lectureId: string; finishedAt: string }) {
  const [state, setState] = useState<SummaryState>({ status: 'loading' })

  // finishedAt w zależnościach: ponowne podsumowanie pobiera nową treść.
  useEffect(() => {
    let cancelled = false
    getSummary(lectureId)
      .then((summary) => !cancelled && setState({ status: 'ok', summary }))
      .catch((error: unknown) => !cancelled && setState({ status: 'error', message: errorMessage(error) }))
    return () => {
      cancelled = true
    }
  }, [lectureId, finishedAt])

  const blocks = useMemo(() => (state.status === 'ok' ? toBlocks(state.summary) : []), [state])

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
        Nie udało się pobrać podsumowania: {state.message}
      </p>
    )
  }
  return (
    <SearchableText
      blocks={blocks}
      placeholder="Szukaj w podsumowaniu"
      actions={<CopyMarkdownButton markdown={toMarkdown(state.summary)} />}
    />
  )
}

/** Podsumowanie jako bloki do wyszukiwarki: sekcja egzaminu tylko wtedy, gdy coś padło. */
function toBlocks(summary: LectureSummary): TextBlock[] {
  const blocks: TextBlock[] = [{ text: 'O czym jest wykład', kind: 'heading' }, { text: summary.intro }]
  if (summary.concepts.length) {
    blocks.push({ text: 'Najważniejsze pojęcia', kind: 'heading', spaced: true })
    summary.concepts.forEach((concept, index) => {
      blocks.push({ text: concept.term, kind: 'term', spaced: index > 0 }, { text: concept.explanation })
    })
  }
  if (summary.assessment.length) {
    blocks.push({ text: 'Egzamin i zaliczenie', kind: 'heading', spaced: true })
    summary.assessment.forEach((item, index) => {
      blocks.push(
        { text: ASSESSMENT_LABEL[item.kind], kind: 'label', spaced: index > 0 },
        { text: item.text },
        { text: item.quote, kind: 'quote' },
      )
    })
  }
  return blocks
}

function toMarkdown(summary: LectureSummary): string {
  const parts = ['## O czym jest wykład', summary.intro]
  if (summary.concepts.length) {
    parts.push('## Najważniejsze pojęcia', summary.concepts.map((c) => `- **${c.term}**: ${c.explanation}`).join('\n'))
  }
  if (summary.assessment.length) {
    parts.push(
      '## Egzamin i zaliczenie',
      summary.assessment.map((a) => `- **${ASSESSMENT_LABEL[a.kind]}**: ${a.text}\n  > ${a.quote}`).join('\n'),
    )
  }
  return parts.join('\n\n')
}

function CopyMarkdownButton({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const label = copied ? 'Skopiowano' : 'Kopiuj jako Markdown'
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() => void navigator.clipboard.writeText(markdown).then(() => setCopied(true), () => {})}
    >
      {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
    </Button>
  )
}
