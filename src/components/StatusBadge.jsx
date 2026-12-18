import { Badge } from '@/components/ui/badge'
import StatusIcon from '@/components/StatusIcon'
import { statusRing, statusTone } from '@/lib/statusTone'
import * as deliverable from '@/lib/domain/deliverableStatus'
import * as client from '@/lib/domain/clientStatus'
import * as invoice from '@/lib/domain/invoiceStatus'
import * as transaction from '@/lib/domain/transactionStatus'
import * as proposal from '@/lib/domain/proposalStatus'
import * as campaign from '@/lib/domain/campaignStatus'
import * as task from '@/lib/domain/taskStatus'

const titleCase = (v) => (v ? v[0] + v.slice(1).toLowerCase() : '')

// Label source per entity: its domain module. Never a map in this file.
const LABEL_FOR = {
  deliverable: deliverable.statusLabel,
  client: client.statusLabel,
  invoice: invoice.statusLabel,
  transaction: transaction.statusLabel,
  cadence: titleCase,
  proposal: proposal.statusLabel,
  campaign: campaign.statusLabel,
  task: task.statusLabel,
  taskPriority: task.priorityLabel,
}

/**
 * A status badge, Attio style: tinted in the status's phase colour, softly
 * rounded, led by its StatusIcon. Values that aren't a status (task priority,
 * cadence) keep their own colour and a dot. `entity` picks the vocabulary
 * (default: Deliverable); `audience="client"` uses the client-facing
 * Deliverable labels. `size="sm"` for dense spots.
 */
export default function StatusBadge({ status, entity = 'deliverable', audience, size, className }) {
  const label =
    entity === 'deliverable' && audience === 'client'
      ? deliverable.clientStatusLabel(status)
      : (LABEL_FOR[entity] ?? titleCase)(status)

  const tone = statusTone(entity, status)
  if (!tone.ring) {
    return (
      <Badge tone={tone.tone} dot size={size} className={className}>
        {label}
      </Badge>
    )
  }

  return (
    <Badge tone={statusRing(entity, status).tone} size={size} className={className}>
      <StatusIcon entity={entity} status={status} className={size === 'sm' ? 'size-3' : undefined} />
      {label}
    </Badge>
  )
}
