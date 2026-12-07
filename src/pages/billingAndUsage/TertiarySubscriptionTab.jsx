import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Check,
  X,
  ArrowRight,
  Send,
  Users,
  Database,
  UserPlus,
  FileText,
  Megaphone,
  Lock,
  ExternalLink,
} from 'lucide-react'
import { allPlanMeta, plans, PRICING_URL } from './planMeta'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { SettingsCard, SettingsGroup } from '@/components/settings/SettingsSection'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { requestPlanChange } from '@/api/agency'
import { useAuth } from '@/context/AuthContext'
import { useSubscription } from '@/api/useSubscription'
import { PlanOverview } from './PlanOverview'
import { getStatusConfig } from './utils'

// ── Upgrade Request Dialog ──

/**
 * Payments are manual, so changing plan is a request to the Tercero team.
 * With `targetPlan` the plan is fixed (the expired page's plan cards);
 * without it the dialog lets the person pick one.
 */
export const UpgradeRequestDialog = ({
  open,
  onOpenChange,
  targetPlan,
  currentPlanName,
  requestType = 'upgrade', // 'upgrade' | 'renewal'
}) => {
  const { user } = useAuth()
  const { data: sub } = useSubscription()
  const [additionalNotes, setAdditionalNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [pickedId, setPickedId] = useState(null)

  const isRenewal = requestType === 'renewal'
  const choices = plans.filter((p) => p.name !== currentPlanName)
  const plan = targetPlan ?? choices.find((p) => p.id === pickedId) ?? null

  const planPrice = (p) => (p.price === 'Custom' ? 'Custom pricing' : `₹${p.price}/mo`)


  const handleSubmit = async () => {
    if (!isRenewal && !plan) return
    setIsSubmitting(true)
    try {
      await requestPlanChange({
        requestType: isRenewal ? 'renewal' : 'upgrade',
        agencyName: sub?.agency_name || 'Unknown Agency',
        agencyEmail: user?.email || '',
        currentPlan: currentPlanName,
        requestedPlan: isRenewal ? undefined : plan.name,
        additionalNotes: additionalNotes.trim() || null,
      })
      setAdditionalNotes('')
      setPickedId(null)
      onOpenChange(false)
      toast.success(isRenewal ? 'Renewal request sent' : 'Upgrade request sent', {
        description: isRenewal
          ? 'Our team will process your renewal and update your account shortly.'
          : 'Our team will switch your plan shortly and reach out if they need anything.',
      })
    } catch (err) {
      toast.error('Failed to send request', {
        description: err?.message || 'Please try again or contact support.',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {!isRenewal && targetPlan && <targetPlan.icon className={cn('size-4', targetPlan.accent.text)} />}
            {isRenewal ? `Renew ${currentPlanName}` : targetPlan ? `Upgrade to ${targetPlan.name}` : 'Request a plan change'}
          </DialogTitle>
          <DialogDescription className="text-[13px]">
            Payments aren&apos;t automated yet. We email your request to the Tercero team, who
            {isRenewal ? ' renew' : ' switch'} your workspace by hand.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Plan picker, when no plan was chosen beforehand */}
          {!isRenewal && !targetPlan && (
            <div className="space-y-1.5">
              <Label className="text-[13px]">Plan</Label>
              <div className="divide-y rounded-lg border" role="radiogroup" aria-label="Plan">
                {choices.map((p) => {
                  const active = p.id === pickedId
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPickedId(p.id)}
                      className={cn(
                        'flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/40',
                        active && 'bg-muted/50',
                      )}
                    >
                      <p.icon className={cn('size-3.5 shrink-0', p.accent.text)} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-foreground">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{p.bestFor}</p>
                      </div>
                      <span className="text-[13px] tabular-nums text-muted-foreground">{planPrice(p)}</span>
                      <span
                        className={cn(
                          'flex size-4 shrink-0 items-center justify-center rounded-full border',
                          active && 'border-foreground bg-foreground text-background',
                        )}
                      >
                        {active && <Check className="size-3" />}
                      </span>
                    </button>
                  )
                })}
              </div>
              <a
                href={PRICING_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                Compare every plan <ExternalLink className="size-3" />
              </a>
            </div>
          )}

          {(isRenewal || plan) && (
            <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-[13px]">
              <span className="text-muted-foreground">{currentPlanName}</span>
              <ArrowRight className="size-3.5 text-muted-foreground" />
              <span className="font-medium text-foreground">
                {isRenewal ? `Renew ${currentPlanName}` : `${plan.name} · ${planPrice(plan)}`}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="additional-notes" className="text-[13px]">
              Notes <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id="additional-notes"
              placeholder="Anything the team should know"
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              className="min-h-[72px] resize-none text-[13px]"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-[13px]" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-8 text-[13px]"
            onClick={handleSubmit}
            disabled={isSubmitting || (!isRenewal && !plan)}
          >
            <Send className="size-3.5" />
            {isSubmitting ? 'Sending…' : 'Send request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Plan card (the expired-plan page lists these) ──

const FeatureValue = ({ feature, accentClass }) => (
  <div className="flex items-start gap-2">
    {feature.included === false ? (
      <X className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/40" />
    ) : (
      <Check className={cn('mt-0.5 size-3.5 shrink-0', accentClass)} />
    )}
    <span
      className={cn(
        'text-[13px]',
        feature.included === false ? 'text-muted-foreground/50' : 'text-muted-foreground',
      )}
    >
      {feature.value}
    </span>
  </div>
)

export const PlanCard = ({ plan, isCurrentPlan, onContactTeam }) => (
  <div
    className={cn(
      'flex flex-col rounded-lg border bg-card p-4',
      plan.popular && 'border-foreground/30 ring-1 ring-foreground/10',
    )}
  >
    <div className="flex items-center gap-2">
      <plan.icon className={cn('size-3.5', plan.accent.text)} />
      <p className="text-[13px] font-semibold text-foreground">{plan.name}</p>
      {plan.popular && (
        <Badge size="sm" variant="outline" className="ml-auto">
          Recommended
        </Badge>
      )}
    </div>
    <p className="mt-0.5 text-[13px] text-muted-foreground">For {plan.bestFor.toLowerCase()}</p>

    <div className="mt-4 flex items-baseline gap-1">
      <span className="text-2xl font-semibold tracking-tight tabular-nums">
        {plan.price === 'Custom' ? 'Custom' : `₹${plan.price}`}
      </span>
      {plan.price !== 'Custom' && <span className="text-[13px] text-muted-foreground">/ mo</span>}
    </div>
    <p className="text-xs text-muted-foreground">
      {plan.price === 'Custom'
        ? 'Priced for your agency'
        : `+₹${plan.extraClientPrice}/client · +₹${plan.extraSeatPrice}/seat`}
    </p>

    <div className="my-4 h-px bg-border" />

    <div className="flex-1 space-y-2">
      {plan.includesBase && (
        <p className="text-[13px] text-muted-foreground">Everything in {plan.includesBase}, plus:</p>
      )}
      {plan.features.map((feature, i) => (
        <FeatureValue key={i} feature={feature} accentClass={plan.accent.text} />
      ))}
    </div>

    <Button
      variant={plan.popular ? 'default' : 'outline'}
      size="sm"
      className="mt-4 h-8 w-full text-[13px]"
      disabled={isCurrentPlan}
      onClick={() => onContactTeam?.(plan)}
    >
      {isCurrentPlan ? 'Current plan' : (
        <>
          Contact team <ArrowRight className="size-3.5" />
        </>
      )}
    </Button>
  </div>
)

// ── Billing section ──

/** One limit row: the usage bar when it's counted, else just the allowance. */
function LimitRow({ icon: Icon, label, used, limit, percent, note }) {
  const unlimited = limit == null
  const counted = used != null && !unlimited
  const status = getStatusConfig(percent ?? 0)
  return (
    <div className="flex flex-wrap items-center gap-4 px-4 py-3">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">{label}</p>
          {!(unlimited && used == null) && (
            <p className="text-[13px] text-muted-foreground">
              {counted ? `${used} of ${limit}` : unlimited ? `${used} used` : `Up to ${limit}`}
              {note && <> · {note}</>}
            </p>
          )}
        </div>
      </div>
      {counted ? (
        <div className="flex w-44 shrink-0 items-center gap-3">
          <Progress value={Math.min(percent, 100)} className="h-1.5 flex-1 bg-muted" indicatorClassName={status.progress} />
          <span className={cn('w-9 text-right text-xs tabular-nums', percent >= 80 ? status.text : 'text-muted-foreground')}>
            {Math.round(percent)}%
          </span>
        </div>
      ) : (
        unlimited && <span className="text-xs text-muted-foreground">Unlimited</span>
      )}
    </div>
  )
}

// Plan features, read from the workspace's own flags.
const FEATURES = [
  { flag: 'finance_recurring_invoices', label: 'Recurring invoices' },
  { flag: 'finance_subscriptions', label: 'Expense subscriptions' },
  { flag: 'finance_accrual', label: 'Accrual accounting' },
  { flag: 'reports', label: 'Client reports' },
  { flag: 'calendar_export', label: 'Calendar PDF export' },
  { flag: 'documents_collections', label: 'Document collections' },
  { flag: 'chat', label: 'Workspace chat' },
  { flag: 'branding_agency_sidebar', label: 'Your logo in the sidebar' },
  { flag: 'full_whitelabel_enabled', label: 'No Tercero branding' },
]

const LoadingSkeleton = () => (
  <div className="space-y-6">
    <div className="h-16 animate-pulse rounded-lg border bg-muted/30" />
    <div className="h-40 animate-pulse rounded-lg border bg-muted/30" />
  </div>
)

/**
 * Settings window → Billing: the workspace's plan, when it ends, what it
 * includes and how much of it is used. Changing plan is a request (payments
 * are manual); the full comparison lives on the pricing page. `?upgrade=true`
 * opens the request dialog (a renewal when the plan is ending).
 */
export const SubscriptionTab = ({ sub, isLoading }) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const [request, setRequest] = useState(null) // null | 'upgrade' | 'renewal'

  const currentPlanName = sub?.plan_name?.toLowerCase() || 'ignite'
  const currentPlan = allPlanMeta[currentPlanName] || allPlanMeta.ignite
  const ending = !sub?.is_trial && ['warning', 'critical', 'grace', 'expired'].includes(sub?.sub_phase)
  const isTop = currentPlanName === 'quantum'

  // ?upgrade=true (from the dashboard banners, the sidebar card) opens the
  // request straight away: a renewal when the plan is ending.
  const fromUrl = searchParams.get('upgrade') === 'true' ? (ending ? 'renewal' : 'upgrade') : null
  const openRequest = request ?? fromUrl
  const closeRequest = () => {
    setRequest(null)
    if (fromUrl) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('upgrade')
          return next
        },
        { replace: true },
      )
    }
  }

  if (isLoading) return <LoadingSkeleton />
  if (!sub) return null

  const storage = sub.storage_display
  const clientPercent = sub.max_clients ? (sub.client_count / sub.max_clients) * 100 : 0

  return (
    <div className="space-y-8">
      <PlanOverview
        sub={sub}
        currentPlan={currentPlan}
        price={plans.find((p) => p.id === currentPlanName)?.price}
        action={
          ending ? (
            <Button size="sm" className="h-8 text-[13px]" onClick={() => setRequest('renewal')}>
              Request renewal
            </Button>
          ) : !isTop ? (
            <Button size="sm" className="h-8 text-[13px]" onClick={() => setRequest('upgrade')}>
              Request upgrade
            </Button>
          ) : null
        }
      />

      <SettingsGroup title="Limits and usage">
        <SettingsCard>
          <LimitRow icon={Users} label="Clients" used={sub.client_count} limit={sub.max_clients} percent={clientPercent} />
          <LimitRow
            icon={Database}
            label="Storage"
            used={`${storage.usage_value} ${storage.usage_unit}`}
            limit={`${storage.max_value} ${storage.max_unit}`}
            percent={storage.percent}
            note={storage.remaining_label}
          />
          <LimitRow icon={UserPlus} label="Team seats" limit={sub.max_team_members} />
          <LimitRow
            icon={FileText}
            label="Proposals"
            limit={sub.proposals_limit != null ? `${sub.proposals_limit} active` : null}
          />
          <LimitRow
            icon={Megaphone}
            label="Campaigns"
            limit={sub.campaigns_limit != null ? `${sub.campaigns_limit} active` : null}
          />
        </SettingsCard>
      </SettingsGroup>

      <SettingsGroup
        title="Features"
        action={
          <Button variant="ghost" size="sm" className="h-8 text-[13px]" asChild>
            <a href={PRICING_URL} target="_blank" rel="noopener noreferrer">
              Compare plans <ExternalLink className="size-3.5" />
            </a>
          </Button>
        }
      >
        <SettingsCard className="grid divide-y-0 sm:grid-cols-2">
          {FEATURES.map((f) => {
            const on = !!sub[f.flag]
            return (
              <div key={f.flag} className="flex items-center gap-2.5 px-4 py-2.5">
                {on ? (
                  <Check className="size-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <Lock className="size-3.5 shrink-0 text-muted-foreground/60" />
                )}
                <span className={cn('text-[13px]', on ? 'text-foreground' : 'text-muted-foreground')}>{f.label}</span>
                {!on && <span className="ml-auto text-xs text-muted-foreground">Not on your plan</span>}
              </div>
            )
          })}
        </SettingsCard>
      </SettingsGroup>

      <UpgradeRequestDialog
        open={!!openRequest && !isLoading && !!sub}
        onOpenChange={(o) => !o && closeRequest()}
        requestType={openRequest ?? 'upgrade'}
        currentPlanName={currentPlan.name}
      />
    </div>
  )
}
