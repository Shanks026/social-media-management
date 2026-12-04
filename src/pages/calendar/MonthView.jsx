import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isToday,
} from 'date-fns'
import { cn } from '@/lib/utils'
import { Clock } from 'lucide-react'
import { useState } from 'react'
import { DayDetailDialog } from './DayDetailDialog'
import { displayStatus } from '@/lib/domain/deliverableStatus'
import { statusTone } from '@/lib/statusTone'
import { ClientLogo } from '@/components/ClientLogo'

export default function MonthView({
  currentMonth,
  postsByDate,
  clientId,
}) {
  const [selectedDate, setSelectedDate] = useState(null)
  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(monthStart)
  const startDate = startOfWeek(monthStart)
  const endDate = endOfWeek(monthEnd)

  const calendarDays = eachDayOfInterval({ start: startDate, end: endDate })
  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  const MAX_VISIBLE_POSTS = 3

  return (
    <div className="flex flex-col h-full bg-background text-foreground overflow-hidden">
      {/* Weekday Header */}
      <div className="grid grid-cols-7 border-b bg-muted/30">
        {weekDays.map((day) => (
          <div
            key={day}
            className="border-r px-2.5 py-2 text-xs font-medium text-muted-foreground last:border-r-0"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 flex-1 overflow-y-auto custom-scrollbar">
        {calendarDays.map((day, idx) => {
          const dateKey = format(day, 'yyyy-MM-dd')
          const posts = postsByDate[dateKey] || []
          const isCurrentMonth = isSameMonth(day, monthStart)
          const remainingCount = posts.length - MAX_VISIBLE_POSTS

          return (
            <div
              key={dateKey}
              onClick={() => setSelectedDate(day)}
              className={cn(
                'relative flex min-h-[140px] cursor-pointer flex-col border-r border-b p-1.5 transition-colors hover:bg-muted/20',
                !isCurrentMonth && 'bg-muted/20',
                idx % 7 === 6 && 'border-r-0',
              )}
            >
              {/* Date Header */}
              <div className="mb-1 flex items-center justify-between px-0.5">
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                    isToday(day)
                      ? 'bg-primary text-primary-foreground'
                      : isCurrentMonth
                        ? 'text-foreground'
                        : 'text-muted-foreground/50',
                  )}
                >
                  {format(day, 'd')}
                </span>
              </div>

              {/* Content Area */}
              {/* Events, Attio style: a light block in the status colour with a
                  solid accent on its left edge, the title in the colour's dark
                  shade, and the Client's logo on the workspace calendar. */}
              <div className="flex-1 space-y-1">
                {posts.slice(0, MAX_VISIBLE_POSTS).map((post) => {
                  const tone = post.isMeeting ? null : statusTone('deliverable', displayStatus(post))
                  return (
                  <button
                    key={post.version_id}
                    title={post.title}
                    className={cn(
                      'flex w-full items-center gap-1.5 rounded-l-none rounded-r-[5px] border-l-2 py-1 pr-1 pl-1.5 text-left text-xs transition-colors',
                      post.isMeeting
                        ? 'border-l-purple-600 bg-purple-50 text-purple-800 hover:bg-purple-100 dark:bg-purple-500/10 dark:text-purple-300 dark:hover:bg-purple-500/15'
                        : cn(tone.soft, tone.border),
                    )}
                  >
                    {post.isMeeting && <Clock className="size-3 shrink-0" />}
                    <span className="min-w-0 flex-1 truncate font-medium">{post.title}</span>
                    {!clientId && !post.isMeeting && post.client_name && (
                      <ClientLogo client={{ name: post.client_name, logo_url: post.client_logo }} size="size-4" />
                    )}
                  </button>
                  )
                })}

                {remainingCount > 0 && (
                  <button className="w-full rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                    +{remainingCount} more
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <DayDetailDialog
        date={selectedDate}
        posts={
          selectedDate ? postsByDate[format(selectedDate, 'yyyy-MM-dd')] : []
        }
        open={!!selectedDate}
        onOpenChange={() => setSelectedDate(null)}
      />
    </div>
  )
}
