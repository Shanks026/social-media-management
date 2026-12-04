import { useState, useMemo, useEffect } from 'react'
import { initials } from '@/lib/format'
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  createColumnHelper,
} from '@tanstack/react-table'
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  PointerSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
} from '@dnd-kit/core'
import {
  Plus,
  LayoutGrid,
  Columns3,
  List,
  ChevronDown,
  Check,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Megaphone,
} from 'lucide-react'
import { format } from 'date-fns'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFrame,
} from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PageHeader } from '@/components/ui/page-header'
import { PageTabs } from '@/components/ui/page-tabs'
import { Filters } from '@/components/ui/filters'
import { Toolbar, ToolbarSearch, TOOLBAR_CONTROL } from '@/components/ui/toolbar'

import { useSearchParams, Navigate, useNavigate } from 'react-router-dom'
import { useHeader } from '@/components/misc/header-context'
import { useAuth } from '@/context/AuthContext'
import { useClients } from '@/api/clients'
import { useCampaigns } from '@/api/campaigns'
import { useTasks, useUpdateTaskStatus } from '@/api/tasks'
import { useTeamMembers, useRemovedMembers } from '@/api/team'
import { usePermissions } from '@/api/usePermissions'
import TaskDialog from '@/components/tasks/TaskDialog'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import TaskCard from '@/components/tasks/TaskCard'
import StatusBadge from '@/components/StatusBadge'
import { taskStatusCfg, taskPriorityCfg } from '@/components/tasks/taskPresentation'
import { PRIORITIES, STATUSES as TASK_STATUSES } from '@/lib/domain/taskStatus'
import { MemberAvatar } from '@/components/MemberAvatar'
import { cn } from '@/lib/utils'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from '@/components/ui/empty'

// --- Constants ---

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  ...TASK_STATUSES.map((key) => ({ key, label: taskStatusCfg(key).label })),
]

// --- Helpers ---

function ColHeader({ label }) {
  return <span className="text-xs font-medium text-muted-foreground">{label}</span>
}

function SortableColHeader({ column, label }) {
  const dir = column.getIsSorted()
  return (
    <button
      className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
      onClick={() => column.toggleSorting(dir === 'asc')}
    >
      {label}
      {dir === 'asc' ? <ArrowUp className="size-3" />
        : dir === 'desc' ? <ArrowDown className="size-3" />
        : <ArrowUpDown className="size-3 opacity-40" />}
    </button>
  )
}

// --- Kanban ---
//
// Attio-style board: soft grey lanes with no border, a status tag and a
// count in each header, flat cards. Micro-interactions, all motion-safe:
// cards fade up as they arrive (staggered on first paint, and again when
// dropped into a new lane), the dragged card lifts in an overlay (slight
// tilt, shadow) while its slot stays as a dashed ghost, the lane under the
// pointer tints and rings, and a lane's count pops when it changes.

const LANES = [
  { id: 'TODO' },
  { id: 'IN_PROGRESS' },
  { id: 'COMPLETED' },
  { id: 'ARCHIVED', collapsible: true },
]

function DraggableCard({ id, index, children }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id })

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
      className={cn(
        'relative cursor-grab touch-none rounded-lg active:cursor-grabbing',
        'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300 motion-safe:fill-mode-both',
        'transition-transform duration-150 motion-safe:hover:-translate-y-px',
      )}
    >
      {/* While dragging, the card stays as a dashed ghost of its slot. */}
      {/* Solid behind the card: its hover fill is translucent, and the lane is grey. */}
      <div className={cn('rounded-lg bg-background transition-opacity duration-150', isDragging && 'opacity-0')}>{children}</div>
      {isDragging && (
        <div className="absolute inset-0 rounded-lg border border-dashed border-border bg-muted/60" />
      )}
    </div>
  )
}

