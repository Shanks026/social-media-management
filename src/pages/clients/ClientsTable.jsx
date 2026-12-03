import { Building2, CalendarClock, Handshake, Share2, Tag, Workflow } from 'lucide-react'
import { CustomTable } from '@/components/CustomTable'
import TierBadge from '@/components/TierBadge'
import { PlatformStack } from '@/components/PlatformIcon'
import IndustryBadge from './IndustryBadge'
import { engagementText } from '@/lib/domain/clientEngagement'
import { ClientAvatar, NextPost, PipelineSummary } from './clientDisplay'

// Six columns, each answering one question about the Client: who, what
// field, what kind of deal, what is moving, when the next post goes out,
// and where they post. Totals and margin live
// in the Client's own realm.
const COLUMNS = [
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
      const text = engagementText(c)
      return text ? <span className="text-foreground">{text}</span> : null
    },
  },
  {
    header: 'Pipeline',
    icon: Workflow,
    render: (c) => <PipelineSummary pipeline={c.pipeline || {}} />,
  },
  {
    header: 'Next post',
    icon: CalendarClock,
    width: '170px',
    render: (c) => <NextPost at={c.pipeline?.next_post_at} />,
  },
  {
    header: 'Platforms',
    icon: Share2,
    width: '90px',
    render: (c) => (c.platforms?.length ? <PlatformStack platforms={c.platforms} max={4} size={18} /> : null),
  },
]

/** The Clients list: one row per Client, opening its realm on click. */
export default function ClientsTable({ clients, isLoading, onOpen }) {
  return (
    <CustomTable
      columns={COLUMNS}
      data={clients}
      isLoading={isLoading}
      onRowClick={onOpen}
      emptyMessage="No clients match these filters."
    />
  )
}
