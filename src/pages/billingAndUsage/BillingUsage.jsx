import { Navigate, useSearchParams } from 'react-router-dom'
import { useSubscription } from '@/api/useSubscription'
import { SubscriptionTab } from './TertiarySubscriptionTab'

/** Settings window → Billing: plan, limits and usage, features. */
export function BillingSection() {
  const { data: sub, isLoading } = useSubscription()
  return <SubscriptionTab sub={sub} isLoading={isLoading} />
}

/**
 * /billing and its old ?tab= links land on the dashboard with Billing open;
 * the old `scroll=true` (jump to the plans) now opens the plan change request.
 */
export default function BillingUsage() {
  const [searchParams] = useSearchParams()
  const upgrade = searchParams.get('scroll') === 'true' ? '&upgrade=true' : ''
  return <Navigate to={`/dashboard?settings=billing${upgrade}`} replace />
}
