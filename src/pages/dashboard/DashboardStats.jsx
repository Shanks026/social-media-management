import { Link } from 'react-router-dom'
import { addDays, endOfDay, format, parseISO, startOfDay, subMonths } from 'date-fns'
import { StatBar, StatCell } from '@/components/ui/stat-bar'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/AuthContext'
import { useGlobalPosts } from '@/api/useGlobalPosts'
import { useInvoices } from '@/api/invoices'
import { useTransactions } from '@/api/transactions'
import { useMyTasks } from '@/api/tasks'
import { useWorkspaceMoney } from '@/api/useWorkspaceMoney'
import { displayStatus, isLate, isUnfinished } from '@/lib/domain/deliverableStatus'
import { cn } from '@/lib/utils'
import { isInvoiceOverdue, isTaskOverdue } from './attention'

// A number that opens the list behind it. A failed read shows no number: the
// section below it says what went wrong.
function Stat({ label, value, sub, to, alert, query }) {
  const ready = !query.isLoading && !query.error
  return (
    <Link to={to} className="min-w-35 flex-1 transition-colors hover:bg-muted/40">
      <StatCell
        label={label}
        labelClass="mb-1 text-[13px]"
        value={ready ? value : query.error ? '—' : <Skeleton className="h-6 w-10" />}
        valueClass={cn('text-lg font-semibold tabular-nums', ready && alert && 'text-destructive')}
        sub={ready ? sub : null}
        subClass="mt-0.5"
        className="px-4 py-3"
      />
    </Link>
  )
}

const StatRow = ({ children }) => <StatBar className="overflow-hidden rounded-lg">{children}</StatBar>
const countStatus = (posts, status) => posts.filter((p) => displayStatus(p) === status).length
const sumOf = (rows, key) => rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0)

/** Owner and Admin: the state of the workspace. */
export function AdminStats() {
  const { formatCurrency } = useWorkspaceMoney()
  const posts = useGlobalPosts()
  const invoices = useInvoices()
  const transactions = useTransactions()

  const rows = posts.data ?? []
  const late = rows.filter((p) => isLate(p)).length
  const overdue = (invoices.data ?? []).filter((i) => isInvoiceOverdue(i))

  const now = new Date()
  const receivedIn = (month) =>
    sumOf(
      (transactions.data ?? []).filter(
        (t) =>
          t.type === 'INCOME' && t.status === 'PAID' && t.date && format(parseISO(t.date), 'yyyy-MM') === format(month, 'yyyy-MM'),
      ),
      'amount',
    )

  return (
    <StatRow>
      <Stat label="Late deliverables" value={late} alert={late > 0} to="/deliverables?health=late" query={posts} />
      <Stat
        label="Waiting for client"
        value={countStatus(rows, 'PENDING_APPROVAL')}
        to="/deliverables?status=PENDING_APPROVAL"
        query={posts}
      />
      <Stat label="To review" value={countStatus(rows, 'SUBMITTED')} to="/approvals" query={posts} />
      <Stat
        label="Overdue invoices"
        value={formatCurrency(sumOf(overdue, 'total'))}
        sub={`${overdue.length} invoice${overdue.length === 1 ? '' : 's'}`}
        alert={overdue.length > 0}
        to="/finance/invoices"
        query={invoices}
      />
      <Stat
        label="Received this month"
        value={formatCurrency(receivedIn(now))}
        sub={`${formatCurrency(receivedIn(subMonths(now, 1)))} last month`}
        to="/finance/overview"
        query={transactions}
      />
    </StatRow>
  )
}

/** Member: their own work. */
export function MemberStats() {
  const { user } = useAuth()
  const posts = useGlobalPosts()
  const tasks = useMyTasks()

  const mine = (posts.data ?? []).filter((p) => p.created_by === user?.id)
  const myTasks = (tasks.data ?? []).filter((t) => t.assigned_to === user?.id)
  const overdue = myTasks.filter((t) => isTaskOverdue(t)).length
  const changes = countStatus(mine, 'CHANGES_REQUESTED')

  const from = startOfDay(new Date())
  const to = endOfDay(addDays(from, 6))
  const dueThisWeek = mine.filter((p) => {
    const due = p.target_date && new Date(p.target_date)
    return due && due >= from && due <= to && isUnfinished(p)
  }).length

  return (
    <StatRow>
      <Stat label="Open tasks" value={myTasks.length} to="/tasks" query={tasks} />
      <Stat label="Overdue tasks" value={overdue} alert={overdue > 0} to="/tasks" query={tasks} />
      <Stat
        label="Changes requested"
        value={changes}
        alert={changes > 0}
        to="/deliverables?status=CHANGES_REQUESTED&mine=1"
        query={posts}
      />
      <Stat
        label="Waiting for review"
        value={countStatus(mine, 'SUBMITTED')}
        to="/deliverables?status=SUBMITTED&mine=1"
        query={posts}
      />
      <Stat label="Due this week" value={dueThisWeek} to="/deliverables?mine=1" query={posts} />
    </StatRow>
  )
}
