import { formatCurrency, formatDate, initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getUrgencyStatus } from '@/lib/client-helpers'
import { CustomTable } from '@/components/CustomTable'
import TierBadge from '@/components/TierBadge'
import { PlatformStack } from '@/components/PlatformIcon'
import IndustryBadge from './IndustryBadge'

const CLIENT_TYPE_LABELS = {
  monthly_retainer: 'Retainer',
  project_based: 'Project',
  campaign_based: 'Campaign',
  one_off: 'One-Off',
  advisory: 'Advisory',
}

// The deliverable pipeline, only the stages that have work. Blocked work
// (awaiting approval, in revision) gets a tinted chip so a scan of the table
// surfaces what needs chasing; the rest stays quiet behind a coloured dot.
const PIPELINE_STAGES = [
  { key: 'pending', label: 'awaiting approval', one: 'awaiting approval', dot: 'bg-orange-500', chip: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300', urgent: true },
  { key: 'revisions', label: 'in revision', one: 'in revision', dot: 'bg-amber-500', chip: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300', urgent: true },
  { key: 'drafts', label: 'drafts', one: 'draft', dot: 'bg-blue-500' },
  { key: 'approved', label: 'approved', one: 'approved', dot: 'bg-green-500' },
  { key: 'scheduled', label: 'scheduled', one: 'scheduled', dot: 'bg-purple-500' },
]

function PipelineStages({ pipeline }) {
  const stages = PIPELINE_STAGES.map((s) => ({ ...s, count: pipeline[s.key] || 0 })).filter((s) => s.count > 0)
  if (stages.length === 0) return <span className="text-xs text-muted-foreground/60">No active workflow</span>
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {stages.map((s) =>
        s.urgent ? (
          <span key={s.key} className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium capitalize', s.chip)}>
            <span className="font-semibold tabular-nums">{s.count}</span>
            {s.count === 1 ? s.one : s.label}
          </span>
        ) : (
          <span key={s.key} className="inline-flex items-center gap-1 text-xs capitalize text-muted-foreground">
            <span className={cn('size-1.5 shrink-0 rounded-full', s.dot)} />
            <span className="font-medium tabular-nums text-foreground/80">{s.count}</span>
            {s.count === 1 ? s.one : s.label}
          </span>
        ),
      )}
    </div>
  )
}

const Count = ({ value }) => (
  <span className={cn('text-[13px] tabular-nums', value ? 'text-foreground' : 'text-muted-foreground/50')}>
    {value ?? 0}
  </span>
)

const COLUMNS = [
  {
    header: 'Client',
    width: '260px',
    render: (c) => (
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="size-6 shrink-0 overflow-hidden rounded-md bg-muted">
          {c.logo_url ? (
            <img src={c.logo_url} alt="" className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center text-[10px] font-semibold text-muted-foreground">
              {initials(c.name || 'CL')}
            </div>
          )}
        </div>
        <span className="truncate text-[13px] font-medium text-foreground">{c.name}</span>
      </div>
    ),
  },
  { header: 'Industry', width: '170px', render: (c) => <IndustryBadge industryValue={c.industry} /> },
  { header: 'Tier', width: '90px', render: (c) => <TierBadge tier={c.tier} /> },
  {
    header: 'Type',
    width: '100px',
    render: (c) => (
      <span className="text-[13px] text-muted-foreground">
        {c.client_type ? (CLIENT_TYPE_LABELS[c.client_type] ?? c.client_type) : ''}
      </span>
    ),
  },
  {
    header: 'Pipeline',
    width: '280px',
    render: (c) => <PipelineStages pipeline={c.pipeline || {}} />,
  },
  { header: 'Deliverables', width: '110px', render: (c) => <Count value={c.total_deliverables} /> },
  { header: 'Campaigns', width: '100px', render: (c) => <Count value={c.total_campaigns} /> },
  { header: 'Tasks', width: '80px', render: (c) => <Count value={c.total_tasks} /> },
  {
    header: 'MRR',
    width: '110px',
    render: (c) =>
      !c.is_internal && c.avg_monthly_retainer > 0 ? (
        <span className="text-[13px] tabular-nums">{formatCurrency(c.avg_monthly_retainer)}</span>
      ) : null,
  },
  {
    header: 'Margin',
    width: '90px',
    render: (c) => {
      const margin = c.profit_margin ?? 0
      if (c.is_internal || margin <= 0) return null
      const tone = margin >= 70 ? 'text-emerald-500' : margin >= 40 ? 'text-amber-500' : 'text-red-500'
      return <span className={cn('text-[13px] tabular-nums', tone)}>{margin}%</span>
    },
  },
  {
    header: 'Platforms',
    width: '120px',
    render: (c) => <PlatformStack platforms={c.platforms || []} max={3} size={20} />,
  },
  {
    header: 'Next post',
    width: '190px',
    render: (c) => {
      const next = c.pipeline?.next_post_at
      const health = getUrgencyStatus(next)
      if (!health || !next) return <span className="text-xs text-muted-foreground/60">Joined {formatDate(c.created_at)}</span>
      return (
        <div className="flex items-center gap-2">
          <span className="relative flex size-2 shrink-0 items-center justify-center">
            {health.pulse && <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-75', health.color)} />}
            <span className={cn('relative inline-flex size-2 rounded-full', health.color)} />
          </span>
          <span className="text-[13px]">{formatDate(next)}</span>
          {health.label && (
            <span className={cn('text-xs font-medium', health.color.replace('bg-', 'text-'))}>{health.label}</span>
          )}
        </div>
      )
    },
  },
]

/** The Clients list: one row per Client, opening its realm on click. */
export default function ClientsTable({ clients, isLoading, onOpen }) {
  return <CustomTable columns={COLUMNS} data={clients} isLoading={isLoading} onRowClick={onOpen} />
}
