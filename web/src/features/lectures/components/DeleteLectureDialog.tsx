import { useState, type ReactNode } from 'react'
import { Loader2Icon } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { deleteLecture, type Lecture } from '@/features/lectures/api'

// Potwierdzenie usunięcia wykładu (DELETE /lectures/:id), wspólne dla listy i strony wykładu.
// `children` to przycisk, który otwiera dialog.

export function DeleteLectureDialog({
  lecture,
  onDeleted,
  children,
}: {
  lecture: Lecture
  onDeleted: (id: string) => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onOpenChange = (next: boolean) => {
    if (deleting) return // w trakcie usuwania Escape nie zamyka dialogu
    setError(null)
    setOpen(next)
  }

  const remove = async () => {
    setDeleting(true)
    setError(null)
    try {
      await deleteLecture(lecture.id)
    } catch (err) {
      // 404: wykład usunięto już gdzie indziej, więc efekt jest ten sam.
      if (!(err instanceof ApiError && err.status === 404)) {
        setError(err instanceof Error ? err.message : 'Nieznany błąd')
        setDeleting(false)
        return
      }
    }
    onDeleted(lecture.id)
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent className="w-[calc(100%-2rem)]">
        <AlertDialogHeader>
          <AlertDialogTitle>Usunąć nagranie?</AlertDialogTitle>
          <AlertDialogDescription className="min-w-0 max-w-full wrap-anywhere">
            „{lecture.title}” zniknie razem z transkrypcją i podsumowaniem. Tego nie można cofnąć.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Nie udało się usunąć nagrania: {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Anuluj</AlertDialogCancel>
          {/* Zwykły przycisk: AlertDialogAction zamknąłby dialog przed odpowiedzią API. */}
          <Button variant="destructive" onClick={() => void remove()} disabled={deleting}>
            {deleting && <Loader2Icon className="animate-spin" />}
            Usuń
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
