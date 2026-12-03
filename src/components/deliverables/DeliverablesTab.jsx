import { PlatformIcon } from '@/components/PlatformIcon'
import { ENABLED_PLATFORMS } from '@/lib/domain/platforms'
import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Plus,
  LayoutGrid,
  Calendar as CalendarIcon,
  TableProperties,
  Building2,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'

// UI Components
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { Filters } from '@/components/ui/filters'
import { StatusSelect } from '@/components/StatusSelect'
import { Toolbar, ToolbarSearch, TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Calendar } from '@/components/ui/calendar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

import { CustomTable } from '@/components/CustomTable'
import { CalendarPostCard } from '@/pages/calendar/CalendarPostCard'
import DraftPostForm from '@/pages/posts/DraftPostForm'
import StatusBadge from '@/components/StatusBadge'
import { statusLabel, displayStatus, filterStatuses } from '@/lib/domain/deliverableStatus'
import { useGlobalPosts, usePostCounts } from '@/api/useGlobalPosts'
import { useClients } from '@/api/clients'
import { useCampaigns } from '@/api/campaigns'
import { useSubscription } from '@/api/useSubscription'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'

// ─── Deliverable type labels ────────────────────────────
const DELIVERABLE_TYPE_LABELS = {
  reel_short_video: 'Reel',
  long_form_video: 'Long-form Video',
  video_editing: 'Video Edit',
  ad_creative: 'Ad Creative',
  motion_graphic: 'Motion Graphic',
  static_graphic: 'Static',
  carousel: 'Carousel',
  story: 'Story',
  photography: 'Photography',
  ugc: 'UGC',
  brand_identity: 'Brand Identity',
  infographic: 'Infographic',
  presentation: 'Deck',
  website_design: 'Website / UI',
  blog_copy: 'Blog / Copy',
  email_campaign: 'Email Campaign',
  podcast: 'Podcast',
  other: 'Other',
}

// ─── Post health ────────────────────────────────────────
const TERMINAL_STATUSES = ['PUBLISHED', 'ARCHIVED', 'DELIVERED']

function getPostHealth(post) {
  if (TERMINAL_STATUSES.includes(post.status)) return 'idle'
  if (!post.target_date) return 'idle'
  const diffHours = (new Date(post.target_date) - new Date()) / (1000 * 60 * 60)
  if (diffHours < 24) return 'urgent' // overdue or due within 24h
  if (diffHours < 72) return 'upcoming' // due within 3 days
  return 'idle'
}

// ─── The list ───────────────────────────────────────────
/**
 * Every Deliverable list: the workspace's on the Deliverables page, one
 * client's on its Workflow tab. With `clientId` the query, the status counts
 * and the campaign filter are that client's, the Client filter and column are
 * hidden, and New Deliverable starts on that client.
 */
