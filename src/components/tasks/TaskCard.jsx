import { PlatformIcon } from '@/components/PlatformIcon'
import { MemberAvatar } from '@/components/MemberAvatar'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Building2,
  Circle,
  CircleDashed,
  CheckCircle2,
  Archive,
  Pencil,
  Trash2,
  MoreHorizontal,
  Megaphone,
  Play,
  PencilRuler,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { useUpdateTaskStatus, useDeleteTask, useTaskDeliverables } from '@/api/tasks'
import { usePermissions } from '@/api/usePermissions'
import { getUrgencyStatus } from '@/lib/client-helpers'
import StatusBadge from '@/components/StatusBadge'

// Matches the icon treatment used in the campaign's Deliverables table
// (CampaignDetailPage) — a distinct, PNG-based icon set from the shared
// SVG PlatformIcon in @/components/PlatformIcon, kept local for visual parity.
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import TaskDialog from '@/components/tasks/TaskDialog'
import { taskStatusCfg } from '@/components/tasks/taskPresentation'
import { PriorityIcon } from '@/components/tasks/PriorityIcon'
import { priorityLabel } from '@/lib/domain/taskStatus'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// ─── Shared constants ─────────────────────────────────────────────────────────

/**
 * A status rendered inline inside a sentence — the activity feed's "moved this
 * from X to Y", and the notification bell's "Task status updated to X". Lives
 * here rather than at either call site because both need the same pill and it
 * reads straight off the two maps above.
 */
export function StatusChip({ status }) {
  const cfg = taskStatusCfg(status)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 align-middle text-xs font-medium',
        cfg.className,
      )}
    >
      <span className={cn('size-1.5 shrink-0 rounded-full', cfg.dot)} />
      {cfg.label || 'Unknown'}
    </span>
  )
}

// ─── Deliverable Preview Row ───────────────────────────────────────────────────

