import { cn } from '@/lib/utils'

// Task priority as signal bars, Linear style, so it never reads as a status
// (statuses are rings, StatusIcon): Low, Normal and High fill one, two and
// three rising bars in the text colour over faint empty ones; Urgent is a
// filled red square with an exclamation mark, the only colour.
const FILLED = { LOW: 1, NORMAL: 2, HIGH: 3 }
const BARS = [
  { x: 2, y: 10, h: 4 },
  { x: 6.25, y: 6.5, h: 7.5 },
  { x: 10.5, y: 3, h: 11 },
]

export function PriorityIcon({ priority, className }) {
  if (priority === 'URGENT') {
    return (
      <svg viewBox="0 0 16 16" className={cn('size-3.5 shrink-0 text-red-500', className)} aria-hidden>
        <rect x="1" y="1" width="14" height="14" rx="3.5" fill="currentColor" />
        <path d="M8 4.5 V9" strokeWidth="2" strokeLinecap="round" className="stroke-background" />
        <circle cx="8" cy="11.6" r="1.1" className="fill-background" />
      </svg>
    )
  }
  const filled = FILLED[priority]
  if (!filled) return null
  return (
    <svg viewBox="0 0 16 16" className={cn('size-3.5 shrink-0 text-muted-foreground', className)} aria-hidden>
      {BARS.map((b, i) => (
        <rect
          key={i}
          x={b.x}
          y={b.y}
          width="3.5"
          height={b.h}
          rx="1"
          fill="currentColor"
          fillOpacity={i < filled ? 1 : 0.3}
        />
      ))}
    </svg>
  )
}
