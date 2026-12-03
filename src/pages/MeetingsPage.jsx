import { useState, useMemo, useEffect } from 'react'
import {
  DndContext,
  closestCenter,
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
} from 'lucide-react'
import { isPast } from 'date-fns'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { useHeader } from '@/components/misc/header-context'
import { useClients } from '@/api/clients'
import { useMeetings, useSetMeetingCompleted } from '@/api/meetings'
import CreateMeetingDialog from '@/components/CreateMeetingDialog'
import MeetingCard from '@/components/meetings/MeetingCard'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/ui/page-header'
import { PageTabs } from '@/components/ui/page-tabs'
import { Filters } from '@/components/ui/filters'
import { Toolbar, ToolbarSearch } from '@/components/ui/toolbar'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from '@/components/ui/empty'

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'UPCOMING', label: 'Upcoming' },
  { key: 'PAST', label: 'Missed' },
  { key: 'COMPLETED', label: 'Completed' },
]

// ─── Meetings Grid Group ───────────────────────────────────────────────────────

function MeetingsGroup({ title, meetings, clientMap }) {
  if (meetings.length === 0) return null
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        {title}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-4">
        {meetings.map((meeting) => (
          <MeetingCard
            key={meeting.id}
            meeting={meeting}
            clientMap={clientMap}
          />
        ))}
      </div>
    </div>
  )
}

// ─── Kanban: Draggable Card Wrapper ───────────────────────────────────────────

function DraggableCard({ id, children }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id })

  const style = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
        zIndex: 50,
      }
    : undefined

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn(
        'cursor-grab active:cursor-grabbing touch-none',
        isDragging && 'opacity-40',
      )}
    >
      {children}
    </div>
  )
}

// ─── Kanban: Column ───────────────────────────────────────────────────────────

