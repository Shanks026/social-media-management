import { useMemo } from 'react'
import { Building2, CalendarClock, Handshake, Share2, Tag, Workflow } from 'lucide-react'
import { CustomTable } from '@/components/CustomTable'
import TierBadge from '@/components/TierBadge'
import { PlatformStack } from '@/components/PlatformIcon'
import IndustryBadge from './IndustryBadge'
import { engagementText } from '@/lib/domain/clientEngagement'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { ClientAvatar, NextPost, PipelineSummary, WorkflowBar } from './clientDisplay'
import { workflowTotal } from '@/lib/domain/clientStatus'

// Six columns, each answering one question about the Client: who, what is
// moving, when the next post goes out, what field, what kind of deal,
// and where they post, then any Custom field columns the person picked. Totals and margin live
// in the Client's own realm. `money` is the Workspace currency (#295).
const columnsFor = (money) => [
  {
    header: 'Client',
    icon: Building2,
    width: '220px',
    render: (c) => (
      <div className="flex min-w-0 items-center gap-2">
        <ClientAvatar client={c} />
        <span className="truncate font-medium text-foreground">{c.name}</span>
        <TierBadge tier={c.tier} />
      </div>
    ),
  },
  {
    header: 'Pipeline',
    icon: Workflow,
    // The card's bar, then only what is stalled, so the row reads like the card.
    render: (c) => {
      const pipeline = c.pipeline || {}
      if (workflowTotal(pipeline) === 0) return null
      return (
        <div className="flex min-w-0 items-center gap-3">
          <WorkflowBar pipeline={pipeline} className="w-24 shrink-0" />
          <PipelineSummary pipeline={pipeline} urgentOnly />
        </div>
      )
    },
  },
  {
    header: 'Next post',
    icon: CalendarClock,
    width: '170px',
    render: (c) => <NextPost at={c.pipeline?.next_post_at} />,
  },
  {
    header: 'Industry',
    icon: Tag,
    width: '150px',
    render: (c) => (c.is_internal ? null : <IndustryBadge industryValue={c.industry} />),
  },
  {
    header: 'Engagement',
    icon: Handshake,
    width: '150px',
    render: (c) => {
      const text = engagementText(c, money)
      return text ? <span className="text-foreground">{text}</span> : null
    },
  },
  {
    header: 'Platforms',
    icon: Share2,
    width: '90px',
    render: (c) => (c.platforms?.length ? <PlatformStack platforms={c.platforms} max={4} size={18} /> : null),
  },
]

/** The Clients list: one row per Client, opening its realm on click. */
export default function ClientsTable({ clients, isLoading, onOpen, extraColumns = [] }) {
  const { money } = useWorkspaceMoney()
  const base = useMemo(() => columnsFor(money), [money])
  // Custom field columns (#323) follow the built-in ones.
  const columns = extraColumns.length ? [...base, ...extraColumns] : base
  return (
    <CustomTable
      columns={columns}
      data={clients}
      isLoading={isLoading}
      onRowClick={onOpen}
      emptyMessage="No clients match these filters."
    />
  )
}