export function DeliverablesTab({ clientId = null }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const scoped = !!clientId

  // View mode
  const [viewMode, setViewMode] = useState('card') // 'card' | 'table'

  // Create post modal state
  const [isCreatePostOpen, setIsCreatePostOpen] = useState(false)

  // Filter states
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusTab, setStatusTab] = useState('ALL')
  const [selectedClient, setSelectedClient] = useState('all')
  const [platform, setPlatform] = useState('all')
  const [dateRange, setDateRange] = useState({ from: undefined, to: undefined })
  const [selectedCampaign, setSelectedCampaign] = useState('all')
  const [healthFilter, setHealthFilter] = useState('all')
  const [myWorkOnly, setMyWorkOnly] = useState(false)

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  // Queries
  const filters = {
    search: debouncedSearch,
    status: statusTab,
    clientId: clientId ?? selectedClient,
    platform: platform !== 'all' ? platform : undefined,
    dateRange: dateRange.from ? dateRange : undefined,
    campaignId: selectedCampaign !== 'all' ? selectedCampaign : undefined,
  }

  const { data: posts = [], isLoading } = useGlobalPosts(filters)
  const { data: counts = {} } = usePostCounts({ clientId })
  const { data: clientsData } = useClients()
  const { data: sub } = useSubscription()
  const { data: allCampaigns = [] } = useCampaigns({ clientId: clientId ?? undefined })

  // Client options for dropdown
  const clientOptions = useMemo(() => {
    if (!clientsData) return []
    return [
      ...(clientsData.internalAccount ? [clientsData.internalAccount] : []),
      ...clientsData.realClients,
    ]
  }, [clientsData])

  const scopedClient = scoped ? clientOptions.find((c) => c.id === clientId) : null
  // The Internal Account has no Client approval, so those tabs are left out.
  const statusTabs = [
    { key: 'ALL', label: 'All' },
    ...filterStatuses({ internal: !!scopedClient?.is_internal }).map((key) => ({ key, label: statusLabel(key) })),
  ]

  // Health counts derived from the current fetched posts (respects all other filters)
  const healthCounts = useMemo(() => {
    const c = { all: posts.length, urgent: 0, upcoming: 0, idle: 0 }
    posts.forEach((p) => {
      c[getPostHealth(p)]++
    })
    return c
  }, [posts])

  // Apply health + myWork filters client-side on top of server-side filters
  const filteredPosts = useMemo(() => {
    let result = posts
    if (healthFilter !== 'all') result = result.filter((p) => getPostHealth(p) === healthFilter)
    if (myWorkOnly) result = result.filter((p) => p.created_by === user?.id)
    return result
  }, [posts, healthFilter, myWorkOnly, user?.id])

  const hasActiveFilters =
    search ||
    (!scoped && selectedClient !== 'all') ||
    platform !== 'all' ||
    dateRange.from ||
    selectedCampaign !== 'all' ||
    healthFilter !== 'all' ||
    myWorkOnly

  const resetFilters = () => {
    setSearch('')
    setDebouncedSearch('')
    setSelectedClient('all')
    setPlatform('all')
    setDateRange({ from: undefined, to: undefined })
    setSelectedCampaign('all')
    setHealthFilter('all')
    setMyWorkOnly(false)
  }

  // ─── Table columns ───────────────────────────
  const allColumns = [
    {
      header: 'Client',
      width: '200px',
      render: (item) => (
        <div className="flex items-center gap-3">
          {item.client_logo ? (
            <img
              src={item.client_logo}
              alt=""
              className="size-8 rounded-lg object-cover ring-1 ring-border shrink-0"
            />
          ) : (
            <div className="size-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
              <Building2 className="size-4 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{item.client_name}</p>
            {item.is_internal && (
              <Badge
                variant="secondary"
                className="text-[10px] px-1.5 py-0 mt-0.5"
              >
                Internal
              </Badge>
            )}
          </div>
        </div>
      ),
    },
    {
      header: 'Title',
      width: '250px',
      render: (item) => (
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">
            {item.title || 'Untitled'}
          </p>
          {item.deliverable_type && DELIVERABLE_TYPE_LABELS[item.deliverable_type] ? (
            <Badge variant="secondary" className="rounded-full text-[10px] px-1.5 py-0 mt-1 font-medium">
              {DELIVERABLE_TYPE_LABELS[item.deliverable_type]}
            </Badge>
          ) : (
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {item.content?.substring(0, 60)}
              {item.content?.length > 60 ? '...' : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      header: 'Platform',
      width: '120px',
      render: (item) => (
        <div className="flex items-center -space-x-1.5">
          {(item.platforms || []).map((p) => (
            <PlatformIcon key={p} platform={p} size={22} variant="chip" />
          ))}
          {(!item.platforms || item.platforms.length === 0) && (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </div>
      ),
    },
    {
      header: 'Status',
      width: '160px',
      render: (item) => <StatusBadge status={displayStatus(item)} />,
    },
    {
      header: 'Target Date',
      width: '150px',
      render: (item) => (
        <span className="text-sm text-muted-foreground">
          {item.target_date
            ? format(new Date(item.target_date), 'MMM d, h:mm a')
            : '—'}
        </span>
      ),
    },
    {
      header: '',
      width: '50px',
      render: (item) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8">
              <span className="text-lg leading-none">⋯</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onClick={(e) => {
                e.stopPropagation()
                navigate(`/clients/${item.client_id}/deliverables/${item.version_id}`)
              }}
            >
              Edit
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]

  const tableColumns = scoped ? allColumns.filter((c) => c.header !== 'Client') : allColumns

  const handleRowClick = (item) => {
    navigate(`/clients/${item.client_id}/deliverables/${item.version_id}`)
  }

  // Secondary filters live behind the Filter button (progressive disclosure).
  const filterDefs = [
    !scoped && {
      id: 'client',
      label: 'Client',
      type: 'select',
      value: selectedClient,
      onChange: setSelectedClient,
      options: [
        { value: 'all', label: 'All clients' },
        ...clientOptions.map((c) => ({
          value: c.id,
          label: c.name,
          icon: <ClientAvatar client={c} size="sm" />,
        })),
      ],
    },
    {
      id: 'platform',
      label: 'Platform',
      type: 'select',
      value: platform,
      onChange: setPlatform,
      options: [
        { value: 'all', label: 'All platforms' },
        ...ENABLED_PLATFORMS.map((p) => ({
          value: p.id,
          label: p.label,
          icon: <PlatformIcon platform={p.id} size={16} />,
        })),
      ],
    },
    sub?.campaigns &&
      allCampaigns.length > 0 && {
        id: 'campaign',
        label: 'Campaign',
        type: 'select',
        value: selectedCampaign,
        onChange: setSelectedCampaign,
        options: [
          { value: 'all', label: 'All campaigns' },
          ...allCampaigns.map((c) => ({ value: c.id, label: c.name })),
        ],
      },
    {
      id: 'health',
      label: 'Health',
      type: 'select',
      value: healthFilter,
      onChange: setHealthFilter,
      options: [
        { value: 'all', label: `All health (${healthCounts.all})` },
        { value: 'urgent', label: `Urgent (${healthCounts.urgent})` },
        { value: 'upcoming', label: `Upcoming (${healthCounts.upcoming})` },
        { value: 'idle', label: `Idle (${healthCounts.idle})` },
      ],
    },
    {
      id: 'dates',
      label: 'Date range',
      type: 'custom',
      active: !!dateRange.from,
      chip: dateRange.from
        ? dateRange.to
          ? `${format(dateRange.from, 'MMM d')} - ${format(dateRange.to, 'MMM d')}`
          : format(dateRange.from, 'MMM d')
        : '',
      onClear: () => setDateRange({ from: undefined, to: undefined }),
      render: () => (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className={cn(TOOLBAR_CONTROL, 'w-full justify-start gap-1.5 font-normal')}>
              <CalendarIcon className="size-3.5" />
              {dateRange.from
                ? dateRange.to
                  ? `${format(dateRange.from, 'MMM d')} - ${format(dateRange.to, 'MMM d')}`
                  : format(dateRange.from, 'MMM d')
                : 'Pick a range'}
            </Button>
          </PopoverTrigger>
          <PopoverContent side="right" align="start" className="w-auto p-0">
            <Calendar
              mode="range"
              selected={dateRange}
              onSelect={(range) => setDateRange(range || { from: undefined, to: undefined })}
              numberOfMonths={1}
            />
          </PopoverContent>
        </Popover>
      ),
    },
    { id: 'mine', label: 'My work only', type: 'toggle', value: myWorkOnly, onChange: setMyWorkOnly },
  ].filter(Boolean)

  const newButton = (
    <Button size="sm" onClick={() => setIsCreatePostOpen(true)} className="gap-1.5">
      <Plus className="size-3.5" />
      New Deliverable
    </Button>
  )

  // ─── Render ──────────────────────────────────
  return (
    <div className="space-y-4">
      {/* ── Header ─────────────────────── */}
      {scoped ? (
        <div className="flex justify-end">{newButton}</div>
      ) : (
        <PageHeader
          title="Deliverables"
          count={filteredPosts.length}
          subtitle="Manage all deliverables across your organization"
        >
          {newButton}
        </PageHeader>
      )}

      {/* ── Toolbar: search, status, one Filter button; the rest on demand ── */}
      <Toolbar>
        <ToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder="Search content"
          label="Search deliverables"
        />
        <StatusSelect
          value={statusTab}
          onValueChange={setStatusTab}
          allLabel="All statuses"
          allCount={counts.all}
          statuses={statusTabs
            .filter((tab) => tab.key !== 'ALL')
            .map((tab) => ({ key: tab.key, label: tab.label, count: counts[tab.key] ?? 0 }))}
        />
        <Filters filters={filterDefs} />

        <div className="ml-auto flex items-center border rounded-md overflow-hidden bg-background">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setViewMode('card')}
            aria-label="Card view"
            className={cn('h-8 w-8 rounded-none', viewMode === 'card' && 'bg-muted')}
          >
            <LayoutGrid size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setViewMode('table')}
            aria-label="Table view"
            className={cn('h-8 w-8 rounded-none', viewMode === 'table' && 'bg-muted')}
          >
            <TableProperties size={14} />
          </Button>
        </div>
      </Toolbar>

      {/* ── Content Area ─────────────── */}
      {viewMode === 'table' ? (
        <CustomTable
          columns={tableColumns}
          data={filteredPosts}
          isLoading={isLoading}
          onRowClick={handleRowClick}
        />
      ) : (
        <>
          {isLoading ? (
            <div className="grid gap-6 grid-cols-[repeat(auto-fill,minmax(350px,1fr))]">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl border overflow-hidden bg-card/50"
                >
                  <Skeleton className="aspect-video w-full" />
                  <div className="p-8 space-y-4">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <Empty className="py-20 border border-dashed rounded-2xl bg-muted/5">
              <EmptyContent>
                <div className="text-4xl leading-none select-none mb-2">
                  {hasActiveFilters ? '🔍' : '📝'}
                </div>
                <EmptyHeader>
                  <EmptyTitle className="font-bold text-xl">
                    {hasActiveFilters
                      ? 'No deliverables found'
                      : 'No deliverables yet'}
                  </EmptyTitle>
                  <EmptyDescription className="font-normal">
                    {hasActiveFilters
                      ? 'No deliverables match your current filters. Try adjusting your search or filter criteria.'
                      : scoped
                        ? 'Create your first draft to start building content for this client.'
                        : 'Create your first draft to start building content for your clients.'}
                  </EmptyDescription>
                </EmptyHeader>
                {hasActiveFilters ? (
                  <Button
                    variant="link"
                    onClick={resetFilters}
                    className="text-primary font-medium"
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsCreatePostOpen(true)}
                  >
                    <Plus className="size-4 mr-2" />
                    New Deliverable
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          ) : (
            <div className="grid gap-6 grid-cols-[repeat(auto-fill,minmax(350px,1fr))]">
              {filteredPosts.map((post) => (
                <div key={post.id} className="relative">
                  <CalendarPostCard post={post} />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <DraftPostForm
        open={isCreatePostOpen}
        onOpenChange={setIsCreatePostOpen}
        {...(scoped ? { clientId } : { availableClients: clientOptions })}
      />
    </div>
  )
}

export default DeliverablesTab
