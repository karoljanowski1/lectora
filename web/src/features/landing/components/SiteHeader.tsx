import { Link } from 'react-router'

import { Logo } from '@/components/app/Logo'
import { Button } from '@/components/ui/button'

export function SiteHeader() {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between rounded-full border bg-background py-2.5 pl-6 pr-2.5 shadow-xs">
      <Logo />
      <Button asChild className="rounded-full px-5">
        <Link to="/dashboard">Przejdź do panelu</Link>
      </Button>
    </header>
  )
}
