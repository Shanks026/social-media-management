import { initials } from '@/lib/format'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import {
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CircleDot,
  Building2,
  Flag,
  Megaphone,
  UserRound,
  UserRoundCheck,
  UserRoundPen,
} from 'lucide-react'
import StatusBadge from '@/components/StatusBadge'
import { PriorityIcon } from '@/components/tasks/PriorityIcon'
import { priorityLabel, STATUSES } from '@/lib/domain/taskStatus'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import TaskWatchers from '@/components/tasks/TaskWatchers'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

// Sentinel for "no assignee" in the reassign picker.
const UNASSIGNED = '__unassigned__'

// The editable value cells borrow Attio's attribute rows: no border, a soft
// fill on hover, the value flush with the read-only rows around it.
const INLINE_TRIGGER =
  '-ml-2 h-8 w-full justify-between border-0 bg-transparent px-2 text-[13px] shadow-none transition-colors hover:bg-muted/70 focus-visible:ring-1 data-[state=open]:bg-muted/70 [&>svg]:opacity-0 hover:[&>svg]:opacity-60 data-[state=open]:[&>svg]:opacity-60'

/**
 * One attribute row, Attio style: an icon and a muted label on the left, the
 * value on the right, every row the same 32px height.
 */
function Attribute({ icon: Icon, label, children }) {
  return (
    <div className="grid min-h-8 grid-cols-[124px_1fr] items-center gap-x-2">
      <dt className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Icon className="size-3.5 shrink-0" />
        {label}
      </dt>
      <dd className="flex min-w-0 items-center text-[13px] text-foreground">{children}</dd>
    </div>
  )
}


function Avatar({ member }) {
  if (member?.avatar_url) {
    return (
      <img
        src={member.avatar_url}
        alt=""
        className={cn('size-5 shrink-0 rounded-full object-cover', member._removed && 'grayscale')}
      />
    )
  }
  return (
    <span
      className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold',
        member?._removed ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary',
      )}
    >
      {initials(member?.full_name, { email: member?.email, max: 1 })}
    </span>
  )
}

function MemberChip({ member, isSelf }) {
  if (!member) return <span className="text-muted-foreground">Unassigned</span>
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', member._removed && 'opacity-60')}>
      <Avatar member={member} />
      <span className="truncate">
        {member.full_name || member.email}
        {isSelf && <span className="text-muted-foreground"> (You)</span>}
        {member._removed && <span className="text-muted-foreground"> (Removed)</span>}
      </span>
    </span>
  )
}

/**
 * The task's attributes, as the record page's right sidebar. Status and
 * Assigned to edit in place, because those are what a person opens a task to
 * change; the rest is read-only and lives behind Edit.
 */
