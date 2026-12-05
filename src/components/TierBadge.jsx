import { cn } from '@/lib/utils'

// The Client's tier as a small label badge beside its name: a light tint
// with darker text of the same hue, no icon. Text stays -800 on -100 in
// light mode and -300 on a 15% tint in dark mode, both well above WCAG AA.
// Basic is the default, so it shows nothing.
const TIERS = {
  VIP: { label: 'VIP', tone: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300' },
  PRO: { label: 'Pro', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  INTERNAL: { label: 'Internal', tone: 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300' },
}

const TierBadge = ({ tier, className }) => {
  const t = tier ? TIERS[tier.toUpperCase()] : null
  if (!t) return null

  return (
    <span
      className={cn(
        'ms-1.5 inline-flex h-[18px] shrink-0 items-center rounded-[5px] px-1.5 text-[11px] font-medium leading-none',
        t.tone,
        className,
      )}
    >
      {t.label}
    </span>
  )
}

export default TierBadge
