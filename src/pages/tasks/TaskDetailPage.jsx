import { useState, useEffect, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Pencil, Archive, RotateCcw, Trash2, PencilRuler, Link2, MoreHorizontal, MessageSquare, History } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

import {
  useTaskById,
  useTaskExists,
  useTaskActivity,
  useTaskWatchers,
  useUpdateTaskStatus,
  useReassignTask,
  useDeleteTask,
  useTaskDeliverables,
} from '@/api/tasks'
import { usePermissions } from '@/api/usePermissions'
import { useHeader } from '@/components/misc/header-context'
import { useTaskLookups } from '@/components/tasks/useTaskLookups'
import { DeliverablePreviewRow } from '@/components/tasks/TaskCard'
import TaskDialog from '@/components/tasks/TaskDialog'
import { CommentThread } from '@/components/comments/CommentThread'
import { useCommentCount } from '@/api/comments'
import TaskMetaRail from './TaskMetaRail'
import TaskActivityFeed from './TaskActivityFeed'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from '@/components/ui/empty'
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

/**
 * `/tasks/:taskId` — the task as a linkable page; every task surface
 * navigates straight here (no in-place peek any more) — notifications, chat
 * references, a deliverable's linked-task rows, and every task list/board.
 *
 * The three ways a task can fail to render are kept distinct on purpose:
 * still loading, genuinely deleted, or existing but outside this member's
 * `tasks_select` scope. The last one is the reason `useTaskExists` is here —
 * a blank "not found" for a task that does exist would be misleading, and
 * ChatEntityCard already draws the same distinction for chat references.
 */
