import { Link } from 'react-router'
import { FileAudioIcon, Trash2Icon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { Lecture } from '@/features/lectures/api'
import { DeleteLectureDialog } from '@/features/lectures/components/DeleteLectureDialog'
import { LectureStatusBadge } from '@/features/lectures/components/LectureMeta'
import { formatDate, formatMegabytes, formatName } from '@/features/lectures/format'
import { useLecturePolling } from '@/features/lectures/useLecturePolling'

// Wiersz listy wykładów; w trakcie przetwarzania sam odświeża status.

export function LectureRow({
  lecture,
  onUpdated,
  onDeleted,
}: {
  lecture: Lecture
  onUpdated: (lecture: Lecture) => void
  onDeleted: (id: string) => void
}) {
  useLecturePolling(lecture, onUpdated, onDeleted)

  return (
    <Card className="relative py-4 transition-colors hover:bg-muted/40">
      <CardContent className="flex flex-wrap items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileAudioIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Link rozciągnięty na całą kartę; przyciski leżą nad nim (relative z-10). */}
            <Link
              to={`/lectures/${lecture.id}`}
              className="truncate font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {lecture.title}
            </Link>
            <LectureStatusBadge lecture={lecture} />
          </div>
          <span className="text-sm text-muted-foreground">
            {lecture.subject && <span className="font-medium text-foreground/80">{lecture.subject} · </span>}
            {formatDate(lecture.createdAt)}
            {lecture.audio.sizeBytes !== null && ` · ${formatMegabytes(lecture.audio.sizeBytes)}`}
            {` · ${formatName(lecture.audio.contentType)}`}
          </span>
        </div>
        <DeleteLectureDialog lecture={lecture} onDeleted={onDeleted}>
          <Button variant="ghost" size="icon" className="relative z-10" aria-label={`Usuń „${lecture.title}”`}>
            <Trash2Icon className="size-4" />
          </Button>
        </DeleteLectureDialog>
      </CardContent>
    </Card>
  )
}