export default function TaskMetaRail({
  task,
  client,
  campaign,
  memberMap,
  currentUserId,
  watcherIds,
  canToggle,
  canReassign,
  onStatusChange,
  onReassign,
  isBusy,
}) {
  const assignee = task.assigned_to ? memberMap[task.assigned_to] : null
  const creator = memberMap[task.created_by]

  // Who actually assigned the current holder: the latest 'assigned' activity
  // row's actor, not the creator. Resolved by the page and passed down.
  const assigner = task.assigner_id ? memberMap[task.assigner_id] : null

  const assigneeOptions = Object.values(memberMap).filter(
    (m) =>
      !m._removed &&
      // Owner/superadmin are excluded as a target for anyone else, but the
      // current user can always assign a task to themselves:
      // enforce_task_assignment permits self-assignment regardless of role.
      (m.member_user_id === currentUserId ||
        (m.system_role !== 'owner' && m.system_role !== 'superadmin')),
  )

  const overdue =
    task.due_at &&
    new Date(task.due_at).getTime() < new Date().getTime() &&
    !['COMPLETED', 'ARCHIVED'].includes(task.status)

  const clientPath = client ? (client.is_internal ? '/myorganization/overview' : `/clients/${client.id}/overview`) : null

  return (
    <div className="space-y-6">
      <section>
        <div className="mb-2 flex h-7 items-center justify-between gap-2">
          <h2 className="text-[13px] font-medium text-foreground">Details</h2>
          <TaskWatchers watcherIds={watcherIds} memberMap={memberMap} />
        </div>

        <dl className="space-y-0.5">
          <Attribute icon={CircleDot} label="Status">
            {canToggle ? (
              <Select
                value={task.status}
                onValueChange={(next) => next !== task.status && onStatusChange(next)}
                disabled={isBusy}
              >
                <SelectTrigger className={INLINE_TRIGGER}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((key) => (
                    <SelectItem key={key} value={key}>
                      <StatusBadge entity="task" status={key} size="sm" />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <StatusBadge entity="task" status={task.status} size="sm" />
            )}
          </Attribute>

          <Attribute icon={Flag} label="Priority">
            {task.priority ? (
              <span className="inline-flex items-center gap-2">
                <PriorityIcon priority={task.priority} />
                {priorityLabel(task.priority)}
              </span>
            ) : (
              <span className="text-muted-foreground">None</span>
            )}
          </Attribute>

          <Attribute icon={UserRoundCheck} label="Assigned to">
            {canReassign ? (
              <Select
                value={task.assigned_to ?? UNASSIGNED}
                onValueChange={(next) => onReassign(next === UNASSIGNED ? null : next)}
                disabled={isBusy}
              >
                <SelectTrigger className={INLINE_TRIGGER}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNASSIGNED}>
                    <span className="text-muted-foreground">Unassigned</span>
                  </SelectItem>
                  {assigneeOptions.map((m) => (
                    <SelectItem key={m.member_user_id} value={m.member_user_id}>
                      <MemberChip member={m} isSelf={m.member_user_id === currentUserId} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <MemberChip member={assignee} isSelf={task.assigned_to === currentUserId} />
            )}
          </Attribute>

          {assignee && assigner && (
            <Attribute icon={UserRoundPen} label="Assigned by">
              <MemberChip member={assigner} isSelf={task.assigner_id === currentUserId} />
            </Attribute>
          )}

          <Attribute icon={CalendarClock} label="Due">
            {task.due_at ? (
              <span className={cn('inline-flex items-center gap-1.5', overdue && 'text-red-700 dark:text-red-400')}>
                {overdue && <span className="size-1.5 shrink-0 rounded-full bg-red-500" />}
                {format(new Date(task.due_at), 'd MMM yyyy')}
                {overdue && <span>· Overdue</span>}
              </span>
            ) : (
              <span className="text-muted-foreground">No due date</span>
            )}
          </Attribute>

          <Attribute icon={Building2} label="Client">
            {client ? (
              <Link
                to={clientPath}
                className="-ml-1.5 inline-flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-muted/70"
              >
                <ClientAvatar client={client} size="sm" />
                <span className="truncate">{client.name}</span>
              </Link>
            ) : (
              <span className="text-muted-foreground">General</span>
            )}
          </Attribute>

          {campaign && (
            <Attribute icon={Megaphone} label="Campaign">
              <Link
                to={`/campaigns/${campaign.id}`}
                className="-ml-1.5 truncate rounded-md px-1.5 py-1 transition-colors hover:bg-muted/70"
              >
                {campaign.name}
              </Link>
            </Attribute>
          )}
        </dl>
      </section>

      <section className="border-t pt-4">
        <h2 className="mb-2 flex h-7 items-center text-[13px] font-medium text-foreground">Record</h2>
        <dl className="space-y-0.5">
          <Attribute icon={UserRound} label="Created by">
            <MemberChip member={creator} isSelf={task.created_by === currentUserId} />
          </Attribute>
          <Attribute icon={CalendarPlus} label="Created on">
            {format(new Date(task.created_at), 'd MMM yyyy')}
          </Attribute>
          {task.completed_at && (
            <Attribute icon={CalendarCheck} label="Completed on">
              {format(new Date(task.completed_at), 'd MMM yyyy')}
            </Attribute>
          )}
        </dl>
      </section>
    </div>
  )
}
