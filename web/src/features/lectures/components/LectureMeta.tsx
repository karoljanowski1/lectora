import { Badge } from '@/components/ui/badge'
import type { Lecture } from '@/features/lectures/api'

// Wspólne dla listy i strony nagrania: status i opis pliku.

export function LectureStatusBadge({ lecture }: { lecture: Lecture }) {
  switch (lecture.status) {
    case 'created':
      return lecture.audio.uploaded ? (
        <Badge variant="secondary">Wysłane</Badge>
      ) : (
        <Badge variant="outline" title="Nagranie nie dotarło w całości (np. zamknięta karta) albo wciąż się wysyła">
          Niedokończone
        </Badge>
      )
    case 'transcribing':
      return <Badge variant="outline">Transkrypcja…</Badge>
    case 'summarizing':
      return <Badge variant="outline">Podsumowanie…</Badge>
    case 'done':
      return <Badge>Gotowe</Badge>
    case 'failed':
      return <Badge variant="destructive">Błąd</Badge>
  }
}
