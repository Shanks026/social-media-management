import { differenceInCalendarDays } from 'date-fns'
import { formatDate, initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getUrgencyStatus } from '@/lib/client-helpers'
import { WORKFLOW_KEYS } from '@/lib/domain/clientStatus'
import { statusTone } from '@/lib/statusTone'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'

// Shared pieces of the Clients list, so the table and the card grid say the
// same thing the same way.

export function ClientAvatar({ client, className }) {
  return (
    <div className={cn('size-5 shrink-0 overflow-hidden rounded-[5px] bg-muted', className)}>
      {client.logo_url ? (
        <img src={client.logo_url} alt="" className="size-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-[9px] font-semibold text-muted-foreground">
          {initials(client.name || 'CL')}
        </div>
      )}
    </div>
  )
}

// The deliverable stages the Clients list shows, in workflow order, coloured
// by the shared status tones so they match StatusBadge everywhere else.
// Awaiting approval and needs revision are where work stalls.
export const PIPELINE_STAGES = [
  { key: 'pending', status: 'PENDING_APPROVAL', label: 'Awaiting approval', urgent: true },
  { key: 'revisions', status: 'NEEDS_REVISION', label: 'Needs revision', urgent: true },
  { key: 'drafts', status: 'DRAFT', label: 'Draft' },
  { key: 'approved', status: 'APPROVED', label: 'Approved' },
  { key: 'scheduled', status: 'SCHEDULED', label: 'Scheduled' },
].map((s) => ({ ...s, tone: statusTone('deliverable', s.status) }))

// Status colours as text, from the same families as the shared status tones.
// Light mode uses -700, dark mode -400: both clear WCAG AA (4.5:1) for small
// text on the page background (light about 5-7:1 on white, dark 7-9:1 on
// #0a0a0a), and -700 reads brighter than the badge's -800.
const TEXT_TONE = {
  DRAFT: 'text-blue-700 dark:text-blue-400',
  PENDING_APPROVAL: 'text-orange-700 dark:text-orange-400',
  NEEDS_REVISION: 'text-pink-700 dark:text-pink-400',
  APPROVED: 'text-green-700 dark:text-green-400',
  SCHEDULED: 'text-purple-700 dark:text-purple-400',
}

/** A status in its colour, as text: "2 Awaiting approval". */
export function StageChip({ stage, count }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium', TEXT_TONE[stage.status])}>
      <span className="tabular-nums">{count}</span>
      {stage.label}
    </span>
  )
}

/** The stages that have work, most pressing first, at most `max` of them. */
export function PipelineSummary({ pipeline = {}, max = 2, urgentOnly = false, empty = null }) {
  const stages = PIPELINE_STAGES
    .filter((s) => !urgentOnly || s.urgent)
    .map((s) => ({ stage: s, count: pipeline[s.key] || 0 }))
    .filter((s) => s.count > 0)
  if (stages.length === 0) return empty
  const rest = stages.slice(max).reduce((n, s) => n + s.count, 0)
  return (
    <span className="inline-flex min-w-0 items-center gap-3">
      {stages.slice(0, max).map((s) => (
        <StageChip key={s.stage.key} stage={s.stage} count={s.count} />
      ))}
      {rest > 0 && <span className="text-xs tabular-nums text-muted-foreground">+{rest}</span>}
    </span>
  )
}

// One continuous bar for the deliverable workflow, Attio style: a thin muted
// track with a rounded segment per stage, in workflow order, sized by count
// and coloured by the shared status tones. Hovering it opens the breakdown:
// every stage with its count, so the colours never need guessing.
const BAR_STAGES = WORKFLOW_KEYS.map((key) => PIPELINE_STAGES.find((s) => s.key === key))

export function WorkflowBar({ pipeline = {}, className }) {
  const stages = BAR_STAGES.map((s) => ({ ...s, n: pipeline[s.key] || 0 }))
  const total = stages.reduce((n, s) => n + s.n, 0)
  return (
    <HoverCard openDelay={150} closeDelay={80}>
      <HoverCardTrigger asChild>
        {/* An invisible ::before widens the hover target past the 4px bar
            without taking space, so the card keeps its height. Each segment
            keeps a minimum width so a stage with 1 among 30 still reads. */}
        <div
          className={cn(
            "relative flex h-1 w-full cursor-default gap-[3px] rounded-full bg-muted before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']",
            className,
          )}
        >
          {stages
            .filter((s) => s.n > 0)
            .map((s) => (
              <div key={s.key} className={cn('h-full min-w-2 rounded-full', s.tone.dot)} style={{ flexGrow: s.n }} />
            ))}
        </div>
      </HoverCardTrigger>
      {/* Portalled, but React still bubbles its clicks to the card or row. */}
      <HoverCardContent align="start" className="w-56 p-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b px-3 py-2 text-xs">
          <span className="font-medium text-foreground">Workflow</span>
          <span className="tabular-nums text-muted-foreground">{total} {total === 1 ? 'deliverable' : 'deliverables'}</span>
        </div>
        <ul className="space-y-1.5 px-3 py-2.5">
          {stages.map((s) => (
            <li key={s.key} className={cn('flex items-center gap-2 text-[13px]', s.n === 0 && 'text-muted-foreground')}>
              <span className={cn('size-2 shrink-0 rounded-full', s.n > 0 ? s.tone.dot : 'bg-muted-foreground/30')} />
              <span className="flex-1 truncate">{s.label}</span>
              <span className="tabular-nums">{s.n}</span>
            </li>
          ))}
        </ul>
      </HoverCardContent>
    </HoverCard>
  )
}

// "Today", "Tomorrow", "In 3 days", "2 days late": when, in words, beside the date.
function relativeDay(at) {
  const days = differenceInCalendarDays(new Date(at), new Date())
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days > 1) return `In ${days} days`
  return days === -1 ? '1 day late' : `${-days} days late`
}

/** Next scheduled post with a health dot, or `empty` when nothing is scheduled. */
export function NextPost({ at, empty = null }) {
  const health = getUrgencyStatus(at)
  if (!at || !health) return empty
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px]">
      <span className={cn('size-1.5 shrink-0 rounded-full', health.color)} />
      {formatDate(at)}
      <span className="text-muted-foreground">{relativeDay(at)}</span>
    </span>
  )
}
