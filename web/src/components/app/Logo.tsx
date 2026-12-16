import { AudioWaveformIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-lg font-medium', className)}>
      <AudioWaveformIcon className="size-6 text-primary" aria-hidden />
      Lectora
    </span>
  )
}