export default function TaskDetailPage() {
  const { taskId } = useParams()
  const navigate = useNavigate()
  const { setHeader } = useHeader()
  const { isAdmin } = usePermissions()
  const { clientMap, campaignMap, memberMap, currentUserId } = useTaskLookups()

  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const { data: task, isLoading, error } = useTaskById(taskId)
  const { data: activity = [], isLoading: isLoadingActivity } = useTaskActivity(taskId)
  const watcherIds = useTaskWatchers(task)
  const { data: commentCount = 0 } = useCommentCount({ entityType: 'task', entityId: taskId })

  // Only asked once we know the row isn't visible — it answers "does this id
  // exist at all", nothing about its contents.
  const { data: existsElsewhere, isLoading: isCheckingExists } = useTaskExists(taskId, {
    enabled: !isLoading && !task,
  })

  const { data: linkedPosts = [], isLoading: isLoadingPosts } = useTaskDeliverables(
    task ? taskId : null,
  )

  // The task hooks refresh the list, the detail row and the activity feed.
  const { mutate: updateStatus, isPending: isSettingStatus } = useUpdateTaskStatus({
    onError: (err) => toast.error('Failed to update: ' + err.message),
  })
  const setStatus = (status) => updateStatus({ id: taskId, status })

  const { mutate: reassignMutate, isPending: isReassigning } = useReassignTask({
    onError: (err) => toast.error('Failed to reassign: ' + err.message),
  })
  const reassign = (assignedTo) => reassignMutate({ taskId, assignedTo })

  const { mutate: deleteTaskById, isPending: isDeleting } = useDeleteTask({
    onSuccess: () => {
      toast.success('Task deleted')
      navigate('/tasks')
    },
    onError: (err) => toast.error('Failed to delete: ' + err.message),
  })
  const remove = () => deleteTaskById(taskId)

  const client = task?.client_id ? clientMap[String(task.client_id)] : null
  const campaign = task?.campaign_id ? campaignMap[String(task.campaign_id)] : null

  // Who assigned the current holder: the latest 'assigned' row's actor,
  // falling back to the creator for a task that has never been reassigned.
  const assignerId = useMemo(() => {
    if (!task) return null
    return activity.find((row) => row.type === 'assigned')?.actor_user_id ?? task.created_by
  }, [activity, task])

  // Mirrors tasks_select: admins, the creator, the current assignee, and
  // anyone with an 'assigned' or 'participant_added' row. Passed to the
  // comment thread so the mention menu can separate people who can already
  // see this task from people who would be granted access by being mentioned.
  const mentionAccessIds = useMemo(() => {
    if (!task) return null
    const ids = new Set()
    Object.values(memberMap).forEach((m) => {
      if (['owner', 'admin', 'superadmin'].includes(m.system_role)) ids.add(m.member_user_id)
    })
    if (task.created_by) ids.add(task.created_by)
    if (task.assigned_to) ids.add(task.assigned_to)
    activity.forEach((row) => {
      if (['assigned', 'participant_added'].includes(row.type) && row.to_user_id) {
        ids.add(row.to_user_id)
      }
    })
    return ids
  }, [task, memberMap, activity])

  useEffect(() => {
    if (!task) return
    setHeader({
      breadcrumbs: [{ label: 'Tasks & Todos', href: '/tasks' }, { label: task.title }],
    })
  }, [task, setHeader])

  if (isLoading || (!task && isCheckingExists)) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <Skeleton className="h-8 w-2/3 max-w-md" />
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
          <div className="min-w-0 space-y-3 lg:w-2/3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-40 w-full" />
          </div>
          <div className="w-full space-y-3 lg:w-1/3">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return <p className="p-8 text-center text-destructive">{error.message || 'Failed to load this task.'}</p>
  }

  if (!task) {
    return (
      <div className="p-6">
        <Empty>
          <EmptyMedia>
            <span className="text-5xl">{existsElsewhere ? '🔒' : '🗑️'}</span>
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle className="font-bold text-xl">
              {existsElsewhere ? "You don't have access to this task" : 'Task not found'}
            </EmptyTitle>
            <EmptyDescription>
              {existsElsewhere
                ? 'Tasks are visible to their creator, their assignees and workspace admins. Ask whoever owns it to assign or reassign it to you.'
                : 'This task may have been deleted. It is no longer in your workspace.'}
            </EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" onClick={() => navigate('/tasks')}>
            Back to tasks
          </Button>
        </Empty>
      </div>
    )
  }

  const isCreator = task.created_by === currentUserId
  const isAssignee = task.assigned_to === currentUserId
  // isAdmin already means owner OR admin OR superadmin (matches the DB's
  // is_workspace_admin(), which update_task_status/reassign_task actually
  // check) — this was isOwner alone, so an admin who reassigned a task away
  // from themselves lost canToggle/canEdit in the UI even though the RPCs
  // would still have allowed them. Same fix in TaskCard.jsx below.
  const canEdit = isAdmin || isCreator
  const canToggle = canEdit || isAssignee
  // Handing work on isn't the same permission as rewriting the task. The
  // `reassign_task` RPC is the real gate; this only decides whether to
  // render the picker.
  //
  // Includes past assignees too, matching reassign_task's own access check
  // (creator, current assignee, ANY past assignee, or admin) — this had
  // drifted to current-assignee-only, which meant handing a task off cost you
  // every control over it, with no way to take back a mistaken handoff.
  const wasPastAssignee = activity.some(
    (row) => row.type === 'assigned' && row.to_user_id === currentUserId,
  )
  const canReassign = canEdit || isAssignee || wasPastAssignee

  const isBusy = isSettingStatus || isReassigning || isDeleting
  const copyLink = () =>
    navigator.clipboard
      .writeText(window.location.href)
      .then(() => toast.success('Link copied'))
      .catch(() => toast.error('Could not copy the link'))
  const tabCount = (n) =>
    n > 0 ? <span className="text-xs tabular-nums text-muted-foreground">{n}</span> : null

  // Attio's record page: the record on the left (icon, name, tabs), its
  // attributes in a full-height sidebar on the right, split by one border.
  return (
    <div className="flex flex-col lg:min-h-[calc(100svh-3rem)] lg:flex-row">
      <div className="min-w-0 flex-1 px-4 pt-6 pb-20 md:px-6">
        {/* Record header: title with an inline edit pencil, what it is under
            it, and small icon actions at the right (copy link, more). */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <h1
                className={cn(
                  'truncate text-xl font-semibold leading-8 tracking-tight text-foreground',
                  task.status === 'COMPLETED' && 'text-muted-foreground line-through',
                )}
              >
                {task.title}
              </h1>
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                  onClick={() => setEditOpen(true)}
                  disabled={isBusy}
                  aria-label="Edit task"
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
            </div>
            <p className="text-[13px] text-muted-foreground">
              {client ? `Task for ${client.name}` : 'General task'}
              {campaign && ` · ${campaign.name}`}
            </p>
            {task.description && (
              <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                {task.description}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="outline" size="icon" className="size-8" onClick={copyLink} aria-label="Copy link">
              <Link2 className="size-4" />
            </Button>
            {canEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="size-8" disabled={isBusy} aria-label="More actions">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {task.status !== 'ARCHIVED' ? (
                    <DropdownMenuItem onClick={() => setStatus('ARCHIVED')}>
                      <Archive className="size-3.5" /> Archive
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setStatus('TODO')}>
                      <RotateCcw className="size-3.5" /> Restore
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                    <Trash2 className="size-3.5" /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        <Tabs defaultValue="deliverables" className="mt-8">
          <TabsList variant="underline">
            <TabsTrigger value="deliverables">
              <PencilRuler className="size-3.5" /> Deliverables{tabCount(linkedPosts.length)}
            </TabsTrigger>
            <TabsTrigger value="comments">
              <MessageSquare className="size-3.5" /> Comments{tabCount(commentCount)}
            </TabsTrigger>
            <TabsTrigger value="activity">
              <History className="size-3.5" /> Activity
            </TabsTrigger>
          </TabsList>

          <TabsContent value="deliverables" className="pt-5">
            {isLoadingPosts ? (
              <div className="flex flex-col gap-2">
                {[0, 1].map((i) => (
                  <Skeleton key={i} className="h-18 rounded-lg" />
                ))}
              </div>
            ) : linkedPosts.length === 0 ? (
              <Empty className="py-12">
                <EmptyMedia>
                  <span className="text-4xl">📦</span>
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle className="text-base font-medium">No deliverables linked</EmptyTitle>
                  <EmptyDescription>
                    {canEdit
                      ? 'Link deliverables from Edit to keep this task and the work it covers together.'
                      : 'Nothing has been linked to this task yet.'}
                  </EmptyDescription>
                </EmptyHeader>
                {canEdit && (
                  <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                    <PencilRuler className="size-3.5" /> Link deliverables
                  </Button>
                )}
              </Empty>
            ) : (
              <div className="flex flex-col gap-2">
                {linkedPosts.map((post) => (
                  <DeliverablePreviewRow
                    key={post.id}
                    post={post}
                    // A General (clientless) task can link work across any
                    // client, so those rows need labelling.
                    client={!task.client_id ? clientMap?.[String(post.client_id)] : undefined}
                  />
                ))}
              </div>
            )}
          </TabsContent>

          {/* composerPosition="top": composer first, newest comment right
              under it, scrolling with the page like every other tab. */}
          <TabsContent value="comments" className="pt-5">
            <CommentThread
              entityType="task"
              entityId={task.id}
              composerPosition="top"
              mentionAccessIds={mentionAccessIds}
            />
          </TabsContent>

          <TabsContent value="activity" className="pt-5">
            <TaskActivityFeed
              activity={activity}
              isLoading={isLoadingActivity}
              memberMap={memberMap}
              currentUserId={currentUserId}
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* The aside stretches so its border runs the page's full height; the
          rail inside stays in view while the main column scrolls. */}
      <aside className="w-full shrink-0 border-t lg:w-[360px] lg:border-t-0 lg:border-l">
        <div className="px-4 py-6 md:px-6 lg:sticky lg:top-12">
        <TaskMetaRail
          task={{ ...task, assigner_id: assignerId }}
          client={client}
          campaign={campaign}
          memberMap={memberMap}
          currentUserId={currentUserId}
          watcherIds={watcherIds}
          canToggle={canToggle}
          canReassign={canReassign}
          onStatusChange={setStatus}
          onReassign={reassign}
          isBusy={isBusy}
        />
        </div>
      </aside>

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
    </div>
  )
}
