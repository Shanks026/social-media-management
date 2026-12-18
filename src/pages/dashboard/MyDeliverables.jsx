import { useNavigate } from 'react-router-dom'
import { Building2, CalendarClock, CircleDot, FileText } from 'lucide-react'
import { CustomTable } from '@/components/CustomTable'
import { ClientLogo } from '@/components/ClientLogo'
import StatusBadge from '@/components/StatusBadge'
import { useAuth } from '@/context/AuthContext'
import { useGlobalPosts } from '@/api/useGlobalPosts'
import { displayStatus, isLate, isUnfinished } from '@/lib/domain/deliverableStatus'
import { formatDate } from '@/lib/format'
import DashboardSection from './DashboardSection'

const SHOWN = 8

const columns = [
  {
    header: 'Title',
    icon: FileText,
    width: '320px',
    render: (p) => <span className="block truncate font-medium text-foreground">{p.title || 'Untitled'}</span>,
  },
  {
    header: 'Client',
    icon: Building2,
    width: '200px',
    render: (p) => (
      <div className="flex min-w-0 items-center gap-2">
        <ClientLogo client={{ name: p.client_name, logo_url: p.client_logo }} size="size-5" />
        <span className="truncate">{p.client_name}</span>
      </div>
    ),
  },
  { header: 'Status', icon: CircleDot, width: '170px', render: (p) => <StatusBadge status={displayStatus(p)} /> },
  {
    header: 'Target date',
    icon: CalendarClock,
    width: '140px',
    render: (p) =>
      p.target_date ? <span className={isLate(p) ? 'text-destructive' : undefined}>{formatDate(p.target_date)}</span> : null,
  },
]

/** Member: the Deliverables they made that still need work, the soonest due first. */
export default function MyDeliverables() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const posts = useGlobalPosts()

  const rows = (posts.data ?? [])
    .filter((p) => p.created_by === user?.id && isUnfinished(p))
    .sort((a, b) => String(a.target_date ?? '9999').localeCompare(String(b.target_date ?? '9999')))

  return (
    <DashboardSection title="My deliverables" count={rows.length} to="/deliverables?mine=1" framed={false} error={posts.error}>
      <CustomTable
        columns={columns}
        data={rows.slice(0, SHOWN)}
        isLoading={posts.isLoading}
        onRowClick={(p) => navigate(`/clients/${p.client_id}/deliverables/${p.version_id}`)}
        emptyMessage="No open deliverables."
      />
    </DashboardSection>
  )
}