function KanbanColumn({ id, count, collapsible, children }) {
  const [isCollapsed, setIsCollapsed] = useState(collapsible ?? false)
  const { setNodeRef, isOver } = useDroppable({ id })
  const label = taskStatusCfg(id).label

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex min-h-75 flex-col rounded-xl bg-muted/50 ring-1 ring-transparent transition-[background-color,box-shadow] duration-200',
        isOver && 'bg-muted ring-foreground/15',
      )}
    >
      <div className="flex h-11 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <StatusBadge entity="task" status={id} />
          <span
            key={count}
            className="text-xs tabular-nums text-muted-foreground motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:duration-200"
          >
            {count}
          </span>
        </div>
        {collapsible && (
          <button
            type="button"
            onClick={() => setIsCollapsed((v) => !v)}
            aria-label={isCollapsed ? `Show ${label}` : `Hide ${label}`}
            aria-expanded={!isCollapsed}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
          >
            <ChevronDown className={cn('size-4 transition-transform duration-200', isCollapsed && '-rotate-90')} />
          </button>
        )}
      </div>

      {isCollapsed ? (
        <p className="px-3 pb-3 text-xs text-muted-foreground">
          {count} {count === 1 ? 'task' : 'tasks'} hidden. Drop here to archive.
        </p>
      ) : (
        <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
          {children}
          {count === 0 && (
            <div
              className={cn(
                'flex h-24 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground transition-colors duration-200',
                isOver ? 'border-foreground/25 bg-background/60 text-foreground' : 'border-border',
              )}
            >
              Drop tasks here
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function KanbanTasksView({ tasks, clientMap, campaignMap, memberMap, currentUserId }) {
  const { mutate: updateStatus } = useUpdateTaskStatus()
  const [activeId, setActiveId] = useState(null)
  const [overId, setOverId] = useState(null)
  // Moves made by a drop, applied at once so the card lands in its new lane
  // on the same frame. The cache catches up a tick later (the hook's
  // optimistic update awaits cancelQueries); each entry clears once the
  // mutation settles, by which time the cache agrees or has rolled back.
  const [moves, setMoves] = useState({})
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  )

  const statusOf = (t) => moves[t.id] ?? t.status
  const byStatus = (status) => tasks.filter((t) => statusOf(t) === status)
  const activeTask = activeId ? tasks.find((t) => t.id === activeId) : null
  // Dropping into another lane: no animation back to the old slot, the card
  // simply lands where it was dropped. Dropping in place or outside a lane
  // keeps the short settle animation.
  const movingAcross = activeTask && overId && overId !== statusOf(activeTask)
  const cardProps = { clientMap, campaignMap, memberMap, currentUserId }

  function handleDragEnd(event) {
    setActiveId(null)
    setOverId(null)
    const { active, over } = event
    if (!over) return
    const newStatus = over.id
    const task = tasks.find((t) => t.id === active.id)
    if (!task || statusOf(task) === newStatus) return

    setMoves((m) => ({ ...m, [task.id]: newStatus }))
    const clearMove = () =>
      setMoves((m) => {
        const next = { ...m }
        delete next[task.id]
        return next
      })

    // Optimistic: the hook moves the card in every cached list at once and
    // rolls back if the update fails.
    updateStatus(
      { id: active.id, status: newStatus },
      {
        onSuccess: () => toast.success(`Moved to ${taskStatusCfg(newStatus).label}`),
        onError: (err) => toast.error('Failed to update: ' + err.message),
        onSettled: clearMove,
      },
    )
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setActiveId(active.id)}
      onDragOver={({ over }) => setOverId(over?.id ?? null)}
      onDragCancel={() => {
        setActiveId(null)
        setOverId(null)
      }}
      onDragEnd={handleDragEnd}
    >
      <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-4">
        {LANES.map((lane) => {
          const laneTasks = byStatus(lane.id)
          return (
            <KanbanColumn key={lane.id} id={lane.id} count={laneTasks.length} collapsible={lane.collapsible}>
              {laneTasks.map((task, i) => (
                <DraggableCard key={task.id} id={task.id} index={i}>
                  <TaskCard task={task} {...cardProps} />
                </DraggableCard>
              ))}
            </KanbanColumn>
          )
        })}
      </div>

      {/* The lifted card follows the pointer above everything else. */}
      <DragOverlay dropAnimation={movingAcross ? null : { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
        {activeTask ? (
          <div className="cursor-grabbing rounded-lg bg-background shadow-xl ring-1 ring-black/5 motion-safe:rotate-[1.5deg] motion-safe:scale-[1.02] motion-safe:transition-transform">
            <TaskCard task={activeTask} {...cardProps} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

// --- Tasks Table View ---â"€â"€

const taskCol = createColumnHelper()

function TaskTableRowSkeleton() {
  return (
    <TableRow>
      <TableCell><div className="space-y-1.5"><Skeleton className="h-3.5 w-48" /><Skeleton className="h-3 w-32" /></div></TableCell>
      <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
      <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
      <TableCell><div className="flex items-center gap-2"><Skeleton className="size-6 rounded-full" /><Skeleton className="h-3.5 w-24" /></div></TableCell>
      <TableCell><div className="flex items-center gap-2"><Skeleton className="size-6 rounded-full" /><Skeleton className="h-3.5 w-24" /></div></TableCell>
      <TableCell><Skeleton className="h-3.5 w-16" /></TableCell>
    </TableRow>
  )
}

function TasksTableView({ tasks, isLoading, clientMap, campaignMap, memberMap, currentUserId }) {
  const navigate = useNavigate()
  const [sorting, setSorting] = useState([])

  const columns = useMemo(() => [
    // No width — absorbs whatever the sized columns leave, so the title
    // truncates to the column instead of a hard-coded max-width.
    taskCol.accessor('title', {
      header: ({ column }) => <SortableColHeader column={column} label="Title" />,
      cell: ({ row }) => {
        const task = row.original
        return (
          <div className="min-w-0">
            <p className={cn(
              'text-sm font-medium leading-tight truncate',
              task.status === 'COMPLETED' && 'line-through text-muted-foreground',
            )}>
              {task.title}
            </p>
            {task.description && (
              <p className="text-xs text-muted-foreground truncate mt-0.5">{task.description}</p>
            )}
          </div>
        )
      },
    }),
    taskCol.accessor('status', {
      meta: { width: '12%' },
      header: ({ column }) => <SortableColHeader column={column} label="Status" />,
      cell: ({ getValue }) => {
        const status = getValue()
        const cfg = taskStatusCfg(status)
        return (
          <Badge variant="outline" className={cn('gap-1.5', cfg.className)}>
            <span className={cn('size-2 rounded-full shrink-0', cfg.dot)} />
            {cfg.label}
          </Badge>
        )
      },
    }),
    taskCol.accessor('priority', {
      meta: { width: '10%' },
      header: ({ column }) => <SortableColHeader column={column} label="Priority" />,
      cell: ({ getValue }) => {
        const priority = getValue()
        const cfg = taskPriorityCfg(priority)
        if (!cfg) return null
        return (
          <Badge variant="outline" className="gap-1.5">
            <span className={cn('size-2 rounded-full shrink-0', cfg.dot)} />
            {cfg.label}
          </Badge>
        )
      },
    }),
    taskCol.accessor('assigned_to', {
      id: 'assignee',
      meta: { width: '16%' },
      header: () => <ColHeader label="Assigned To" />,
      enableSorting: false,
      cell: ({ getValue }) => {
        const assignee = getValue() ? memberMap[getValue()] : null
        if (!assignee) return null
        return (
          <div className={cn('flex items-center gap-2 min-w-0', assignee._removed && 'opacity-60')}>
            {assignee.avatar_url ? (
              <img
                src={assignee.avatar_url}
                alt=""
                className={cn('size-6 rounded-full object-cover shrink-0 ring-1 ring-border', assignee._removed && 'grayscale')}
              />
            ) : (
              <div
                className={cn(
                  'size-6 rounded-full flex items-center justify-center text-[9px] font-semibold shrink-0 ring-1 ring-border',
                  assignee._removed ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary',
                )}
              >
                {initials(assignee.full_name, { email: assignee.email, max: 1 })}
              </div>
            )}
            <span className="text-sm truncate">
              {assignee.full_name || assignee.email}
              {assignee._removed && <span className="text-muted-foreground ml-1">(Removed)</span>}
              {getValue() === currentUserId && (
                <span className="text-muted-foreground ml-1">(You)</span>
              )}
            </span>
          </div>
        )
      },
    }),
    taskCol.accessor('client_id', {
      id: 'client',
      meta: { width: '16%' },
      header: ({ column }) => <SortableColHeader column={column} label="Client" />,
      sortingFn: (a, b) => {
        const nameA = clientMap[String(a.original.client_id)]?.name ?? ''
        const nameB = clientMap[String(b.original.client_id)]?.name ?? ''
        return nameA.localeCompare(nameB)
      },
      cell: ({ getValue }) => {
        const client = clientMap[String(getValue())]
        if (!client)
          return <span className="text-sm text-muted-foreground">General (no client)</span>
        return (
          <div className="flex items-center gap-2 min-w-0">
            <ClientAvatar client={client} size="sm" />
            <span className="text-sm truncate">{client.name}</span>
          </div>
        )
      },
    }),
    taskCol.accessor('campaign_id', {
      id: 'campaign',
      meta: { width: '16%' },
      header: () => <ColHeader label="Campaign" />,
      enableSorting: false,
      cell: ({ getValue }) => {
        const campaign = getValue() ? campaignMap[String(getValue())] : null
        if (!campaign) return null
        return (
          <div className="flex items-center gap-1.5 min-w-0">
            <Megaphone className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-sm truncate">{campaign.name}</span>
          </div>
        )
      },
    }),
    taskCol.accessor('due_at', {
      meta: { width: '10%' },
      header: ({ column }) => <SortableColHeader column={column} label="Due" />,
      cell: ({ row }) => {
        const task = row.original
        const displayDate = task.status === 'COMPLETED' && task.completed_at ? task.completed_at : task.due_at
        if (!displayDate) return null
        const overdue =
          task.due_at &&
          new Date(task.due_at).getTime() < new Date().getTime() &&
          (task.status === 'TODO' || task.status === 'IN_PROGRESS')
        return (
          <span className={cn('text-sm whitespace-nowrap', overdue ? 'text-destructive font-medium' : 'text-muted-foreground')}>
            {task.status === 'COMPLETED'
              ? `Done ${format(new Date(displayDate), 'd MMM')}`
              : overdue
                ? `Overdue ${format(new Date(displayDate), 'd MMM')}`
                : format(new Date(displayDate), 'd MMM yyyy')}
          </span>
        )
      },
    }),
  ], [clientMap, campaignMap, memberMap, currentUserId])

  const table = useReactTable({
    data: tasks,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <>
      <TableFrame>
        <Table className="table-fixed">
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead
                    key={h.id}
                    style={{ width: h.column.columnDef.meta?.width }}
                  >
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 6 }).map((_, i) => <TaskTableRowSkeleton key={i} />)
              : table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer"
                    onClick={() => navigate(`/tasks/${row.original.id}`)}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
            }
          </TableBody>
        </Table>
      </TableFrame>
    </>
  )
}

// --- Main Page ---

export default function TasksAndReminders() {
  const { setHeader } = useHeader()
  const { user } = useAuth()
  const currentUserId = user?.id ?? null
  const { canAssignTasks, isOwner } = usePermissions()

  const [searchParams, setSearchParams] = useSearchParams()
  const statusTab        = searchParams.get('tab')       ?? 'ALL'
  const selectedClient   = searchParams.get('client')    ?? 'all'
  const selectedPriority = searchParams.get('priority')  ?? 'all'
  const assignedToMe     = searchParams.get('mine')      === '1'
  const createdByMe      = searchParams.get('creator')   === '1'
  const search           = searchParams.get('q')         ?? ''
  const selectedAssignees = useMemo(() => {
    const raw = searchParams.get('assignees') ?? ''
    return raw ? raw.split(',').filter(Boolean) : []
  }, [searchParams])

  const [view, setView] = useState(
    () => localStorage.getItem('tasksView') || 'grid',
  )

  function setParam(key, value, defaultVal) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value === defaultVal || value === null || value === '') next.delete(key)
      else next.set(key, String(value))
      return next
    }, { replace: true })
  }

  function setParams(updates) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      Object.entries(updates).forEach(([key, value]) => {
        if (value === null || value === undefined || value === '') next.delete(key)
        else next.set(key, String(value))
      })
      return next
    }, { replace: true })
  }

  useEffect(() => {
    localStorage.setItem('tasksView', view)
  }, [view])

  useEffect(() => {
    setHeader({
      title: 'Tasks & Todos',
      breadcrumbs: [{ label: 'Tasks & Todos' }],
    })
  }, [setHeader])

  // -- Data --

  const { data: clientsData, isLoading: isLoadingClients } = useClients()

  const allClients = useMemo(() => {
    if (!clientsData) return []
    return [
      ...(clientsData.internalAccount ? [clientsData.internalAccount] : []),
      ...clientsData.realClients,
    ]
  }, [clientsData])

  // Keyed by real client id only. A null client_id ("General / no client") must
  // NOT resolve to the internal account — TaskCard renders "General (no client)"
  // when the lookup misses.
  const clientMap = useMemo(
    () => Object.fromEntries(allClients.map((c) => [String(c.id), c])),
    [allClients],
  )

  const { data: allCampaigns = [] } = useCampaigns()
  const campaignMap = useMemo(
    () => Object.fromEntries(allCampaigns.map((c) => [String(c.id), c])),
    [allCampaigns],
  )

  // New tasks default to "General (no client)" rather than the internal
  // account — TaskDialog treats a null/empty clientId as General.
  const defaultClientId = null

  const { data: teamMembers = [] } = useTeamMembers()
  const { data: removedMembers = [] } = useRemovedMembers()
  // Removed members are merged in (flagged _removed) purely so an existing
  // assignment/creation still resolves to a name instead of vanishing once
  // someone leaves the workspace — never offered as assignable options.
  const memberMap = useMemo(() => {
    const map = Object.fromEntries(teamMembers.map((m) => [m.member_user_id, m]))
    removedMembers.forEach((m) => {
      if (!map[m.member_user_id]) map[m.member_user_id] = { ...m, _removed: true }
    })
    if (user && !map[user.id]) {
      map[user.id] = {
        member_user_id: user.id,
        full_name: user.user_metadata?.full_name || user.user_metadata?.name || null,
        email: user.email,
        avatar_url: user.user_metadata?.avatar_url || null,
      }
    }
    return map
  }, [teamMembers, removedMembers, user])

  const memberList = useMemo(() =>
    Object.values(memberMap).map((m) => ({
      id: m.member_user_id,
      name: m.full_name || m.email || 'Unknown',
      avatar_url: m.avatar_url || null,
    })),
  [memberMap])

  const { data: fetchedTasks = [], isLoading: isLoadingTasks } = useTasks()

  // Legacy deep link (?task=<id>) — tasks have their own page now, so this
  // redirects rather than opening a sheet over the list. Kept because chat
  // messages and notification rows sent before Phase 2 still carry the old
  // shape. The redirect is unconditional: /tasks/:taskId itself distinguishes
  // deleted from "exists but outside your RLS scope", which this list can't.
  const deepLinkedTaskId = searchParams.get('task')

  const allTasks = useMemo(() => {
    if (selectedClient === 'all') return fetchedTasks
    // General = no client at all; Internal = the internal-account client (real id).
    // These are distinct buckets — a null client_id is not "internal work".
    if (selectedClient === 'general') {
      return fetchedTasks.filter((t) => !t.client_id)
    }
    if (selectedClient === 'internal') {
      return fetchedTasks.filter(
        (t) => t.client_id && clientMap[t.client_id]?.is_internal === true,
      )
    }
    return fetchedTasks.filter((t) => t.client_id === selectedClient)
  }, [fetchedTasks, selectedClient, clientMap])

  // -- Filtering & Grouping --

  const filteredTasks = useMemo(() => {
    return allTasks.filter((task) => {
      if (statusTab !== 'ALL' && task.status !== statusTab) return false
      if (selectedPriority !== 'all' && task.priority !== selectedPriority) return false
      if (selectedAssignees.length > 0 && !selectedAssignees.includes(task.assigned_to)) return false
      if (assignedToMe && task.assigned_to !== currentUserId) return false
      if (createdByMe && task.created_by !== currentUserId) return false
      if (search.trim()) {
        const query = search.toLowerCase()
        if (!task.title?.toLowerCase().includes(query) && !task.description?.toLowerCase().includes(query)) return false
      }
      return true
    })
  }, [allTasks, statusTab, selectedPriority, selectedAssignees, assignedToMe, createdByMe, currentUserId, search])

  const displayTasks = filteredTasks

  const counts = useMemo(
    () =>
      STATUS_TABS.reduce((acc, tab) => {
        acc[tab.key] =
          tab.key === 'ALL'
            ? allTasks.length
            : allTasks.filter((t) => t.status === tab.key).length
        return acc
      }, {}),
    [allTasks],
  )

  // -- Render --

  // Secondary filters live behind the Filter button; status stays on the tabs.
  const clientLabel =
    selectedClient === 'general'
      ? 'General (no client)'
      : selectedClient === 'internal'
        ? 'Internal'
        : (clientMap[selectedClient]?.name ?? 'Client')

  const filterDefs = [
    {
      id: 'client',
      label: 'Client',
      type: 'custom',
      active: selectedClient !== 'all',
      chip: `Client: ${clientLabel}`,
      onClear: () => setParams({ client: '', mine: '' }),
      render: () => (
        <Select
          value={selectedClient}
          onValueChange={(val) => setParams({ client: val === 'all' ? '' : val, mine: '' })}
        >
          <SelectTrigger size="sm" aria-label="Client" className={cn(TOOLBAR_CONTROL, 'w-full font-normal')}>
            <SelectValue placeholder="Client" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All clients</SelectItem>
            <SelectItem value="general">General (no client)</SelectItem>
            <SelectItem value="internal">Internal</SelectItem>
            {clientsData?.realClients?.length > 0 && (
              <>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel className="text-[11px]">Clients</SelectLabel>
                  {clientsData.realClients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <div className="flex items-center gap-2">
                        <ClientAvatar client={c} size="sm" />
                        <span className="truncate">{c.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </>
            )}
          </SelectContent>
        </Select>
      ),
    },
    {
      id: 'priority',
      label: 'Priority',
      type: 'select',
      value: selectedPriority,
      onChange: (val) => setParam('priority', val, 'all'),
      options: [
        { value: 'all', label: 'All priorities' },
        ...PRIORITIES.map((key) => {
          const cfg = taskPriorityCfg(key)
          return {
            value: key,
            label: cfg.label,
            icon: <span className={cn('size-2 rounded-full shrink-0', cfg.dot)} />,
          }
        }),
      ],
    },
    canAssignTasks && {
      id: 'assignees',
      label: 'Assignee',
      type: 'custom',
      active: selectedAssignees.length > 0,
      chip:
        selectedAssignees.length === 1
          ? `Assignee: ${memberList.find((m) => m.id === selectedAssignees[0])?.name ?? '1 selected'}`
          : `Assignees: ${selectedAssignees.length}`,
      onClear: () => setParam('assignees', '', ''),
      render: () =>
        memberList.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">No team members</p>
        ) : (
          <div className="max-h-56 space-y-px overflow-y-auto">
            {memberList.map((m) => {
              const isSelected = selectedAssignees.includes(m.id)
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    setParam(
                      'assignees',
                      (isSelected
                        ? selectedAssignees.filter((x) => x !== m.id)
                        : [...selectedAssignees, m.id]
                      ).join(','),
                      '',
                    )
                  }
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors',
                    isSelected ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <MemberAvatar member={m} size="size-6" className="ring-1 ring-border" />
                  <span className="flex-1 truncate">{m.name}</span>
                  {isSelected && <Check className="size-3.5 shrink-0 text-primary" />}
                </button>
              )
            })}
          </div>
        ),
    },
    !isOwner && {
      id: 'mine',
      label: 'Assigned to me',
      type: 'toggle',
      value: assignedToMe,
      onChange: (on) => setParam('mine', on ? '1' : null, null),
    },
    {
      id: 'creator',
      label: 'Created by me',
      type: 'toggle',
      value: createdByMe,
      onChange: (on) => setParam('creator', on ? '1' : null, null),
    },
  ].filter(Boolean)


  // After every hook, so the redirect never changes the hook order.
  if (deepLinkedTaskId) return <Navigate to={`/tasks/${deepLinkedTaskId}`} replace />

  return (
    <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-in fade-in duration-500">
      <PageHeader
        title="Tasks & Todos"
        count={filteredTasks.length}
        subtitle="All tasks and to-dos across your organization"
      >
        <TaskDialog clientId={defaultClientId}>
          <Button size="sm">
            <Plus className="size-3.5" />
            New Task
          </Button>
        </TaskDialog>
      </PageHeader>

      <PageTabs
        value={statusTab}
        onValueChange={(v) => setParam('tab', v, 'ALL')}
        tabs={STATUS_TABS.map((tab) => ({
          value: tab.key,
          label: tab.label,
          count: counts[tab.key] ?? 0,
        }))}
      />

      <Toolbar>
        <ToolbarSearch
          value={search}
          onChange={(v) => setParam('q', v, '')}
          placeholder="Search tasks"
        />

        <Filters filters={filterDefs} />

        {/* View toggle, pushed to the end */}
        <div className="ml-auto flex items-center rounded-md border bg-background overflow-hidden shrink-0">
          <button
            onClick={() => setView('grid')}
            className={cn(
              'h-8 w-8 flex items-center justify-center transition-colors',
              view === 'grid' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/40',
            )}
            title="Grid view"
          >
            <LayoutGrid className="size-3.5" />
          </button>
          <button
            onClick={() => setView('kanban')}
            className={cn(
              'h-8 w-8 flex items-center justify-center transition-colors',
              view === 'kanban' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/40',
            )}
            title="Kanban view"
          >
            <Columns3 className="size-3.5" />
          </button>
          <button
            onClick={() => setView('table')}
            className={cn(
              'h-8 w-8 flex items-center justify-center transition-colors',
              view === 'table' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/40',
            )}
            title="Table view"
          >
            <List className="size-3.5" />
          </button>
        </div>
      </Toolbar>

        {/* Tasks content */}
        {isLoadingTasks || isLoadingClients ? (
          view === 'table' ? (
            <TasksTableView tasks={[]} isLoading clientMap={{}} memberMap={{}} currentUserId={currentUserId} />
          ) : (
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr))]">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="rounded-xl border bg-card shadow-sm overflow-hidden">
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <Skeleton className="h-4 w-24 rounded-full" />
                      <Skeleton className="h-5 w-14 rounded-full" />
                    </div>
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-2/3" />
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 border-t border-border/40 bg-muted/20">
                    <Skeleton className="h-6 w-20" />
                    <Skeleton className="h-4 w-14" />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filteredTasks.length === 0 ? (
          <Empty className="py-20 border border-dashed rounded-2xl bg-muted/5">
            <EmptyContent>
              <div className="text-4xl leading-none select-none mb-2">
                {search.trim() || statusTab !== 'ALL' || selectedClient !== 'all' || selectedPriority !== 'all' || selectedAssignees.length > 0 || assignedToMe || createdByMe ? '🔍' : '✅'}
              </div>
              <EmptyHeader>
                <EmptyTitle className="font-bold text-xl">
                  {search.trim() || statusTab !== 'ALL' || selectedClient !== 'all' || selectedPriority !== 'all' || selectedAssignees.length > 0 || assignedToMe || createdByMe
                    ? 'No tasks found'
                    : 'No tasks yet'}
                </EmptyTitle>
                <EmptyDescription className="font-normal">
                  {search.trim() || statusTab !== 'ALL' || selectedClient !== 'all' || selectedPriority !== 'all' || selectedAssignees.length > 0 || assignedToMe || createdByMe
                    ? 'No tasks match your current filters. Try adjusting your search.'
                    : 'Capture action items, reminders, and team to-dos here.'}
                </EmptyDescription>
              </EmptyHeader>
              {search.trim() || statusTab !== 'ALL' || selectedClient !== 'all' || selectedPriority !== 'all' || selectedAssignees.length > 0 || assignedToMe || createdByMe ? (
                <Button
                  variant="link"
                  onClick={() => setSearchParams({}, { replace: true })}
                  className="text-primary font-medium"
                >
                  Clear all filters
                </Button>
              ) : (
                <TaskDialog
                  clientId={defaultClientId}
                >
                  <Button variant="outline" size="sm">
                    <Plus className="size-4 mr-2" />
                    New Task
                  </Button>
                </TaskDialog>
              )}
            </EmptyContent>
          </Empty>
        ) : view === 'kanban' ? (
          <KanbanTasksView
            tasks={filteredTasks}
            clientMap={clientMap}
            campaignMap={campaignMap}
            memberMap={memberMap}
            currentUserId={currentUserId}
          />
        ) : view === 'table' ? (
          <TasksTableView
            tasks={displayTasks}
            isLoading={false}
            clientMap={clientMap}
            campaignMap={campaignMap}
            memberMap={memberMap}
            currentUserId={currentUserId}
          />
        ) : (
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr))]">
            {displayTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                clientMap={clientMap}
                campaignMap={campaignMap}
                memberMap={memberMap}
                currentUserId={currentUserId}
              />
            ))}
          </div>
        )}
    </div>
  )
}
