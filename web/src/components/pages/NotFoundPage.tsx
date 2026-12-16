import { Link } from 'react-router'

import { Button } from '@/components/ui/button'

/** Ścieżki, których jeszcze nie ma. */
export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/50 text-center">
      <p className="text-lg font-medium">Tej strony jeszcze nie ma</p>
      <p className="text-sm text-muted-foreground">Pojawi się w kolejnych fazach projektu.</p>
      <Button asChild variant="outline" size="sm">
        <Link to="/dashboard">Wróć do panelu</Link>
      </Button>
    </div>
  )
}
