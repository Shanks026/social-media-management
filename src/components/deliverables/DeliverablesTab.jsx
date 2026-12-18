import { PlatformIcon } from '@/components/PlatformIcon'
import { ENABLED_PLATFORMS } from '@/lib/domain/platforms'
import { useState, useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Plus,
  Calendar as CalendarIcon,
  TableProperties,
  Building2,
  CalendarClock,
  CircleDot,
  FileText,
  Share2,
  ArrowUpDown,
  Rows3,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'

// UI Components
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { Filters } from '@/components/ui/filters'
import { StatusSelect } from '@/components/StatusSelect'
import { Toolbar, ToolbarSearch, TOOLBAR_CONTROL } from '@/components/ui/toolbar'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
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
import { statusLabel, displayStatus, filterStatuses, isLate } from '@/lib/domain/deliverableStatus'
import { useGlobalPosts, usePostCounts } from '@/api/useGlobalPosts'
import { useClients } from '@/api/clients'
import { useCampaigns } from '@/api/campaigns'
import { useSubscription } from '@/api/useSubscription'
import { useVocabularies } from '@/api/vocabularies'
import { useCustomFieldColumns } from '@/hooks/useCustomFieldColumns'
import { AddColumnButton } from '@/components/customFields/AddColumnButton'
import { customFieldTableColumns } from '@/components/customFields/customFieldTableColumns'
import { usePermissions } from '@/api/usePermissions'
import { ClientAvatar } from '@/components/tasks/ClientAvatar'

import { MediaThumb } from '@/components/deliverables/MediaThumb'
import { ClientLogo } from '@/components/ClientLogo'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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
// Sorting runs on the loaded list (every filter is already applied), so it
// needs no new query. Ties fall back to newest first, then id, so cards never
// shuffle when one is edited.
const time = (v) => (v ? new Date(v).getTime() : null)
const newestFirst = (a, b) => (time(b.created_at) ?? 0) - (time(a.created_at) ?? 0) || String(b.id).localeCompare(String(a.id))
const SORTS = [
  { value: 'newest', label: 'Newest first', compare: newestFirst },
  { value: 'oldest', label: 'Oldest first', compare: (a, b) => -newestFirst(a, b) },
  {
    value: 'updated',
    label: 'Recently updated',
    compare: (a, b) => (time(b.updated_at) ?? 0) - (time(a.updated_at) ?? 0) || newestFirst(a, b),
  },
  {
    value: 'due',
    label: 'Due date',
    // Soonest first; deliverables without a date go last.
    compare: (a, b) => {
      const ta = time(a.target_date)
      const tb = time(b.target_date)
      if (ta === null && tb === null) return newestFirst(a, b)
      if (ta === null) return 1
      if (tb === null) return -1
      return ta - tb || newestFirst(a, b)
    },
  },
  {
    value: 'title',
    label: 'Title A to Z',
    compare: (a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' }) || newestFirst(a, b),
  },
]

export function DeliverablesTab({ clientId = null }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const scoped = !!clientId
  // A link can open the list already filtered: ?status=, ?health=, ?mine=1
  // (the dashboard's numbers do). Read once; the controls own it afterwards.
  const [linked] = useSearchParams()

  // View mode
  const [viewMode, setViewMode] = useState('card') // 'card' | 'table'

  // Create post modal state
  const [isCreatePostOpen, setIsCreatePostOpen] = useState(false)

  // Filter states
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusTab, setStatusTab] = useState(() => linked.get('status') ?? 'ALL')
  const [selectedClient, setSelectedClient] = useState('all')
  const [platform, setPlatform] = useState('all')
  const [dateRange, setDateRange] = useState({ from: undefined, to: undefined })
  const [selectedCampaign, setSelectedCampaign] = useState('all')
  const [selectedType, setSelectedType] = useState('all')
  const [healthFilter, setHealthFilter] = useState(() => linked.get('health') ?? 'all')
  const [myWorkOnly, setMyWorkOnly] = useState(() => linked.get('mine') === '1')
  const [sortBy, setSortBy] = useState('newest')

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
    deliverableType: selectedType !== 'all' ? selectedType : undefined,
  }

  const { data: posts = [], isLoading } = useGlobalPosts(filters)
  const { data: counts = {} } = usePostCounts({ clientId })
  const { data: clientsData } = useClients()
  const { data: sub } = useSubscription()
  // Custom field columns (#324): any workspace user edits a Deliverable, so
  // anyone edits its values in the cells on a Plan with Custom fields;
  // Owners and Admins can make a new field.
  const { isAdmin } = usePermissions()
  const customColumns = useCustomFieldColumns('deliverable')
  const canEditCustomFields = !!sub?.custom_fields
  const { data: allCampaigns = [] } = useCampaigns({ clientId: clientId ?? undefined })
  const { data: vocabularies } = useVocabularies()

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
    const c = { all: posts.length, late: posts.filter((p) => isLate(p)).length, urgent: 0, upcoming: 0, idle: 0 }
    posts.forEach((p) => {
      c[getPostHealth(p)]++
    })
    return c
  }, [posts])

  // Apply health + myWork filters client-side on top of server-side filters
  const filteredPosts = useMemo(() => {
    let result = posts
    // Late is part of Urgent: past its date, not only due within a day.
    if (healthFilter === 'late') result = result.filter((p) => isLate(p))
    else if (healthFilter !== 'all') result = result.filter((p) => getPostHealth(p) === healthFilter)
    if (myWorkOnly) result = result.filter((p) => p.created_by === user?.id)
    const sort = SORTS.find((x) => x.value === sortBy) ?? SORTS[0]
    return [...result].sort(sort.compare)
  }, [posts, healthFilter, myWorkOnly, user?.id, sortBy])

  const hasActiveFilters =
    search ||
    (!scoped && selectedClient !== 'all') ||
    platform !== 'all' ||
    dateRange.from ||
    selectedCampaign !== 'all' ||
    selectedType !== 'all' ||
    healthFilter !== 'all' ||
    myWorkOnly

  const resetFilters = () => {
    setSearch('')
    setDebouncedSearch('')
    setSelectedClient('all')
    setPlatform('all')
    setDateRange({ from: undefined, to: undefined })
    setSelectedCampaign('all')
    setSelectedType('all')
    setHealthFilter('all')
    setMyWorkOnly(false)
  }

  // ─── Table columns ───────────────────────────
  // Attio order: the record's own name first, then who it is for, then state.
  // One line per row; an empty cell stays empty.
  const allColumns = [
    {
      header: 'Title',
      icon: FileText,
      width: '300px',
      render: (item) => (
        <div className="flex min-w-0 items-center gap-2">
          <MediaThumb url={item.media_urls?.[0]} />
          <span className="truncate font-medium text-foreground">{item.title || 'Untitled'}</span>
          {item.deliverable_type && (
            <span className="shrink-0 rounded-[5px] bg-muted px-1.5 py-0.5 text-[11px] text-foreground/80">
              {vocabularies?.label('deliverable_type', item.deliverable_type) ?? ''}
            </span>
          )}
        </div>
      ),
    },
    {
      header: 'Client',
      icon: Building2,
      width: '200px',
      render: (item) => (
        <div className="flex min-w-0 items-center gap-2">
          <ClientLogo client={{ name: item.client_name, logo_url: item.client_logo }} size="size-5" />
          <span className="truncate">{item.client_name}</span>
        </div>
      ),
    },
    {
      header: 'Platforms',
      icon: Share2,
      width: '110px',
      render: (item) =>
        item.platforms?.length ? (
          <div className="flex items-center -space-x-1">
            {item.platforms.map((p) => (
              <PlatformIcon key={p} platform={p} size={18} variant="chip" />
            ))}
          </div>
        ) : null,
    },
    {
      header: 'Status',
      icon: CircleDot,
      width: '170px',
      render: (item) => <StatusBadge status={displayStatus(item)} />,
    },
    {
      header: 'Target date',
      icon: CalendarClock,
      width: '160px',
      render: (item) =>
        item.target_date ? format(new Date(item.target_date), 'MMM d, h:mm a') : null,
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

  const builtInColumns = scoped ? allColumns.filter((c) => c.header !== 'Client') : allColumns
  // Custom field columns go after the built-in ones, before the row menu.
  const tableColumns = [
    ...builtInColumns.slice(0, -1),
    ...customFieldTableColumns({
      fields: customColumns.shownFields,
      recordType: 'deliverable',
      writable: canEditCustomFields,
    }),
    builtInColumns.at(-1),
  ]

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
      id: 'type',
      label: 'Type',
      type: 'select',
      value: selectedType,
      onChange: setSelectedType,
      options: [
        { value: 'all', label: 'All types' },
        // Archived types stay, so older Deliverables can still be found.
        ...(vocabularies?.values('deliverable_type') ?? []).map((t) => ({
          value: t.key,
          label: t.is_archived ? `${t.label} (archived)` : t.label,
        })),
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
        { value: 'late', label: `Late (${healthCounts.late})` },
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

        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger aria-label="Sort" className={cn(TOOLBAR_CONTROL, 'ml-auto w-auto gap-1.5 font-normal')}>
            <ArrowUpDown className="size-3.5 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {SORTS.map((x) => (
              <SelectItem key={x.value} value={x.value}>
                {x.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {viewMode === 'table' && (
          <AddColumnButton recordType="deliverable" columns={customColumns} canDefine={isAdmin && canEditCustomFields} defineLocked={isAdmin && !canEditCustomFields} />
        )}
        <div className="flex items-center overflow-hidden rounded-md border bg-background">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setViewMode('card')}
            aria-label="Card view"
            className={cn('h-8 w-8 rounded-none', viewMode === 'card' && 'bg-muted')}
          >
            <Rows3 size={14} />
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
            <div className="flex flex-col gap-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 rounded-lg border p-3">
                  <Skeleton className="aspect-[4/3] w-28 shrink-0 rounded-md" />
                  <div className="flex-1 space-y-2.5">
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-3 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                  <Skeleton className="h-3 w-28 self-end" />
                </div>
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <Empty>
              <EmptyContent>
                <EmptyMedia>
                  {hasActiveFilters ? '🔍' : '📝'}
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>
                    {hasActiveFilters
                      ? 'No deliverables found'
                      : 'No deliverables yet'}
                  </EmptyTitle>
                  <EmptyDescription>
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
            <div className="flex flex-col gap-2">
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