// A single linked-deliverable preview row, used on the task detail page's
// Deliverables tab. `client` is passed only for general (clientless) tasks,
// where linked deliverables can span clients and need labelling.
export function DeliverablePreviewRow({ post, client }) {
  const isCompleted = ['PUBLISHED', 'ARCHIVED'].includes(post.status)
  const health = !isCompleted ? getUrgencyStatus(post.target_date) : null
  return (
    <Link
      to={`/clients/${post.client_id}/deliverables/${post.id}`}
      className="group flex items-center gap-4 flex-1 min-w-0 rounded-lg border border-border/50 hover:bg-muted/40 transition-colors px-3 py-2.5"
    >
      {post.media_urls?.[0] ? (
        <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-border/50 bg-muted relative">
          {post.media_urls[0].match(/\.(mp4|mov|webm)$/i) ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/90">
              <Play className="size-4 text-white fill-current" />
            </div>
          ) : (
            <img src={post.media_urls[0]} alt="" className="w-full h-full object-cover" />
          )}
        </div>
      ) : (
        <div className="w-12 h-12 rounded-lg shrink-0 border border-border/50 bg-muted flex items-center justify-center">
          <PencilRuler className="size-5 text-muted-foreground/40" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate text-foreground leading-tight">
          {post.title || 'Untitled'}
        </p>
        {client && (
          <span className="flex items-center gap-1.5 mt-1">
            <ClientAvatar client={client} size="sm" />
            <span className="text-xs text-muted-foreground truncate">{client.name}</span>
          </span>
        )}
        {post.target_date && (
          <div className="flex items-center gap-1.5 mt-1.5">
            {health?.color && (
              <div className="relative flex h-2 w-2 items-center justify-center shrink-0">
                {health.pulse && (
                  <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-75', health.color)} />
                )}
                <span className={cn('relative inline-flex h-2 w-2 rounded-full', health.color)} />
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {post.status === 'PUBLISHED' ? 'Published' : 'Target'}
              {' · '}
              {format(parseISO(post.target_date), 'MMM d, yyyy')}
            </p>
          </div>
        )}
      </div>

      <div className="shrink-0 flex flex-col items-end gap-2">
        <StatusBadge status={post.status} />
        {post.platforms?.length > 0 && (
          <div className="flex items-center -space-x-1">
            {post.platforms.map((p) => (
              <PlatformIcon key={p} platform={p} size={20} />
            ))}
          </div>
        )}
      </div>
    </Link>
  )
}

// ─── Task Card ────────────────────────────────────────────────────────────────

export default function TaskCard({ task, clientMap, campaignMap = {}, memberMap = {}, currentUserId = null }) {
  const navigate = useNavigate()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const { isAdmin, canAssignTasks } = usePermissions()

  const isCreator  = task.created_by === currentUserId
  const isAssignee = task.assigned_to === currentUserId
  // isAdmin already means owner OR admin OR superadmin — matches the DB's
  // is_workspace_admin(), which update_task_status/reassign_task actually
  // check. This was isOwner alone, so an admin who reassigned a task away
  // from themselves lost canEdit/canToggle here even though the RPCs would
  // still have allowed them. Same fix in TaskDetailPage.jsx.
  const canEdit    = isAdmin || isCreator
  const canToggle  = isAdmin || isCreator || isAssignee

  const { mutate: updateStatus, isPending: isSettingStatus } = useUpdateTaskStatus({
    onError: (err) => toast.error('Failed to update task: ' + err.message),
  })

  const { mutate: deleteTaskById, isPending: isDeleting } = useDeleteTask({
    onSuccess: () => {
      toast.success('Task deleted')
    },
    onError: (err) => toast.error('Failed to delete task: ' + err.message),
  })

  const { data: linkedPosts = [] } = useTaskDeliverables(task.id)
  const setStatus = (status) => updateStatus({ id: task.id, status })
  const remove = () => deleteTaskById(task.id)

  const isBusy = isSettingStatus || isDeleting
  const overdue =
    task.due_at &&
    new Date(task.due_at).getTime() < new Date().getTime() &&
    (task.status === 'TODO' || task.status === 'IN_PROGRESS')
  const client = clientMap[String(task.client_id)]
  const campaign = task.campaign_id ? campaignMap[String(task.campaign_id)] : null
  const assignee = task.assigned_to ? memberMap[task.assigned_to] : null
  const creatorMember = memberMap[task.created_by]
  const displayDate =
    task.status === 'COMPLETED' && task.completed_at ? task.completed_at : task.due_at

  const handleStatusClick = () => {
    if (task.status === 'TODO') setStatus('IN_PROGRESS')
    else if (task.status === 'IN_PROGRESS') setStatus('COMPLETED')
    else if (task.status === 'COMPLETED') setStatus('TODO')
  }

  const canAdvance = canToggle && task.status !== 'ARCHIVED' && !isBusy
  const person = canAssignTasks ? assignee : creatorMember
  const personName = person?.full_name || person?.email || 'Team member'
  const dueLabel = displayDate
    ? `${task.status === 'COMPLETED' ? 'Done' : overdue ? 'Overdue' : 'Due'} ${format(new Date(displayDate), 'd MMM')}`
    : null
  const personTitle = person
    ? `${canAssignTasks ? 'Assigned to' : 'Assigned by'} ${personName}` +
      (person._removed ? ' (Removed)' : '') +
      (canAssignTasks && task.assigned_to === currentUserId ? ' (You)' : '')
    : ''

  // Same card language as the Clients grid (ClientCard): flat, thin border,
  // a soft hover fill, 13px text. Title and menu on top, then what state the
  // work is in, then a footer with who it is for, when it is due and who has it.
  return (
    <>
      <div
        role="link"
        tabIndex={0}
        onClick={() => navigate(`/tasks/${task.id}`)}
        onKeyDown={(e) => e.key === 'Enter' && navigate(`/tasks/${task.id}`)}
        className={cn(
          'group flex h-full cursor-pointer flex-col gap-3 rounded-lg border border-border/80 bg-background p-4 text-left transition-colors',
          'hover:border-border hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          task.status === 'ARCHIVED' && 'opacity-60',
        )}
      >
        {/* What */}
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start gap-2">
              {task.priority && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/* Centred on the title's first line (20px). */}
                    <span className="flex h-5 shrink-0 items-center" onClick={(e) => e.stopPropagation()}>
                      <PriorityIcon priority={task.priority} />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{priorityLabel(task.priority)} priority</TooltipContent>
                </Tooltip>
              )}
              <p
                className={cn(
                  'line-clamp-2 text-sm font-medium leading-5 text-foreground',
                  task.status === 'COMPLETED' && 'text-muted-foreground line-through',
                )}
              >
                {task.title}
              </p>
            </div>
            {task.description && (
              <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{task.description}</p>
            )}
          </div>

          {(canToggle || canEdit) && (
            <div className="-mr-1.5 -mt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    disabled={isBusy}
                    aria-label="Task actions"
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {canToggle && task.status !== 'IN_PROGRESS' && (
                    <DropdownMenuItem onClick={() => setStatus('IN_PROGRESS')}>
                      <CircleDashed className="size-3.5 mr-2 text-amber-500" /> {taskStatusCfg('IN_PROGRESS').label}
                    </DropdownMenuItem>
                  )}
                  {canToggle && task.status !== 'COMPLETED' && (
                    <DropdownMenuItem onClick={() => setStatus('COMPLETED')}>
                      <CheckCircle2 className="size-3.5 mr-2 text-emerald-500" /> {taskStatusCfg('COMPLETED').label}
                    </DropdownMenuItem>
                  )}
                  {canToggle && task.status !== 'TODO' && (
                    <DropdownMenuItem onClick={() => setStatus('TODO')}>
                      <Circle className="size-3.5 mr-2" /> {taskStatusCfg('TODO').label}
                    </DropdownMenuItem>
                  )}
                  {canToggle && task.status !== 'ARCHIVED' && (
                    <DropdownMenuItem onClick={() => setStatus('ARCHIVED')}>
                      <Archive className="size-3.5 mr-2" /> Archived
                    </DropdownMenuItem>
                  )}
                  {canToggle && canEdit && <DropdownMenuSeparator />}
                  {canEdit && task.status !== 'ARCHIVED' && (
                    <DropdownMenuItem onClick={() => setEditOpen(true)}>
                      <Pencil className="size-3.5 mr-2" /> Edit
                    </DropdownMenuItem>
                  )}
                  {canEdit && (
                    <DropdownMenuItem
                      onClick={() => setDeleteOpen(true)}
                      className="text-destructive focus:text-destructive focus:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5 mr-2" /> Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>

        {/* State: status (click to move it on), priority, what it links to */}
        <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <button
            type="button"
            disabled={!canAdvance}
            onClick={(e) => {
              e.stopPropagation()
              if (canAdvance) handleStatusClick()
            }}
            title={canAdvance ? 'Move to the next status' : undefined}
            className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:hover:opacity-80 disabled:cursor-default"
          >
            <StatusBadge entity="task" status={task.status} size="sm" />
          </button>
          {(campaign || linkedPosts.length > 0) && (
            <span className="ml-auto inline-flex min-w-0 items-center gap-3 text-muted-foreground">
              {campaign && (
                <span className="inline-flex min-w-0 items-center gap-1" title={`Campaign: ${campaign.name}`}>
                  <Megaphone className="size-3.5 shrink-0" />
                  <span className="max-w-28 truncate">{campaign.name}</span>
                </span>
              )}
              {linkedPosts.length > 0 && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 tabular-nums"
                  title={linkedPosts.map((p) => p.title || 'Untitled').join(', ')}
                >
                  <PencilRuler className="size-3.5" />
                  {linkedPosts.length}
                </span>
              )}
            </span>
          )}
        </div>

        {/* Who it is for, when, and who has it */}
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-3">
          {client ? (
            <span className="flex min-w-0 items-center gap-2 text-[13px]">
              <ClientAvatar client={client} size="sm" />
              <span className="truncate text-foreground">{client.name}</span>
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
              <Building2 className="size-3.5 shrink-0" />
              General
            </span>
          )}

          <span className="flex shrink-0 items-center gap-3">
            {dueLabel && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]',
                  overdue
                    ? 'text-red-700 dark:text-red-400'
                    : task.status === 'COMPLETED'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-muted-foreground',
                )}
              >
                {overdue && <span className="size-1.5 shrink-0 rounded-full bg-red-500" />}
                {task.status === 'COMPLETED' && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />}
                {dueLabel}
              </span>
            )}
            {person && (
              <span title={personTitle} className={cn(person._removed && 'opacity-60')}>
                <MemberAvatar member={person} size="size-5" className={cn('text-[9px]', person._removed && 'grayscale')} />
              </span>
            )}
          </span>
        </div>
      </div>

      <TaskDialog task={task} open={editOpen} onOpenChange={setEditOpen} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete task?</AlertDialogTitle>
            <AlertDialogDescription>
              "{task.title}" will be permanently deleted. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => remove()}
              disabled={isDeleting}
            >
              {isDeleting ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
