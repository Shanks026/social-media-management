import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { addDays, endOfDay, format, isToday, isTomorrow, startOfDay } from 'date-fns'
import { CalendarDays, ListChecks, Video } from 'lucide-react'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useAuth } from '@/context/AuthContext'
import { useGlobalPosts } from '@/api/useGlobalPosts'
import { useMeetingsBetween } from '@/api/meetings'
import { useMyTasks } from '@/api/tasks'
import { displayStatus } from '@/lib/domain/deliverableStatus'
import StatusIcon from '@/components/StatusIcon'
import DashboardSection from './DashboardSection'

const dayLabel = (date) => (isToday(date) ? 'Today' : isTomorrow(date) ? 'Tomorrow' : format(date, 'EEEE, d MMM'))

/** The next seven days: Deliverables, meetings and the caller's tasks, by day. */
export default function ThisWeek({ className }) {
  const { user } = useAuth()
  const from = useMemo(() => startOfDay(new Date()), [])
  const to = useMemo(() => endOfDay(addDays(from, 6)), [from])

  const posts = useGlobalPosts()
  const meetings = useMeetingsBetween({ from, to })
  const tasks = useMyTasks()

  const items = [
    ...(posts.data ?? [])
      .filter((p) => displayStatus(p) !== 'ARCHIVED')
      .map((p) => ({
        id: `deliverable-${p.id}`,
        at: p.target_date,
        title: p.title || 'Untitled',
        status: displayStatus(p),
        to: `/clients/${p.client_id}/deliverables/${p.version_id}`,
      })),
    ...(meetings.data ?? []).map((m) => ({
      id: `meeting-${m.id}`,
      at: m.datetime,
      title: m.title,
      icon: Video,
      time: format(new Date(m.datetime), 'h:mm a'),
      to: '/operations/meetings',
    })),
    ...(tasks.data ?? [])
      .filter((t) => t.assigned_to === user?.id)
      .map((t) => ({ id: `task-${t.id}`, at: t.due_at, title: t.title, icon: ListChecks, to: `/tasks/${t.id}` })),
  ]
    .filter((i) => i.at)
    .map((i) => ({ ...i, at: new Date(i.at) }))
    .filter((i) => i.at >= from && i.at <= to)
    .sort((a, b) => a.at - b.at)

  const days = Object.entries(Object.groupBy(items, (i) => format(i.at, 'yyyy-MM-dd')))

  return (
    <DashboardSection
      title="This week"
      to="/calendar"
      linkLabel="Calendar"
      isLoading={posts.isLoading || meetings.isLoading || tasks.isLoading}
      error={posts.error ?? meetings.error ?? tasks.error}
      className={className}
    >
      {days.length === 0 ? (
        <Empty size="sm">
          <EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>Nothing planned in the next 7 days</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="max-h-90 space-y-2 overflow-y-auto py-2">
          {days.map(([key, dayItems]) => (
            <div key={key}>
              <p className="px-3 py-1 text-xs text-muted-foreground">{dayLabel(dayItems[0].at)}</p>
              {dayItems.map((item) => (
                <Link key={item.id} to={item.to} className="flex h-8 items-center gap-2 px-3 text-[13px] hover:bg-muted/40">
                  <span className="flex size-3.5 shrink-0 items-center justify-center">
                    {item.icon ? (
                      <item.icon className="size-3.5 text-muted-foreground" />
                    ) : (
                      <StatusIcon status={item.status} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-foreground">{item.title}</span>
                  {item.time && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{item.time}</span>}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </DashboardSection>
  )
}
