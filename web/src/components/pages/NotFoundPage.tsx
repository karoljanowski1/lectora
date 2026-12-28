import { Link } from 'react-router'

import { Button } from '@/components/ui/button'

/** Nieznane ścieżki. */
export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/50 text-center">
      <p className="text-lg font-medium">Nie ma takiej strony</p>
      <p className="text-sm text-muted-foreground">Sprawdź adres albo wróć do panelu.</p>
      <Button asChild variant="outline" size="sm">
        <Link to="/dashboard">Wróć do panelu</Link>
      </Button>
    </div>
  )
}
