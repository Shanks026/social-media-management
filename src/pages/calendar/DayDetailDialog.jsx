import { useState, useMemo } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { format } from 'date-fns'
import { Search, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { CalendarPostCard } from './CalendarPostCard'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from '@/components/ui/empty'
import MeetingRow from '@/components/MeetingRow'
import { useMarkMeetingDone } from '@/hooks/useMarkMeetingDone'
import { statusTone } from '@/lib/statusTone'
import { statusLabel, displayStatus } from '@/lib/domain/deliverableStatus'

const STATUS_STATS_CONFIG = [
  'DRAFT',
  'PENDING_APPROVAL',
  'NEEDS_REVISION',
  'SCHEDULED',
  'PUBLISHED',
  'PARTIALLY_PUBLISHED',
].map((id) => ({
  id,
  label: statusLabel(id),
  color: statusTone('deliverable', id).swatch,
}))

export function DayDetailDialog({ date, posts = [], open, onOpenChange }) {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [clientFilter, setClientFilter] = useState('all')
  const [activeTab, setActiveTab] = useState('posts')

  const regularPosts = useMemo(() => posts.filter((p) => !p.isMeeting), [posts])
  const meetings = useMemo(() => posts.filter((p) => p.isMeeting), [posts])

  // Build a lightweight clientsMap from meeting data already present
  const clientsMap = useMemo(() =>
    meetings.reduce((acc, m) => {
      if (m.client_id && !acc[m.client_id]) {
        acc[m.client_id] = {
          id: m.client_id,
          name: m.client_name || 'Unknown',
          logo_url: null,
          is_internal: false,
        }
      }
      return acc
    }, {}),
    [meetings],
  )

  const { markMeetingDone, isCompletingMeeting } = useMarkMeetingDone()

  const uniqueClients = useMemo(() => {
    const clients = regularPosts.map((p) => p.client_name)
    return [...new Set(clients)].sort()
  }, [regularPosts])

  const filteredPosts = useMemo(() => {
    return regularPosts.filter((post) => {
      const pStatus = displayStatus(post) || 'DRAFT'
      const matchesSearch = post.title?.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesStatus = statusFilter === 'all' || pStatus === statusFilter
      const matchesClient = clientFilter === 'all' || post.client_name === clientFilter
      return matchesSearch && matchesStatus && matchesClient
    })
  }, [regularPosts, searchQuery, statusFilter, clientFilter])

  const stats = useMemo(() => {
    return regularPosts.reduce((acc, post) => {
      const pStatus = displayStatus(post) || 'DRAFT'
      acc[pStatus] = (acc[pStatus] || 0) + 1
      return acc
    }, {})
  }, [regularPosts])

  const isFiltered = searchQuery !== '' || statusFilter !== 'all' || clientFilter !== 'all'

  const resetFilters = () => {
    setSearchQuery('')
    setStatusFilter('all')
    setClientFilter('all')
  }

  if (!date) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[90vw] sm:max-w-none h-[90vh] p-0 overflow-hidden flex flex-col border-none shadow-2xl bg-background">

        {/* Title */}
        <div className="shrink-0 px-6 pt-6 pb-0">
          <DialogHeader className="p-0">
            <DialogTitle className="text-xl font-semibold tracking-tight text-foreground">
              {format(date, 'EEEE, MMMM do')}
            </DialogTitle>
          </DialogHeader>
        </div>

        {/* Tabs fill remaining height */}
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex flex-col flex-1 overflow-hidden min-h-0"
        >
          {/* Tab bar + filter controls */}
          <div className="shrink-0 px-6 pt-4 pb-0">
            <TabsList variant="underline">
              <TabsTrigger value="posts">
                Deliverables
                {regularPosts.length > 0 && (
                  <span className="text-xs tabular-nums text-muted-foreground">{regularPosts.length}</span>
                )}
              </TabsTrigger>
              <TabsTrigger value="meetings">
                Meetings
                {meetings.length > 0 && (
                  <span className="text-xs tabular-nums text-muted-foreground">{meetings.length}</span>
                )}
              </TabsTrigger>
            </TabsList>
            <div className="flex items-center justify-end gap-4 py-3">

              {activeTab === 'posts' && (
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                    <Input
                      placeholder="Search deliverables"
                      className="h-8 w-56 pl-9 text-[13px]"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <Select value={clientFilter} onValueChange={setClientFilter}>
                    <SelectTrigger className="h-8 w-40 text-[13px]">
                      <SelectValue placeholder="All clients" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All clients</SelectItem>
                      {uniqueClients.map((name) => (
                        <SelectItem key={name} value={name}>{name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="h-8 w-40 text-[13px]">
                      <SelectValue placeholder="All statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All statuses</SelectItem>
                      {STATUS_STATS_CONFIG.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isFiltered && (
                    <Button variant="ghost" size="sm" onClick={resetFilters} className="h-8 gap-1.5 px-2.5">
                      <X size={14} /> Reset
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Posts tab content */}
          <TabsContent
            value="posts"
            className="custom-scrollbar mt-0 flex-1 overflow-y-auto px-6 pb-6"
          >
            {filteredPosts.length > 0 ? (
              <div className="flex flex-col gap-2">
                {filteredPosts.map((post) => (
                  <CalendarPostCard key={post.version_id} post={post} />
                ))}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center">
                <Empty size="sm" className="max-w-md">
                  <EmptyHeader>
                    <EmptyMedia>
                      {isFiltered ? '🔍' : '📅'}
                    </EmptyMedia>
                    <EmptyTitle>
                      {regularPosts.length === 0 ? 'No posts scheduled' : 'No results found'}
                    </EmptyTitle>
                    <EmptyDescription>
                      {regularPosts.length === 0
                        ? 'No posts are scheduled for this date.'
                        : "No posts match your current filters."}
                    </EmptyDescription>
                    {isFiltered && (
                      <Button variant="outline" size="sm" onClick={resetFilters}>
                        Clear filters
                      </Button>
                    )}
                  </EmptyHeader>
                </Empty>
              </div>
            )}
          </TabsContent>

          {/* Meetings tab content */}
          <TabsContent
            value="meetings"
            className="custom-scrollbar mt-0 flex-1 overflow-y-auto px-6 pt-3 pb-6"
          >
            {meetings.length > 0 ? (
              <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
                {meetings.map((meeting) => (
                  <MeetingRow
                    key={meeting.id}
                    meeting={meeting}
                    clientsMap={clientsMap}
                    markMeetingDone={markMeetingDone}
                    isCompletingMeeting={isCompletingMeeting}
                    variant="dashboard-card"
                    alwaysShowActions
                  />
                ))}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center">
                <Empty size="sm" className="max-w-md">
                  <EmptyHeader>
                    <EmptyMedia>🎥</EmptyMedia>
                    <EmptyTitle>No meetings scheduled</EmptyTitle>
                    <EmptyDescription>No meetings are scheduled for this date.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t bg-background px-6 py-3">
          {activeTab === 'posts' ? (
            <div className="flex items-center gap-8">
              <p className="text-xs text-muted-foreground border-r pr-8">
                {regularPosts.length} {regularPosts.length === 1 ? 'deliverable' : 'deliverables'}
              </p>
              <div className="flex items-center gap-6">
                {STATUS_STATS_CONFIG.map((status) => {
                  const count = stats[status.id] || 0
                  if (count === 0) return null
                  return (
                    <div key={status.id} className="flex items-center gap-2">
                      <div className={`size-1.5 rounded-full ${status.color}`} />
                      <span className="text-xs font-semibold">
                        {count}{' '}
                        <span className="text-muted-foreground font-medium">{status.label}</span>
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {meetings.length} {meetings.length === 1 ? 'meeting' : 'meetings'}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
