import { Link } from 'react-router'
import { ChevronRightIcon, MicIcon } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { LectureList, LecturesError, LecturesSkeleton } from '@/features/lectures/components/LectureList'
import { useLectures } from '@/features/lectures/useLectures'

// /dashboard: karta nagrywania i lista wykładów. Układ jest ten sam bez nagrań,
// zmienia się tylko tytuł karty i treść listy.

export function DashboardPage() {
  const { state, updateInList, removeFromList } = useLectures()
  const isEmpty = state.status === 'ok' && state.lectures.length === 0

  return (
    <>
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <RecordCard title={isEmpty ? 'Nagraj pierwszy wykład' : 'Nagraj wykład'} />

      <h2 className="mt-2 text-lg font-medium">Twoje wykłady</h2>
      {state.status === 'loading' && <LecturesSkeleton />}
      {state.status === 'error' && <LecturesError message={state.message} />}
      {isEmpty && (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Nie masz jeszcze nagrań. Nagrany wykład pojawi się tutaj.
        </p>
      )}
      {state.status === 'ok' && !isEmpty && (
        <LectureList lectures={state.lectures} onUpdated={updateInList} onDeleted={removeFromList} />
      )}
    </>
  )
}

function RecordCard({ title }: { title: string }) {
  return (
    <Card className="relative bg-primary py-6 text-primary-foreground transition-colors hover:bg-primary/90">
      <CardContent className="flex items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-foreground/15">
          <MicIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link
            to="/record"
            className="text-base font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
          >
            {title}
          </Link>
          <span className="text-sm opacity-80">Z karty przeglądarki albo z mikrofonu</span>
        </div>
        <ChevronRightIcon className="size-5 shrink-0" />
      </CardContent>
    </Card>
  )
}
