import { FlowPanels } from '@/features/landing/components/FlowPanels'
import { Hero } from '@/features/landing/components/Hero'
import { SiteHeader } from '@/features/landing/components/SiteHeader'

export function HomePage() {
  return (
    <div className="min-h-svh bg-mint px-4 pb-16 pt-4 sm:px-6">
      <SiteHeader />
      <Hero />
      <FlowPanels />
    </div>
  )
}
