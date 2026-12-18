import { Circle, CircleAlert, CircleCheck, CircleDashed, CircleMinus, CirclePause, CircleX } from 'lucide-react'
import { statusRing } from '@/lib/statusTone'
import { cn } from '@/lib/utils'

// Lucide circles with the disc filled in the phase colour and the mark drawn in
// the page colour, so the check or cross shows through.
const FILLED = { check: CircleCheck, alert: CircleAlert, x: CircleX, minus: CircleMinus }
const OUTLINE = { dashed: CircleDashed, ring: Circle, pause: CirclePause }

/**
 * A progress ring: the one custom icon in the app (component conventions),
 * drawn on Lucide's 24-unit grid with its stroke so it sits with the rest.
 * The pie inside fills to `fill` (0 to 1) as the status moves through its flow.
 */
function ProgressRing({ fill, className }) {
  const r = 6
  const a = Math.min(fill, 0.999) * 2 * Math.PI
  const x = 12 + r * Math.sin(a)
  const y = 12 - r * Math.cos(a)
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden>
      <circle cx="12" cy="12" r="10" />
      {fill >= 1 ? (
        <circle cx="12" cy="12" r={r} fill="currentColor" stroke="none" />
      ) : (
        fill > 0 && (
          <path
            d={`M12 12 L12 ${12 - r} A${r} ${r} 0 ${fill > 0.5 ? 1 : 0} 1 ${x.toFixed(3)} ${y.toFixed(3)} Z`}
            fill="currentColor"
            stroke="none"
          />
        )
      )}
    </svg>
  )
}

/**
 * The icon for a status of an entity, Linear style: its shape says where the
 * status sits in the flow, its colour the phase (`statusRing` in statusTone).
 * Use it wherever a status shows as a marker; `StatusBadge` puts it in a pill.
 */
export default function StatusIcon({ status, entity = 'deliverable', className }) {
  const { shape, fill, text } = statusRing(entity, status)
  const classes = cn('size-3.5 shrink-0', text, className)

  const Filled = FILLED[shape]
  if (Filled) {
    return <Filled fill="currentColor" className={cn(classes, '[&>:not(circle)]:stroke-background')} aria-hidden />
  }
  const Outline = OUTLINE[shape]
  if (Outline) return <Outline className={classes} aria-hidden />
  return <ProgressRing fill={fill} className={classes} />
}
