import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSettingsWindow } from '@/hooks/useSettingsWindow'
import { formatDate } from '@/lib/format'

const isUrgent = (phase) => phase === 'critical' || phase === 'grace'

/** The Owner's warning that the trial or paid Plan ends within a day, or just ended. */
export default function PlanNotice({ sub }) {
  const { open: openSettings } = useSettingsWindow()

  const onTrial = isUrgent(sub?.trial_phase)
  if (!onTrial && (sub?.is_trial || !isUrgent(sub?.sub_phase))) return null

  const phase = onTrial ? sub.trial_phase : sub.sub_phase
  const days = onTrial ? sub.trial_days_remaining : sub.sub_days_remaining
  const endsAt = onTrial ? sub.trial_ends_at : sub.subscription_ends_at
  const name = onTrial ? 'trial' : 'plan'
  const action = onTrial ? 'Upgrade' : 'Renew'

  const message =
    phase === 'grace'
      ? `Your ${name} ended${endsAt ? ` on ${formatDate(endsAt)}` : ''}. ${action} before your workspace is locked.`
      : `Your ${name} ends ${days === 0 ? 'today' : 'tomorrow'}. ${action} to keep full access.`

  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-destructive/30 bg-destructive/5 py-2 pr-2 pl-3">
      <p className="flex items-center gap-2 text-[13px] text-destructive">
        <AlertTriangle className="size-3.5 shrink-0" />
        {message}
      </p>
      <Button
        variant="destructive"
        size="sm"
        className="h-7 shrink-0 text-[13px]"
        onClick={() => openSettings('billing', { upgrade: 'true' })}
      >
        {action}
      </Button>
    </div>
  )
}
