import { useNavigate } from 'react-router-dom'
import { Building2, CalendarClock, CircleAlert, Clock, PenLine } from 'lucide-react'
import { CustomTable } from '@/components/CustomTable'
import { ClientLogo } from '@/components/ClientLogo'
import { useClients } from '@/api/clients'
import { useGlobalPosts } from '@/api/useGlobalPosts'
import { displayStatus, isLate, isUnfinished } from '@/lib/domain/deliverableStatus'
import { formatDate } from '@/lib/format'
import DashboardSection from './DashboardSection'

const SHOWN = 8
const IN_PROGRESS = ['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY', 'NEEDS_REVISION']

// A zero stays an empty cell, so the rows with work stand out.
const columns = [
  {
    header: 'Client',
    icon: Building2,
    width: '280px',
    render: (c) => (
      <div className="flex min-w-0 items-center gap-2">
        <ClientLogo client={c} size="size-5" />
        <span className="truncate font-medium text-foreground">{c.name}</span>
      </div>
    ),
  },
  {
    header: 'Late',
    icon: CircleAlert,
    width: '110px',
    align: 'right',
    render: (c) => (c.late ? <span className="text-destructive">{c.late}</span> : null),
  },
  { header: 'In progress', icon: PenLine, width: '140px', align: 'right', render: (c) => c.inProgress || null },
  { header: 'Waiting for client', icon: Clock, width: '170px', align: 'right', render: (c) => c.waiting || null },
  { header: 'Next post', icon: CalendarClock, width: '150px', render: (c) => (c.next ? formatDate(c.next) : null) },
]

/** Owner and Admin: every active Client and where its work stands, the most late first. */
export default function ClientsTable() {
  const navigate = useNavigate()
  const clients = useClients()
  const posts = useGlobalPosts()

  const now = new Date()
  const rows = (clients.data?.realClients ?? [])
    .filter((c) => c.status === 'ACTIVE')
    .map((client) => {
      const own = (posts.data ?? []).filter((p) => p.client_id === client.id)
      const upcoming = own
        .filter((p) => isUnfinished(p) && p.target_date && new Date(p.target_date) >= now)
        .map((p) => new Date(p.target_date))
      return {
        ...client,
        late: own.filter((p) => isLate(p, now)).length,
        inProgress: own.filter((p) => IN_PROGRESS.includes(displayStatus(p))).length,
        waiting: own.filter((p) => displayStatus(p) === 'PENDING_APPROVAL').length,
        next: upcoming.length ? new Date(Math.min(...upcoming)) : null,
      }
    })
    .sort((a, b) => b.late - a.late || b.waiting - a.waiting || a.name.localeCompare(b.name))

  return (
    <DashboardSection title="Clients" count={rows.length} to="/clients" framed={false} error={clients.error ?? posts.error}>
      <CustomTable
        columns={columns}
        data={rows.slice(0, SHOWN)}
        isLoading={clients.isLoading || posts.isLoading}
        onRowClick={(c) => navigate(`/clients/${c.id}/overview`)}
        emptyMessage="No active clients yet."
      />
    </DashboardSection>
  )
}
