import { useState, useEffect, useMemo, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Building2, CalendarClock, Flag, Megaphone, PencilRuler, UserRoundCheck } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { MemberAvatar } from '@/components/MemberAvatar'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import { DeliverablePickerSection, DeliverablePickerPane } from '@/components/tasks/DeliverablePickerSection'
import { TASK_PRIORITY_OPTIONS } from '@/components/tasks/taskPresentation'
import { PriorityIcon } from '@/components/tasks/PriorityIcon'
import { useCreateTask, useUpdateTask, useTaskPostIds } from '@/api/tasks'
import { useClients } from '@/api/clients'
import { useActiveCampaignsByClient } from '@/api/campaigns'
import { useDeliverableOptions } from '@/api/posts'
import { useTeamMembers } from '@/api/team'
import { usePermissions } from '@/api/usePermissions'
import { useAuth } from '@/context/AuthContext'
import { fromDateTimeLocal, toDateTimeLocal } from '@/lib/format'
import { SYSTEM_ROLE_PALETTE } from '@/lib/team-roles'
import { cn } from '@/lib/utils'

// Radix Select cannot hold an empty value, so "nothing chosen" is this
// sentinel in the dropdown and '' in the form. It never reaches the database.
const NONE = '__none__'

const schema = z.object({
  title: z.string().trim().min(1, 'A task needs a title'),
  description: z.string(),
  clientId: z.string(),
  campaignId: z.string(),
  assignedTo: z.string(),
  priority: z.string(),
  dueAt: z.string(),
  postIds: z.array(z.string()),
})

const emptyValues = (clientId) => ({
  title: '',
  description: '',
  clientId: clientId || '',
  campaignId: '',
  assignedTo: '',
  priority: 'NORMAL',
  dueAt: '',
  postIds: [],
})

// Attio's attribute rows, the same as the task page's sidebar: an icon and
// a muted 13px label, then a borderless value that fills on hover.
const triggerClass =
  '-ml-2 h-8 w-auto max-w-full border-0 bg-transparent px-2 text-[13px] shadow-none transition-colors hover:bg-muted/70 focus-visible:ring-1 data-[state=open]:bg-muted/70'

function MetaRow({ icon: Icon, label, children }) {
  return (
    <div className="grid min-h-8 grid-cols-[124px_1fr] items-center gap-x-2">
      <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
        {Icon && <Icon className="size-3.5 shrink-0" />}
        {label}
      </span>
      <div className="min-w-0 text-[13px]">{children}</div>
    </div>
  )
}

// Local wall-clock time, so an untouched due date saves back unchanged (B11).
const valuesFromTask = (task) => ({
  title: task.title ?? '',
  description: task.description ?? '',
  clientId: task.client_id || '',
  campaignId: task.campaign_id || '',
  assignedTo: task.assigned_to || '',
  priority: task.priority ?? 'NORMAL',
  dueAt: toDateTimeLocal(task.due_at),
  postIds: [],
})

/**
 * The one dialog for adding and editing a Task.
 *
 * Props:
 *  - task          object | null  — The Task to edit; without it the dialog adds one.
 *  - clientId      string | null  — Add only: pre-selects a client on open.
 *  - lockClient    boolean        — Add only: shows a read-only client pill.
 *  - campaignId    string | null  — Add only: locks the campaign (no selector shown).
 *  - campaignName  string | null  — Add only: display name for the locked campaign pill.
 *  - children                     — Trigger element.
 *  - open / onOpenChange          — Controlled open state (optional).
 *  - onSuccess     () => void     — Called after a successful save (optional).
 */
