import { cn } from '@/lib/utils'

// Task priority as a small circle glyph, so severity reads at a glance
// without looking like a checkbox: Low, Normal and High are a ring with its
// left half filled, in green, slate and amber; Urgent is a filled red circle
// with an exclamation mark.
const TONE = {
  LOW: { ring: 'border-emerald-500', fill: 'bg-emerald-500' },
  NORMAL: { ring: 'border-slate-400 dark:border-slate-500', fill: 'bg-slate-400 dark:bg-slate-500' },
  HIGH: { ring: 'border-amber-500', fill: 'bg-amber-500' },
}

export function PriorityIcon({ priority, className }) {
  if (priority === 'URGENT') {
    return (
      <span
        aria-hidden
        className={cn(
          'inline-flex size-3.5 shrink-0 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold leading-none text-white',
          className,
        )}
      >
        !
      </span>
    )
  }
  const tone = TONE[priority]
  if (!tone) return null
  return (
    <span
      aria-hidden
      className={cn('relative inline-flex size-3.5 shrink-0 overflow-hidden rounded-full border-2', tone.ring, className)}
    >
      <span className={cn('absolute inset-y-0 left-0 w-1/2', tone.fill)} />
    </span>
  )
}