function KanbanColumn({ id, title, count, accentClass, children }) {
  const { setNodeRef, isOver } = useDroppable({ id })

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex flex-col rounded-xl border bg-muted/20 transition-colors min-h-[300px]',
        isOver && 'ring-2 ring-primary/40 bg-primary/5 border-primary/30',
      )}
    >
      {/* Column Header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border/50">
        <span className={cn('size-2 rounded-full shrink-0', accentClass)} />
        <span className="text-sm font-semibold text-foreground">{title}</span>
        <span className="text-[11px] bg-muted text-muted-foreground rounded-full px-2 py-0.5 font-medium min-w-[20px] text-center">
          {count}
        </span>
      </div>

      {/* Cards */}
      <div className="flex-1 p-3 space-y-3">
        {children}
        {count === 0 && (
          <div className="flex items-center justify-center h-24 text-xs text-muted-foreground/50 italic">
            Drop cards here
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Kanban Meetings View ─────────────────────────────────────────────────────

function KanbanMeetingsView({ meetings, clientMap }) {
  const { mutate: setCompleted } = useSetMeetingCompleted()
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  )

  const upcomingMeetings = meetings.filter(
    (m) => !m.completed_at && !isPast(new Date(m.datetime)),
  )
  const pastMeetings = meetings.filter(
    (m) => !m.completed_at && isPast(new Date(m.datetime)),
  )
  const completedMeetings = meetings.filter((m) => Boolean(m.completed_at))

  function handleDragEnd(event) {
    const { active, over } = event
    if (!over) return
    const targetColumn = over.id // 'UPCOMING' | 'PAST' | 'COMPLETED'
    const meeting = meetings.find((m) => m.id === active.id)
    if (!meeting) return

    // Only meaningful transitions: anything → COMPLETED, or COMPLETED → non-completed
    // Optimistic: the hook moves the card in every cached list at once and
    // rolls back if the write fails.
    const onError = (err) => toast.error('Failed to update: ' + err.message)
    if (targetColumn === 'COMPLETED' && !meeting.completed_at) {
      setCompleted(
        { id: active.id, completed: true },
        { onSuccess: () => toast.success('Meeting marked as completed'), onError },
      )
    } else if (targetColumn !== 'COMPLETED' && meeting.completed_at) {
      setCompleted(
        { id: active.id, completed: false },
        { onSuccess: () => toast.success('Meeting restored'), onError },
      )
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
        <KanbanColumn
          id="UPCOMING"
          title="Upcoming"
          count={upcomingMeetings.length}
          accentClass="bg-blue-500"
        >
          {upcomingMeetings.map((meeting) => (
            <DraggableCard key={meeting.id} id={meeting.id}>
              <MeetingCard meeting={meeting} clientMap={clientMap} />
            </DraggableCard>
          ))}
        </KanbanColumn>

        <KanbanColumn
          id="PAST"
          title="Missed"
          count={pastMeetings.length}
          accentClass="bg-zinc-400"
        >
          {pastMeetings.map((meeting) => (
            <DraggableCard key={meeting.id} id={meeting.id}>
              <MeetingCard meeting={meeting} clientMap={clientMap} />
            </DraggableCard>
          ))}
        </KanbanColumn>

        <KanbanColumn
          id="COMPLETED"
          title="Completed"
          count={completedMeetings.length}
          accentClass="bg-emerald-500"
        >
          {completedMeetings.map((meeting) => (
            <DraggableCard key={meeting.id} id={meeting.id}>
              <MeetingCard meeting={meeting} clientMap={clientMap} />
            </DraggableCard>
          ))}
        </KanbanColumn>
      </div>
    </DndContext>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function MeetingsPage() {
  const { setHeader } = useHeader()

  const [statusTab, setStatusTab] = useState('ALL')
  const [selectedClient, setSelectedClient] = useState('all')
  const [search, setSearch] = useState('')
  const [view, setView] = useState(
    () => localStorage.getItem('meetingsView') || 'grid',
  )

  useEffect(() => {
    localStorage.setItem('meetingsView', view)
  }, [view])

  useEffect(() => {
    setHeader({
      title: 'Meetings',
      breadcrumbs: [
        { label: 'Operations', href: '/operations' },
        { label: 'Meetings', href: '/operations/meetings' },
      ],
    })
  }, [setHeader])

  // ── Data ──────────────────────────────────────────────────────────────────

  const { data: clientsData, isLoading: isLoadingClients } = useClients()

  const allClients = useMemo(() => {
    if (!clientsData) return []
    return clientsData.realClients || []
  }, [clientsData])

  const hasNoExternalClients = !isLoadingClients && allClients.length === 0

  const clientMap = useMemo(
    () => Object.fromEntries(allClients.map((c) => [c.id, c])),
    [allClients],
  )

  const { data: allMeetings = [], isLoading: isLoadingMeetings } = useMeetings({
    clientId: selectedClient !== 'all' ? selectedClient : null,
  })
  // ── Filtering & Grouping ──────────────────────────────────────────────────

  const filteredMeetings = useMemo(() => {
    return allMeetings.filter((meeting) => {
      const isCompleted = Boolean(meeting.completed_at)
      const isMeetingPast = isPast(new Date(meeting.datetime))

      if (statusTab === 'COMPLETED' && !isCompleted) return false
      if (statusTab === 'UPCOMING' && (isCompleted || isMeetingPast))
        return false
      if (statusTab === 'PAST' && (isCompleted || !isMeetingPast)) return false

      if (search.trim()) {
        const query = search.toLowerCase()
        const matchesTitle = meeting.title?.toLowerCase().includes(query)
        const matchesNotes = meeting.notes?.toLowerCase().includes(query)
        if (!matchesTitle && !matchesNotes) return false
      }

      return true
    })
  }, [allMeetings, statusTab, search])

  const { upcomingMeetings, pastMeetings, completedMeetings } = useMemo(() => {
    const upcoming = []
    const past = []
    const completed = []

    filteredMeetings.forEach((meeting) => {
      if (meeting.completed_at) {
        completed.push(meeting)
      } else if (isPast(new Date(meeting.datetime))) {
        past.push(meeting)
      } else {
        upcoming.push(meeting)
      }
    })

    // Sort upcoming ascending (closest first)
    upcoming.sort(
      (a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime(),
    )
    // Sort past descending (most recent first)
    past.sort(
      (a, b) => new Date(b.datetime).getTime() - new Date(a.datetime).getTime(),
    )
    // Sort completed descending (most recently completed first)
    completed.sort(
      (a, b) =>
        new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime(),
    )

    return {
      upcomingMeetings: upcoming,
      pastMeetings: past,
      completedMeetings: completed,
    }
  }, [filteredMeetings])

  const counts = useMemo(() => {
    let upcoming = 0
    let past = 0
    let completed = 0
    allMeetings.forEach((meeting) => {
      if (meeting.completed_at) completed++
      else if (isPast(new Date(meeting.datetime))) past++
      else upcoming++
    })
    return {
      ALL: allMeetings.length,
      UPCOMING: upcoming,
      PAST: past,
      COMPLETED: completed,
    }
  }, [allMeetings])

  const isFiltered = Boolean(
    search || selectedClient !== 'all' || statusTab !== 'ALL',
  )

  // Secondary filters live behind the Filter button.
  const filterDefs = [
    {
      id: 'client',
      label: 'Client',
      type: 'select',
      value: selectedClient,
      onChange: setSelectedClient,
      options: [
        { value: 'all', label: 'All clients' },
        ...allClients.map((c) => ({
          value: c.id,
          label: c.name,
          icon: <ClientAvatar client={c} size="sm" />,
        })),
      ],
    },
  ]

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-in fade-in duration-500">
      <PageHeader
        title="Meetings"
        count={filteredMeetings.length}
        subtitle="All meetings across your organization"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <CreateMeetingDialog
              >
                <Button size="sm" disabled={hasNoExternalClients}>
                  <Plus className="size-3.5" />
                  Schedule Meeting
                </Button>
              </CreateMeetingDialog>
            </span>
          </TooltipTrigger>
          {hasNoExternalClients && (
            <TooltipContent>Add a client to schedule meetings</TooltipContent>
          )}
        </Tooltip>
      </PageHeader>

      <PageTabs
        value={statusTab}
        onValueChange={setStatusTab}
        tabs={STATUS_TABS.map((tab) => ({
          value: tab.key,
          label: tab.label,
          count: counts[tab.key] ?? 0,
        }))}
      />

      <Toolbar>
        <ToolbarSearch value={search} onChange={setSearch} placeholder="Search meetings" />

        <Filters filters={filterDefs} />

        {/* View toggle, pushed to the end */}
        <div className="ml-auto flex items-center rounded-md border bg-background overflow-hidden">
          <button
            onClick={() => setView('grid')}
            className={cn(
              'h-8 w-8 flex items-center justify-center transition-colors',
              view === 'grid'
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/40',
            )}
            title="Grid view"
          >
            <LayoutGrid className="size-3.5" />
          </button>
          <button
            onClick={() => setView('kanban')}
            className={cn(
              'h-8 w-8 flex items-center justify-center transition-colors',
              view === 'kanban'
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/40',
            )}
            title="Kanban view"
          >
            <Columns3 className="size-3.5" />
          </button>
        </div>
      </Toolbar>

      {/* Meetings content */}
      {isLoadingMeetings || isLoadingClients ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-4">
          {[...Array(8)].map((_, i) => (
            <div
              key={i}
              className="rounded-xl border bg-card shadow-sm overflow-hidden"
            >
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-24 rounded-full" />
                  <Skeleton className="h-5 w-14 rounded-full" />
                </div>
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-3/4" />
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <div className="flex items-center justify-between px-3 py-2 border-t border-border/40 bg-muted/20">
                <div className="flex-1" />
                <div className="flex gap-1">
                  <Skeleton className="size-7 rounded-md" />
                  <Skeleton className="size-7 rounded-md" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : filteredMeetings.length === 0 && view === 'grid' ? (
        <Empty className="py-20 border border-dashed rounded-2xl bg-muted/5">
          <EmptyContent>
            <div className="text-4xl leading-none select-none mb-2">
              {isFiltered ? '🔍' : '🎥'}
            </div>
            <EmptyHeader>
              <EmptyTitle className="font-bold text-xl">
                {isFiltered ? 'No meetings found' : 'No meetings scheduled'}
              </EmptyTitle>
              <EmptyDescription className="font-normal">
                {isFiltered
                  ? 'No meetings match your current filters. Try adjusting your search.'
                  : 'Schedule a meeting to stay on top of client calls, check-ins, and reviews.'}
              </EmptyDescription>
            </EmptyHeader>
            {isFiltered ? (
              <Button
                variant="link"
                onClick={() => {
                  setSearch('')
                  setSelectedClient('all')
                  setStatusTab('ALL')
                }}
                className="text-primary font-medium"
              >
                Clear all filters
              </Button>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <CreateMeetingDialog
                    >
                      <Button variant="outline" size="sm" disabled={hasNoExternalClients}>
                        <Plus className="size-4 mr-2" />
                        Schedule a Meeting
                      </Button>
                    </CreateMeetingDialog>
                  </span>
                </TooltipTrigger>
                {hasNoExternalClients && (
                  <TooltipContent>Add a client to schedule meetings</TooltipContent>
                )}
              </Tooltip>
            )}
          </EmptyContent>
        </Empty>
      ) : view === 'kanban' ? (
        <KanbanMeetingsView
          meetings={filteredMeetings}
          clientMap={clientMap}
        />
      ) : (
        <div className="space-y-8 pt-1">
          {(statusTab === 'ALL' || statusTab === 'UPCOMING') &&
            upcomingMeetings.length > 0 && (
              <MeetingsGroup
                title={`Upcoming · ${upcomingMeetings.length}`}
                meetings={upcomingMeetings}
                clientMap={clientMap}
              />
            )}
          {(statusTab === 'ALL' || statusTab === 'PAST') &&
            pastMeetings.length > 0 && (
              <MeetingsGroup
                title={`Missed · ${pastMeetings.length}`}
                meetings={pastMeetings}
                clientMap={clientMap}
              />
            )}
          {(statusTab === 'ALL' || statusTab === 'COMPLETED') &&
            completedMeetings.length > 0 && (
              <MeetingsGroup
                title={`Completed · ${completedMeetings.length}`}
                meetings={completedMeetings}
                clientMap={clientMap}
              />
            )}
        </div>
      )}
    </div>
  )
}
