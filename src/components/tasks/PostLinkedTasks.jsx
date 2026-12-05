import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { useTasksForPost } from '@/api/tasks'
import { PriorityIcon } from '@/components/tasks/PriorityIcon'
import { cn } from '@/lib/utils'
import StatusBadge from '@/components/StatusBadge'
import { MemberAvatar } from '@/components/MemberAvatar'
import { useTeamMembers } from '@/api/team'

/**
 * The tasks that link this deliverable, as a section of the record sidebar,
 * Attio style: a titled list of compact rows (priority, title, due date,
 * status, the assignee's avatar), each opening the task's page. Renders nothing when there are none.
 *
 * postId must be the real posts.id (post.actual_post_id).
 */
export default function PostLinkedTasks({ postId, className }) {
  const { data: tasks = [], isLoading } = useTasksForPost(postId)
  const { data: members = [] } = useTeamMembers()

  if (isLoading || tasks.length === 0) return null

  return (
    <section className={className}>
      <h2 className="mb-1 flex h-7 items-center gap-1.5 text-[13px] font-medium text-foreground">
        Linked tasks
        <span className="text-xs font-normal tabular-nums text-muted-foreground">{tasks.length}</span>
      </h2>

      <ul className="-mx-2">
        {tasks.map((task) => (
          <li key={task.id}>
            <Link
              to={`/tasks/${task.id}`}
              className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] transition-colors hover:bg-muted/70"
            >
              {task.priority && <PriorityIcon priority={task.priority} className="size-3" />}
              <span
                className={cn(
                  'min-w-0 flex-1 truncate text-foreground',
                  task.status === 'COMPLETED' && 'text-muted-foreground line-through',
                )}
              >
                {task.title}
              </span>
              {task.due_at && (
                <span className="shrink-0 text-xs text-muted-foreground">{format(new Date(task.due_at), 'd MMM')}</span>
              )}
              <StatusBadge entity="task" status={task.status} size="sm" />
              {(() => {
                const assignee = task.assigned_to && members.find((m) => m.member_user_id === task.assigned_to)
                return assignee ? (
                  <span title={`Assigned to ${assignee.full_name || assignee.email}`} className="inline-flex shrink-0">
                    <MemberAvatar member={assignee} size="size-5" className="text-[9px]" />
                  </span>
                ) : null
              })()}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
