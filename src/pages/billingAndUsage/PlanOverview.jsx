import { formatDate } from '@/lib/format'
import { Zap } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const days = (n) => `${n} day${n === 1 ? '' : 's'}`

/** Where the plan stands, as a badge: trial days left, renewing, expiring. */
function planStatus(sub) {
  if (sub.is_trial) {
    if (sub.trial_phase === 'grace' || sub.trial_phase === 'expired') return { label: 'Trial ended', tone: 'red' }
    if (sub.trial_days_remaining == null) return { label: 'Trial', tone: 'sky' }
    if (sub.trial_days_remaining === 0) return { label: 'Trial ends today', tone: 'amber' }
    return { label: `${days(sub.trial_days_remaining)} left`, tone: sub.trial_days_remaining <= 3 ? 'amber' : 'sky' }
  }
  const d = sub.sub_days_remaining
  if (sub.sub_phase === 'grace' || sub.sub_phase === 'expired') return { label: 'Expired', tone: 'red' }
  if (sub.sub_phase === 'critical') return { label: d === 0 ? 'Expires today' : `Expires in ${days(d)}`, tone: 'red' }
  if (sub.sub_phase === 'warning') return { label: `Renews in ${days(d)}`, tone: 'amber' }
  return { label: 'Active', tone: 'green' }
}

/**
 * The current plan as one card: icon, name and status, then price and the
 * date it ends or renews. `action` is the plan's next step (upgrade, renew).
 */
export const PlanOverview = ({ sub, currentPlan, price, action }) => {
  const Icon = currentPlan?.icon || Zap
  const planName = currentPlan?.name || sub?.plan_name || 'Ignite'
  const status = planStatus(sub)

  const priceLabel = sub.is_trial ? 'Free trial' : price === 'Custom' ? 'Custom pricing' : price ? `₹${price} / month` : null
  const date = sub.is_trial
    ? sub.trial_ends_at && `${sub.trial_phase === 'grace' || sub.trial_phase === 'expired' ? 'Ended' : 'Ends'} ${formatDate(sub.trial_ends_at)}`
    : sub.subscription_ends_at &&
      `${sub.sub_phase === 'grace' || sub.sub_phase === 'expired' ? 'Expired' : 'Renews'} ${formatDate(sub.subscription_ends_at)}`

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-card px-4 py-3.5">
      <div
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-md',
          currentPlan?.accent?.bg,
          currentPlan?.accent?.text,
        )}
      >
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-foreground">{planName}</p>
          <Badge size="sm" tone={status.tone} dot>
            {status.label}
          </Badge>
        </div>
        <p className="text-[13px] text-muted-foreground">
          {[priceLabel, date, currentPlan?.bestFor].filter(Boolean).join(' · ')}
        </p>
      </div>
      {action}
    </div>
  )
}
