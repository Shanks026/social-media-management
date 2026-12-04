import { PlatformIcon } from '@/components/PlatformIcon'
import {
  format,
  startOfWeek,
  eachDayOfInterval,
  addDays,
  isToday,
  setHours,
  isSameDay,
} from 'date-fns'
import { cn } from '@/lib/utils'
import {
  Clock,
} from 'lucide-react'
import { useState, useEffect } from 'react'
import { DayDetailDialog } from './DayDetailDialog' // Import the dialog
import { displayStatus } from '@/lib/domain/deliverableStatus'
import { statusTone } from '@/lib/statusTone'

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const ROW_HEIGHT = 80
const DURATION_MS = 60 * 60 * 1000 // treat each event as 1 hour for overlap detection

function assignColumns(posts) {
  if (!posts.length) return []
  const sorted = [...posts].sort(
    (a, b) => new Date(a.target_date) - new Date(b.target_date),
  )
  const colEnds = [] // end time (ms) of last event in each column
  const assignments = sorted.map((post) => {
    const start = new Date(post.target_date).getTime()
    const end = start + DURATION_MS
    let col = colEnds.findIndex((endTime) => endTime <= start)
    if (col === -1) {
      col = colEnds.length
      colEnds.push(end)
    } else colEnds[col] = end
    return { post, col }
  })
  const total = colEnds.length
  return assignments.map(({ post, col }) => ({ post, col, total }))
}

export default function WeekView({ currentMonth, postsByDate, clientId }) {
  const [now, setNow] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState(null) // State for the dialog

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])

  const startDate = startOfWeek(currentMonth)
  const days = eachDayOfInterval({
    start: startDate,
    end: addDays(startDate, 6),
  })

  const getTopOffset = (date) => {
    const d = new Date(date)
    return d.getHours() * ROW_HEIGHT + (d.getMinutes() * ROW_HEIGHT) / 60
  }

  const currentTimeTop = getTopOffset(now)

  return (
    <div className="flex flex-col h-[calc(100vh-200px)] overflow-hidden bg-background">
      {/* Header */}
      <div className="flex border-b bg-muted/5 [scrollbar-gutter:stable] overflow-y-hidden">
        <div className="w-16 border-r shrink-0" />
        {days.map((day) => (
          <div
            key={day.toString()}
            className="flex-1 py-3 text-center border-r last:border-r-0"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {format(day, 'EEE')}
            </p>
            <span
              className={cn(
                'mx-auto mt-1 flex size-7 items-center justify-center rounded-full text-sm font-medium tabular-nums',
                isToday(day)
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground',
              )}
            >
              {format(day, 'd')}
            </span>
          </div>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto relative custom-scrollbar [scrollbar-gutter:stable]">
        <div className="flex min-h-[1920px] relative">
          {/* Current Time Indicator Line */}
          {days.some((day) => isSameDay(day, now)) && (
            <div
              className="absolute left-16 right-0 border-t-2 border-blue-500 z-40 pointer-events-none"
              style={{ top: `${currentTimeTop}px` }}
            >
              <div className="absolute -left-1.5 -top-1.5 size-3 bg-blue-500 rounded-full shadow-sm" />
            </div>
          )}

          {/* Time Labels Sidebar */}
          <div className="w-16 border-r bg-muted/5 sticky left-0 z-20 shrink-0">
            {HOURS.map((hour) => (
              <div
                key={hour}
                style={{ height: `${ROW_HEIGHT}px` }}
                className="border-b border-muted/30 p-2 text-[10px] font-medium text-muted-foreground/80 text-right"
              >
                {format(setHours(new Date(), hour), 'ha')}
              </div>
            ))}
          </div>

          <div className="flex flex-1 relative">
            {days.map((day) => {
              const dateKey = format(day, 'yyyy-MM-dd')
              const posts = postsByDate[dateKey] || []
              const isCurrentDay = isSameDay(day, now)

              return (
                <div
                  key={day.toString()}
                  onClick={() => setSelectedDate(day)} // Trigger dialog on column click
                  className={cn(
                    'flex-1 border-r last:border-r-0 relative cursor-pointer transition-colors hover:bg-muted/5',
                    isCurrentDay && 'bg-primary/[0.03]',
                  )}
                >
                  {HOURS.map((h) => (
                    <div
                      key={h}
                      style={{ height: `${ROW_HEIGHT}px` }}
                      className="border-b border-muted/30 w-full"
                    />
                  ))}

                  {assignColumns(posts).map(({ post, col, total }) => {
                    const topPos = getTopOffset(post.target_date)
                    const leftPct = (col / total) * 100
                    const rightPct = ((total - col - 1) / total) * 100
                    return (
                      <button
                        key={post.version_id}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedDate(day)
                        }}
                        style={{
                          top: `${topPos}px`,
                          height: '60px',
                          left: `calc(${leftPct}% + 2px)`,
                          right: `calc(${rightPct}% + 2px)`,
                        }}
                        // Attio-style event: a tinted block in the status
                        // colour with a solid accent on its left edge.
                        className={cn(
                          'absolute z-10 flex flex-col gap-0.5 overflow-hidden rounded-l-none rounded-r-md border-l-[3px] px-2 py-1 text-left transition-shadow hover:z-30 hover:shadow-md',
                          post.isMeeting
                            ? 'border-l-purple-600 bg-purple-50 text-purple-800 dark:bg-purple-500/10 dark:text-purple-300'
                            : (() => {
                                const tone = statusTone('deliverable', displayStatus(post))
                                return cn(tone.soft, tone.border)
                              })(),
                        )}
                      >
                        <p className="truncate text-xs leading-tight font-medium">{post.title}</p>
                        <div className="flex min-w-0 items-center gap-1 text-[11px] leading-tight opacity-80">
                          {post.isMeeting ? (
                            <Clock className="size-3 shrink-0" />
                          ) : (
                            post.platforms?.[0] && <PlatformIcon platform={post.platforms[0]} size={12} />
                          )}
                          <span className="shrink-0 tabular-nums">{format(new Date(post.target_date), 'h:mm a')}</span>
                          {!clientId && post.client_name && <span className="truncate">· {post.client_name}</span>}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Day Detail Dialog Integration */}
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