export default function TaskDialog({
  task = null,
  clientId,
  lockClient = false,
  campaignId = null,
  campaignName = null,
  children,
  open,
  onOpenChange,
  onSuccess,
}) {
  const isEdit = !!task
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = open !== undefined && onOpenChange !== undefined
  const isOpen = isControlled ? open : internalOpen
  const setIsOpen = isControlled ? onOpenChange : setInternalOpen
  // The deliverable picker is a second pane the dialog widens to show.
  const [pickerOpen, setPickerOpen] = useState(false)
  useEffect(() => {
    if (!isOpen) setPickerOpen(false)
  }, [isOpen])

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: emptyValues(clientId),
  })
  const selectedClientId = form.watch('clientId')
  const postIds = form.watch('postIds')

  // Start from the Task (or empty) once per open. Keyed on the Task's id, not
  // the object, so a background refetch of the Task never wipes edits.
  const taskRef = useRef(task)
  useEffect(() => {
    taskRef.current = task
  })
  const taskId = task?.id
  useEffect(() => {
    if (!isOpen) return
    form.reset(taskRef.current ? valuesFromTask(taskRef.current) : emptyValues(clientId))
  }, [isOpen, clientId, taskId, form])

  // Linked Deliverables live in task_posts, not on the Task row. Seed them once
  // per open, after the reset above, so a refetch never clobbers the user's
  // choices either.
  const { data: linkedPostIds, isSuccess: linkedIdsLoaded } = useTaskPostIds(taskId, {
    enabled: isOpen,
  })
  const seededRef = useRef(false)
  useEffect(() => {
    if (!isOpen) {
      seededRef.current = false
      return
    }
    if (!seededRef.current && linkedIdsLoaded) {
      form.setValue('postIds', linkedPostIds)
      seededRef.current = true
    }
  }, [isOpen, linkedIdsLoaded, linkedPostIds, form])

  const { canAssignTasks } = usePermissions()
  const { user } = useAuth()
  const { data: teamMembers = [] } = useTeamMembers()
  const assigneeOptions = useMemo(
    () =>
      teamMembers.filter(
        // Owner/superadmin are excluded as an assignment *target* for anyone
        // else, but the current user can always assign a task to themselves —
        // enforce_task_assignment permits self-assignment regardless of role.
        (m) =>
          m.member_user_id === user?.id ||
          (m.system_role !== 'owner' && m.system_role !== 'superadmin'),
      ),
    [teamMembers, user?.id],
  )

  const { data: clientsData, isLoading: isLoadingClients } = useClients()
  const allClients = useMemo(() => {
    if (!clientsData) return []
    return [
      ...(clientsData.internalAccount ? [clientsData.internalAccount] : []),
      ...clientsData.realClients,
    ]
  }, [clientsData])
  const selectedClient = allClients.find((c) => c.id === selectedClientId)

  const { data: availableCampaigns = [], isLoading: loadingCampaigns } =
    useActiveCampaignsByClient(selectedClientId, { enabled: !campaignId })

  // Client selected → scope to that client's posts (fast). No client ("General")
  // → all deliverables across every client, each labelled with its client.
  const { data: availablePosts = [], isLoading: loadingPosts } =
    useDeliverableOptions(selectedClientId, { enabled: isOpen })
  const selectedPosts = availablePosts.filter((p) => postIds.includes(p.id))

  const createMutation = useCreateTask({
    onSuccess: () => {
      toast.success('Task added successfully')
      setIsOpen(false)
      onSuccess?.()
    },
    onError: (err) => toast.error('Failed to add task: ' + err.message),
  })
  const updateMutation = useUpdateTask({
    onSuccess: () => {
      toast.success('Task updated successfully')
      setIsOpen(false)
      onSuccess?.()
    },
    onError: (err) => toast.error('Failed to update task: ' + err.message),
  })
  const mutation = isEdit ? updateMutation : createMutation

  const onSubmit = (values) => {
    if (isEdit) {
      updateMutation.mutate({
        id: task.id,
        client_id: values.clientId || null,
        title: values.title,
        description: values.description.trim() || null,
        due_at: fromDateTimeLocal(values.dueAt),
        priority: values.priority,
        // Without the permission the assignee is left out entirely, so a save
        // cannot change it.
        ...(canAssignTasks ? { assigned_to: values.assignedTo || null } : {}),
        campaign_id: values.campaignId || null,
        post_ids: values.postIds,
      })
      return
    }
    // A locked Campaign (the prop) wins over the selector.
    const resolvedCampaignId = campaignId || values.campaignId
    createMutation.mutate({
      client_id: values.clientId || null,
      title: values.title,
      description: values.description.trim() || null,
      due_at: fromDateTimeLocal(values.dueAt),
      priority: values.priority,
      status: 'TODO',
      // Without the permission the form never sends an assignee at all.
      assigned_to: canAssignTasks ? values.assignedTo || null : null,
      ...(resolvedCampaignId ? { campaign_id: resolvedCampaignId } : {}),
      post_ids: values.postIds,
    })
  }

  const togglePost = (post) =>
    form.setValue(
      'postIds',
      postIds.includes(post.id) ? postIds.filter((id) => id !== post.id) : [...postIds, post.id],
    )

  const autoResizeDesc = (e) => {
    e.target.style.height = 'auto'
    e.target.style.height = e.target.scrollHeight + 'px'
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent
        className={cn(
          'flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 transition-[max-width] duration-200 sm:flex-row',
          pickerOpen ? 'sm:h-[85vh] sm:max-w-[min(1080px,calc(100vw-4rem))]' : 'sm:max-w-lg',
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <DialogHeader className="shrink-0 space-y-0.5 border-b px-6 py-4">
          <DialogTitle className="text-base font-semibold">{isEdit ? 'Edit task' : 'New task'}</DialogTitle>
          <DialogDescription className="text-[13px]">
            Track work, set deadlines, and stay on top of what needs to get done.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-col flex-1 min-h-0"
          >
            <div className="flex-1 overflow-y-auto min-h-0">
              {/* ── Writing area ── */}
              <div className="px-6 pt-5 pb-4">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem className="mb-1.5">
                      <FormControl>
                        <input
                          autoFocus
                          placeholder="Task title"
                          className="w-full border-none bg-transparent text-lg font-semibold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/50"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <textarea
                      placeholder="Add a description"
                      rows={2}
                      className="w-full resize-none border-none bg-transparent text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/60"
                      {...field}
                      onChange={(e) => {
                        field.onChange(e)
                        autoResizeDesc(e)
                      }}
                    />
                  )}
                />
              </div>

              {/* ── Metadata rows ── */}
              <div className="space-y-0.5 border-t px-6 py-4">
                <MetaRow icon={Building2} label="Client">
                  {!isEdit && lockClient && selectedClient ? (
                    <div className="flex items-center gap-2">
                      <ClientAvatar client={selectedClient} size="sm" />
                      <span>{selectedClient.name}</span>
                    </div>
                  ) : (
                    <Select
                      value={selectedClientId || NONE}
                      onValueChange={(val) => {
                        form.setValue('clientId', val === NONE ? '' : val)
                        form.setValue('campaignId', '')
                        form.setValue('postIds', [])
                      }}
                      disabled={isLoadingClients}
                    >
                      <SelectTrigger aria-label="Client" className={triggerClass}>
                        <SelectValue placeholder="Select client" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>
                          <span className="text-muted-foreground">General (no client)</span>
                        </SelectItem>
                        {allClients.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            <div className="flex items-center gap-2">
                              <ClientAvatar client={c} size="sm" />
                              <span className="truncate">{c.name}</span>
                              {c.is_internal && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0 ml-1">
                                  INT
                                </Badge>
                              )}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </MetaRow>

                {/* One rule for both modes: only people who may assign Tasks can
                    choose an assignee. (tasks_insert RLS requires assigned_to IS
                    NULL OR is_workspace_admin(); tasks_update RLS is looser, so
                    this is a UI rule only.) Editing without the permission shows
                    who has the Task, read-only. */}
                {!canAssignTasks && isEdit && (
                  <MetaRow icon={UserRoundCheck} label="Assignee">
                    <span>
                      {(() => {
                        const current = teamMembers.find(
                          (m) => m.member_user_id === task.assigned_to,
                        )
                        return current
                          ? current.full_name || current.email
                          : task.assigned_to
                            ? '…'
                            : 'Unassigned'
                      })()}
                    </span>
                  </MetaRow>
                )}
                {canAssignTasks && (
                  <MetaRow icon={UserRoundCheck} label="Assignee">
                    <FormField
                      control={form.control}
                      name="assignedTo"
                      render={({ field }) => (
                        <Select
                          value={field.value || NONE}
                          onValueChange={(v) => field.onChange(v === NONE ? '' : v)}
                        >
                          <SelectTrigger aria-label="Assignee" className={triggerClass}>
                            <SelectValue placeholder="Unassigned" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>
                              <span className="text-muted-foreground">Unassigned</span>
                            </SelectItem>
                            {assigneeOptions.map((m) => {
                              const rolePalette =
                                SYSTEM_ROLE_PALETTE[m.system_role] ?? SYSTEM_ROLE_PALETTE.member
                              return (
                                <SelectItem key={m.member_user_id} value={m.member_user_id}>
                                  <div className="flex items-center gap-2 w-full min-w-0 pr-1">
                                    <MemberAvatar
                                      member={m}
                                      size="size-5"
                                      className={cn('text-[9px]', m._removed && 'grayscale')}
                                    />
                                    <span className="flex-1 truncate">
                                      {m.full_name || m.email}
                                      {m.member_user_id === user?.id && (
                                        <span className="text-muted-foreground ml-1">(You)</span>
                                      )}
                                    </span>
                                    <Badge
                                      className={cn(
                                        'text-[9px] px-1.5 py-0 ml-2 shrink-0',
                                        rolePalette.badge,
                                      )}
                                    >
                                      {rolePalette.label}
                                    </Badge>
                                  </div>
                                </SelectItem>
                              )
                            })}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </MetaRow>
                )}

                <MetaRow icon={Flag} label="Priority">
                  <FormField
                    control={form.control}
                    name="priority"
                    render={({ field }) => (
                      <div className="-ml-2 flex flex-wrap items-center gap-0.5" role="radiogroup" aria-label="Priority">
                        {TASK_PRIORITY_OPTIONS.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            role="radio"
                            aria-checked={field.value === p.value}
                            onClick={() => field.onChange(p.value)}
                            className={cn(
                              'flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                              field.value === p.value
                                ? 'bg-muted font-medium text-foreground'
                                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                            )}
                          >
                            <PriorityIcon priority={p.value} className="size-3" />
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  />
                </MetaRow>

                <MetaRow icon={CalendarClock} label="Due date">
                  <FormField
                    control={form.control}
                    name="dueAt"
                    render={({ field }) => (
                      <input
                        type="datetime-local"
                        aria-label="Due date"
                        className="-ml-2 h-8 cursor-pointer rounded-md border-0 bg-transparent px-2 text-[13px] text-foreground outline-none transition-colors hover:bg-muted/70 focus-visible:ring-1 focus-visible:ring-ring"
                        {...field}
                      />
                    )}
                  />
                </MetaRow>

                <MetaRow icon={Megaphone} label="Campaign">
                  {!isEdit && campaignId ? (
                    <div className="flex items-center gap-1.5 text-foreground">
                      <Megaphone className="size-3 text-muted-foreground shrink-0" />
                      <span className="truncate">{campaignName ?? 'Campaign'}</span>
                    </div>
                  ) : (
                    <FormField
                      control={form.control}
                      name="campaignId"
                      render={({ field }) => (
                        <Select
                          value={field.value || NONE}
                          onValueChange={(v) => field.onChange(v === NONE ? '' : v)}
                          disabled={!selectedClientId || loadingCampaigns}
                        >
                          <SelectTrigger aria-label="Campaign" className={triggerClass}>
                            <SelectValue placeholder="None" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>
                              <span className="text-muted-foreground">None</span>
                            </SelectItem>
                            {availableCampaigns.map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                <div className="flex items-center gap-2">
                                  <Megaphone className="size-3.5 text-muted-foreground shrink-0" />
                                  <span className="truncate">{c.name}</span>
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  )}
                </MetaRow>

                {/* Deliverable — own row, full width */}
                <div className="space-y-2 pt-2">
                  <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <PencilRuler className="size-3.5 shrink-0" />
                    Deliverables
                  </span>
                  <DeliverablePickerSection
                    selectedPosts={selectedPosts}
                    onToggle={togglePost}
                    onClear={() => form.setValue('postIds', [])}
                    onOpenPicker={() => setPickerOpen((o) => !o)}
                    pickerOpen={pickerOpen}
                    disabled={loadingPosts}
                  />
                </div>
              </div>
            </div>

            {/* ── Footer ── */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t px-6 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsOpen(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                {mutation.isPending ? 'Saving…' : isEdit ? 'Save changes' : 'Create task'}
              </Button>
            </div>
          </form>
        </Form>
        </div>

        {pickerOpen && (
          <DeliverablePickerPane
            posts={availablePosts}
            selectedPosts={selectedPosts}
            onToggle={togglePost}
            onClear={() => form.setValue('postIds', [])}
            onClose={() => setPickerOpen(false)}
            showClient={!selectedClientId}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
