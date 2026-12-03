import { PlatformIcon } from '@/components/PlatformIcon'
import { ENABLED_PLATFORMS } from '@/lib/domain/platforms'
import { useState, useMemo, useEffect } from 'react'
import {
  format,
  startOfWeek,
  endOfWeek,
  isSameMonth,
  subMonths,
  subWeeks,
  addMonths,
  addWeeks,
} from 'date-fns'
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  FileDown,
  Lock,
  FileText,
  CalendarDays,
  StickyNote,
  ChevronDown,
} from 'lucide-react'
import { toast } from 'sonner'

// UI & Context
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/ui/page-header'
import { StatusSelect } from '@/components/StatusSelect'
import { Filters } from '@/components/ui/filters'
import { Toolbar, ToolbarSearch, TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { useGlobalCalendar } from '@/api/posts'
import { useHeader } from '@/components/misc/header-context'
import { cn } from '@/lib/utils'
import { useMeetings } from '@/api/meetings'
import { useClients } from '@/api/clients'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'
import CreateMeetingDialog from '@/components/CreateMeetingDialog'
import TaskDialog from '@/components/tasks/TaskDialog'
import { useSubscription } from '@/api/useSubscription'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import DraftPostForm from '@/pages/posts/DraftPostForm'
import { downloadCalendarReportPDF } from '@/utils/downloadCalendarReportPDF'
import {
  buildCalendarReport,
  getPeriodLabel,
  getPeriodFilename,
} from './useCalendarReport'

import { statusTone, CHART_STATUSES } from '@/lib/statusTone'
import { statusLabel, matchesPublishStatus } from '@/lib/domain/deliverableStatus'

// Calendar Views
import MonthView from './MonthView'
import WeekView from './WeekView'

const STATUS_LEGEND = CHART_STATUSES.map((id) => ({
  id,
  label: statusLabel(id),
  color: statusTone('deliverable', id).swatch,
}))

export default function ContentCalendar({
  clientId = null,
  hideHeader = false,
}) {
  const { setHeader } = useHeader()
  const [currentDate, setCurrentDate] = useState(new Date())
  const [view, setView] = useState('month')

  // Filter States
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [clientFilter, setClientFilter] = useState(clientId || 'all')
  const [platformFilter, setPlatformFilter] = useState('all')

  const { data: posts = [], isLoading } = useGlobalCalendar({
    currentMonth: currentDate,
    clientId,
    view,
  })

  const { data: subscription } = useSubscription()
  const [isGenerating, setIsGenerating] = useState(false)
  const [postOpen, setPostOpen] = useState(false)
  const [meetingOpen, setMeetingOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)

  const { data: clientsData } = useClients()
  const isInternalClient =
    clientId && String(clientsData?.internalAccount?.id) === String(clientId)
  const hasNoExternalClients = (subscription?.client_count ?? 1) === 0

  const { data: meetings = [], isLoading: isLoadingMeetings } = useMeetings(
    { clientId },
    { enabled: !isInternalClient },
  )

  const calendarTitle = useMemo(() => {
    if (view === 'month') return format(currentDate, 'MMMM yyyy')
    const start = startOfWeek(currentDate)
    const end = endOfWeek(currentDate)
    return isSameMonth(start, end)
      ? `${format(start, 'MMM d')} – ${format(end, 'd')}, ${format(end, 'yyyy')}`
      : `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`
  }, [currentDate, view])

  useEffect(() => {
    if (!hideHeader) {
      setHeader({
        title: calendarTitle,
        breadcrumbs: [
          { label: 'Calendar', href: '/calendar' },
          { label: view === 'month' ? 'Month View' : 'Week View' },
        ],
      })
    }
  }, [calendarTitle, view, setHeader, hideHeader])

  const uniqueClients = useMemo(() => {
    const clients = posts.map((p) => p.client_name)
    return [...new Set(clients)].sort()
  }, [posts])

  const clientsByName = useMemo(() => {
    if (!clientsData) return {}
    const all = [
      ...(clientsData.internalAccount ? [clientsData.internalAccount] : []),
      ...clientsData.realClients,
    ]
    return Object.fromEntries(all.map((c) => [c.name, c]))
  }, [clientsData])

  const filteredPosts = useMemo(() => {
    const regularPosts = posts.filter((post) => {
      const matchesSearch = post.title
        ?.toLowerCase()
        .includes(searchQuery.toLowerCase())
      // Same derived state the cells use, so "Partially Published" matches (B9)
      const matchesStatus = matchesPublishStatus(post, statusFilter)

      // 🔥 FIX: Check for ID match if clientId prop is present
      const matchesClient = clientId
        ? String(post.client_id) === String(clientId)
        : clientFilter === 'all' || post.client_name === clientFilter

      const matchesPlatform =
        platformFilter === 'all' || post.platforms?.includes(platformFilter)

      return matchesSearch && matchesStatus && matchesClient && matchesPlatform
    })

    const filteredMeetings = meetings
      .filter((meeting) => {
        const matchesSearch = meeting.title
          ?.toLowerCase()
          .includes(searchQuery.toLowerCase())

        const matchesClient = clientId
          ? String(meeting.client_id) === String(clientId)
          : clientFilter === 'all' || meeting.client_name === clientFilter

        // Meetings don't have these filters directly, but behave as 'SCHEDULED' and 'all' platforms
        const matchesStatus =
          statusFilter === 'all' || statusFilter === 'SCHEDULED'
        const matchesPlatform = platformFilter === 'all'

        return (
          matchesSearch && matchesClient && matchesStatus && matchesPlatform
        )
      })
      .map((m) => ({
        ...m,
        version_id: m.id,
        target_date: m.datetime,
        status: 'SCHEDULED', // Render like a scheduled post
        isMeeting: true,
        platforms: ['meeting'], // Give a pseudo platform
        client_name: m.client_name || 'Unknown Client',
        client_logo_url: null, // Since logo isn't fetched, default to null for fallback
      }))

    return [...regularPosts, ...filteredMeetings]
  }, [
    posts,
    meetings,
    searchQuery,
    statusFilter,
    clientFilter,
    platformFilter,
    clientId,
  ])

  const postsByDate = useMemo(() => {
    return filteredPosts.reduce((acc, post) => {
      const dateKey = format(new Date(post.target_date), 'yyyy-MM-dd')
      if (!acc[dateKey]) acc[dateKey] = []
      acc[dateKey].push(post)
      return acc
    }, {})
  }, [filteredPosts])

  const handlePrev = () =>
    setCurrentDate(
      view === 'month' ? subMonths(currentDate, 1) : subWeeks(currentDate, 1),
    )

  const handleNext = () =>
    setCurrentDate(
      view === 'month' ? addMonths(currentDate, 1) : addWeeks(currentDate, 1),
    )

  const handleGenerateReport = async () => {
    setIsGenerating(true)
    try {
      await downloadCalendarReportPDF({
        reportData: buildCalendarReport(posts, view, currentDate),
        period: getPeriodLabel(view, currentDate),
        periodName: getPeriodFilename(view, currentDate),
        agency: subscription ?? {},
      })
    } catch (err) {
      toast.error(err.message || 'Failed to generate the calendar report')
    } finally {
      setIsGenerating(false)
    }
  }

  // Secondary filters live behind the Filter button; scoped to a Client, no client filter.
  const filterDefs = [
    !clientId && {
      id: 'client',
      label: 'Client',
      type: 'select',
      value: clientFilter,
      onChange: setClientFilter,
      options: [
        { value: 'all', label: 'All clients' },
        ...uniqueClients.map((name) => ({
          value: name,
          label: name,
          icon: <ClientAvatar client={clientsByName[name]} size="sm" />,
        })),
      ],
    },
    {
      id: 'platform',
      label: 'Platform',
      type: 'select',
      value: platformFilter,
      onChange: setPlatformFilter,
      options: [
        { value: 'all', label: 'All platforms' },
        ...ENABLED_PLATFORMS.map((p) => ({
          value: p.id,
          label: p.label,
          icon: <PlatformIcon platform={p.id} size={16} />,
        })),
      ],
    },
  ].filter(Boolean)

  const navControls = (
    <>
      <div className="flex items-center border rounded-md overflow-hidden bg-background">
        <Button
          variant="ghost"
          size="icon"
          onClick={handlePrev}
          aria-label="Previous"
          className="h-8 w-8 rounded-none border-r"
        >
          <ChevronLeft className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setCurrentDate(new Date())}
          className="px-3 h-8 rounded-none text-[13px] font-medium border-r"
        >
          Today
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleNext}
          aria-label="Next"
          className="h-8 w-8 rounded-none"
        >
          <ChevronRight className="size-3.5" />
        </Button>
      </div>

      <Tabs value={view} onValueChange={setView} className="w-[150px]">
        <TabsList className="grid w-full grid-cols-2 h-8">
          <TabsTrigger value="month" className="text-[13px] font-medium">
            Month
          </TabsTrigger>
          <TabsTrigger value="week" className="text-[13px] font-medium">
            Week
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </>
  )

  return (
    <div
      className={cn(
        'mx-auto space-y-4 animate-page-fade-in',
        !hideHeader ? 'px-6 pt-6 pb-16 max-w-[1400px]' : 'w-full',
      )}
    >
      {!hideHeader && (
        <PageHeader title={calendarTitle}>{navControls}</PageHeader>
      )}

      <Toolbar>
        {hideHeader && navControls}
        <ToolbarSearch
          placeholder="Search posts"
          value={searchQuery}
          onChange={setSearchQuery}
        />

        <StatusSelect
          value={statusFilter}
          onValueChange={setStatusFilter}
          allLabel="All statuses"
          allValue="all"
          statuses={STATUS_LEGEND.map((st) => ({ key: st.id, label: st.label }))}
        />

        <Filters filters={filterDefs} />

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                className="gap-1.5 hidden md:flex"
              >
                <Plus className="size-3.5" /> New Event <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                className="gap-2 text-xs cursor-pointer"
                onSelect={() => setPostOpen(true)}
              >
                <FileText size={14} /> New Post
              </DropdownMenuItem>
              {!isInternalClient && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuItem
                      className="gap-2 text-xs cursor-pointer"
                      disabled={hasNoExternalClients}
                      onSelect={() => !hasNoExternalClients && setMeetingOpen(true)}
                    >
                      <CalendarDays size={14} /> Schedule Meeting
                    </DropdownMenuItem>
                  </TooltipTrigger>
                  {hasNoExternalClients && (
                    <TooltipContent>Add a client to schedule meetings</TooltipContent>
                  )}
                </Tooltip>
              )}
              <DropdownMenuItem
                className="gap-2 text-xs cursor-pointer"
                onSelect={() => setNoteOpen(true)}
              >
                <StickyNote size={14} /> New Note
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DraftPostForm
            open={postOpen}
            onOpenChange={setPostOpen}
            clientId={clientId}
            availableClients={[
              ...(clientsData?.internalAccount
                ? [clientsData.internalAccount]
                : []),
              ...(clientsData?.realClients ?? []),
            ]}
          />
          <CreateMeetingDialog
            open={meetingOpen}
            onOpenChange={setMeetingOpen}
            defaultClientId={clientId}
            lockClient={!!clientId}
          />
          <TaskDialog
            open={noteOpen}
            onOpenChange={setNoteOpen}
            clientId={clientId}
            lockClient={!!clientId}
          />

          {subscription?.calendar_export ? (
            <Button
              variant="outline"
              size="sm"
              className={cn(TOOLBAR_CONTROL, 'gap-1.5 hidden md:flex')}
              onClick={handleGenerateReport}
              disabled={isGenerating}
            >
              <FileDown className="size-3.5" />
              {isGenerating ? 'Generating...' : 'Export Report'}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className={cn(TOOLBAR_CONTROL, 'gap-1.5 hidden md:flex opacity-50 cursor-not-allowed')}
              disabled
              title="Upgrade to Velocity to export calendar reports"
            >
              <FileDown className="size-3.5" />
              Export Report
              <Lock className="size-3" />
            </Button>
          )}
        </div>
      </Toolbar>

      <div className="bg-card rounded-xl border border-border/50 overflow-hidden shadow-sm">
        {view === 'month' ? (
          <MonthView
            currentMonth={currentDate}
            postsByDate={postsByDate}
            isLoading={isLoading || isLoadingMeetings}
            clientId={clientId}
          />
        ) : (
          <WeekView
            currentMonth={currentDate}
            postsByDate={postsByDate}
            isLoading={isLoading || isLoadingMeetings}
            clientId={clientId}
          />
        )}
      </div>

      <div className="flex items-center gap-6 px-1 pt-2">
        {STATUS_LEGEND.map((item) => (
          <button
            key={item.id}
            onClick={() =>
              setStatusFilter(statusFilter === item.id ? 'all' : item.id)
            }
            className={cn(
              'flex items-center gap-2 group transition-all',
              statusFilter !== 'all' &&
                statusFilter !== item.id &&
                'opacity-20 grayscale',
            )}
          >
            <span className={`size-1.5 rounded-full ${item.color} shadow-sm`} />
            <span className="text-xs text-muted-foreground">{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
