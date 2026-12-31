import { Link } from 'react-router'
import { FileAudioIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lecture } from '@/features/lectures/api'
import { LectureRow } from '@/features/lectures/components/LectureRow'

// Lista wykładów i jej stany, wspólne dla /lectures i /dashboard.

export function LectureList({
  lectures,
  onUpdated,
  onDeleted,
}: {
  lectures: Lecture[]
  onUpdated: (lecture: Lecture) => void
  onDeleted: (id: string) => void
}) {
  return (
    <ul className="flex flex-col gap-3">
      {lectures.map((lecture) => (
        <li key={lecture.id}>
          <LectureRow lecture={lecture} onUpdated={onUpdated} onDeleted={onDeleted} />
        </li>
      ))}
    </ul>
  )
}

export function LecturesSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-xl" />
      ))}
    </div>
  )
}

export function LecturesError({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
      Nie udało się pobrać nagrań: {message}
    </p>
  )
}

export function LecturesEmpty() {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-center">
      <FileAudioIcon className="size-8 text-muted-foreground" />
      <p className="font-medium">Nie masz jeszcze nagrań</p>
      <p className="text-sm text-muted-foreground">Nagraj wykład z karty przeglądarki, a pojawi się tutaj.</p>
      <Button size="sm" asChild>
        <Link to="/record">Nagraj pierwszy wykład</Link>
      </Button>
    </div>
  )
}
