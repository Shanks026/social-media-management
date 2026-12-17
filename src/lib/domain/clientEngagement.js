// Client engagement vocabulary: the stored client_type values and how the
// Clients list describes the deal. Pure values, no JSX (ADR 0006).
import { formatCurrency } from '@/lib/format'

export const CLIENT_TYPE_LABELS = {
  monthly_retainer: 'Retainer',
  project_based: 'Project',
  campaign_based: 'Campaign',
  one_off: 'One-off',
  advisory: 'Advisory',
}

export function clientTypeLabel(type) {
  return type ? (CLIENT_TYPE_LABELS[type] ?? type) : null
}

/**
 * "Retainer · $5,000/mo", "Project", or null when nothing is known. `money`
 * is the Workspace currency and locale, `{ currency, locale }` (#295).
 */
export function engagementText(client, money) {
  if (client.is_internal) return 'Internal workspace'
  const mrr = client.avg_monthly_retainer > 0 ? `${formatCurrency(client.avg_monthly_retainer, money)}/mo` : null
  return [clientTypeLabel(client.client_type), mrr].filter(Boolean).join(' · ') || null
}
