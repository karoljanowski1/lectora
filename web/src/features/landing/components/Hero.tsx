import { Link } from 'react-router'

import { Button } from '@/components/ui/button'

export function Hero() {
  return (
    <section className="mx-auto mt-14 flex max-w-4xl flex-col items-center text-center sm:mt-20">
      <span className="rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground">
        Transkrypcja po polsku · Speech-to-Text + Gemini
      </span>
      <h1 className="mt-6 text-5xl font-semibold tracking-tight text-balance sm:text-7xl">
        Automatyczne podsumowanie wykładów
      </h1>
      <p className="mt-6 max-w-2xl text-lg text-balance text-muted-foreground">
        Nagraj wykład w przeglądarce. Po zakończeniu dostajesz w panelu transkrypcję,
        podsumowanie i najważniejsze pojęcia.
      </p>
      <Button asChild size="lg" className="mt-8 h-12 rounded-xl px-7 text-base">
        <Link to="/register">Załóż konto</Link>
      </Button>
    </section>
  )
}
