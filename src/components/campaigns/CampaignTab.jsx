import { useState, useEffect } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'

import {
  useCampaigns,
  useDeleteCampaign,
  useUpdateCampaign,
} from '@/api/campaigns'
import { useSubscription } from '@/api/useSubscription'
import { CampaignCard } from './CampaignCard'
import { CampaignDialog } from './CampaignDialog'
import { Button } from '@/components/ui/button'
import { PageTabs } from '@/components/ui/page-tabs'
import { Toolbar, ToolbarSearch } from '@/components/ui/toolbar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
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
import { Skeleton } from '@/components/ui/skeleton'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from '@/components/ui/empty'

function CampaignSkeleton() {
  return (
    <div className="rounded-2xl border overflow-hidden bg-card/50">
      <Skeleton className="aspect-video w-full" />
      <div className="p-8 space-y-4">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    </div>
  )
}

export function CampaignTab({
  clientId,
  isCreateOpen: externalIsCreateOpen,
  setIsCreateOpen: externalSetIsCreateOpen,
}) {
  const { data: sub, isLoading: subLoading } = useSubscription()
  const [localIsCreateOpen, setLocalIsCreateOpen] = useState(false)

  const isCreateOpen =
    externalIsCreateOpen !== undefined
      ? externalIsCreateOpen
      : localIsCreateOpen
  const setIsCreateOpen =
    externalSetIsCreateOpen !== undefined
      ? externalSetIsCreateOpen
      : setLocalIsCreateOpen

  const campaignsLimit = sub?.campaigns_limit ?? null

  if (subLoading) return null

  return (
    <CampaignTabContent
      clientId={clientId}
      isCreateOpen={isCreateOpen}
      setIsCreateOpen={setIsCreateOpen}
      campaignsLimit={campaignsLimit}
    />
  )
}

function CampaignTabContent({ clientId, isCreateOpen, setIsCreateOpen, campaignsLimit }) {
  const { data: campaigns = [], isLoading } = useCampaigns({ clientId })
  const deleteCampaign = useDeleteCampaign()
  const updateCampaign = useUpdateCampaign()

  const atLimit = campaignsLimit !== null && campaigns.length >= campaignsLimit

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [editingCampaign, setEditingCampaign] = useState(null)
  const [deletingCampaign, setDeletingCampaign] = useState(null)

  // Sync isCreateOpen state
  useEffect(() => {
    if (isCreateOpen) {
      setEditingCampaign(null)
    }
  }, [isCreateOpen])

  const searchMatched = campaigns.filter(
    (c) =>
      !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.goal && c.goal.toLowerCase().includes(search.toLowerCase())),
  )
  const statusCount = (s) => searchMatched.filter((c) => c.status === s).length
  const filtered = searchMatched.filter(
    (c) => statusFilter === 'All' || c.status === statusFilter,
  )

  function handleEdit(campaign) {
    setEditingCampaign(campaign)
    if (setIsCreateOpen) {
      setIsCreateOpen(true)
    }
  }

  async function handleStatusChange(campaign, newStatus) {
    try {
      await updateCampaign.mutateAsync({ id: campaign.id, status: newStatus })
      toast.success(`Campaign marked as ${newStatus}`)
    } catch (err) {
      toast.error(err.message || 'Something went wrong')
    }
  }

  async function handleDelete() {
    if (!deletingCampaign) return
    try {
      await deleteCampaign.mutateAsync(deletingCampaign.id)
      toast.success('Campaign deleted')
    } catch (err) {
      toast.error(err.message || 'Something went wrong')
    } finally {
      setDeletingCampaign(null)
    }
  }

  const isFilterActive = search !== '' || statusFilter !== 'All'

  return (
    <div className="space-y-4">
      {/* --- STATUS TABS --- */}
      <PageTabs
        value={statusFilter}
        onValueChange={setStatusFilter}
        tabs={[
          { value: 'All', label: 'All', count: searchMatched.length },
          { value: 'ACTIVE', label: 'Active', count: statusCount('ACTIVE') },
          { value: 'COMPLETED', label: 'Completed', count: statusCount('COMPLETED') },
        ]}
      />

      {/* --- TOOLBAR --- */}
      <Toolbar>
        <ToolbarSearch
          placeholder="Search campaigns"
          value={search}
          onChange={setSearch}
        />

        {isFilterActive && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('')
              setStatusFilter('All')
            }}
            className="h-8 px-2.5 text-[13px] font-normal text-muted-foreground hover:text-foreground"
          >
            Reset filters
          </Button>
        )}

        <div className="ml-auto flex items-center gap-3">
          {campaignsLimit !== null && !isLoading && (
            <span className="text-xs text-muted-foreground">
              {campaigns.length} / {campaignsLimit} campaigns
            </span>
          )}

          {clientId && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    onClick={() => !atLimit && setIsCreateOpen(true)}
                    size="sm"
                    className="gap-1.5"
                    disabled={atLimit}
                  >
                    <Plus className="size-3.5" />
                    <span>New Campaign</span>
                  </Button>
                </span>
              </TooltipTrigger>
              {atLimit && (
                <TooltipContent>
                  Campaign limit reached. Upgrade to Velocity for unlimited campaigns.
                </TooltipContent>
              )}
            </Tooltip>
          )}
        </div>
      </Toolbar>

      {/* --- CONTENT grid matching Clients.jsx --- */}
      {isLoading ? (
        <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[repeat(auto-fill,minmax(420px,1fr))]">
          {Array.from({ length: 6 }).map((_, i) => (
            <CampaignSkeleton key={i} />
          ))}
        </div>
      ) : filtered.length > 0 ? (
        <div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
          {filtered.map((campaign) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              onEdit={() => handleEdit(campaign)}
              onDelete={() => setDeletingCampaign(campaign)}
              onStatusChange={(status) => handleStatusChange(campaign, status)}
            />
          ))}
        </div>
      ) : (
        <Empty className="py-20 border border-dashed rounded-2xl bg-muted/5">
          <EmptyContent>
            <div className="text-4xl leading-none select-none mb-2">📣</div>
            <EmptyHeader>
              <EmptyTitle className="font-bold text-xl">
                No Campaigns Found
              </EmptyTitle>
              <EmptyDescription className="font-normal">
                {isFilterActive
                  ? "We couldn't find any campaigns matching your current filters."
                  : "You haven't created any content campaigns yet. Start your first initiative!"}
              </EmptyDescription>
            </EmptyHeader>
            {!isFilterActive && (
              <Button
                onClick={() => setIsCreateOpen && setIsCreateOpen(true)}
                variant="outline"
                className="mt-2"
              >
                <Plus className="size-4" />
                Create your first campaign
              </Button>
            )}
            {isFilterActive && (
              <Button
                variant="link"
                onClick={() => {
                  setSearch('')
                  setStatusFilter('All')
                }}
                className="text-primary font-medium"
              >
                Clear all filters
              </Button>
            )}
          </EmptyContent>
        </Empty>
      )}

      {/* --- DIALOGS --- */}
      <CampaignDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        clientId={clientId}
        campaign={editingCampaign}
        onSuccess={() => setEditingCampaign(null)}
      />

      <AlertDialog
        open={!!deletingCampaign}
        onOpenChange={(v) => !v && setDeletingCampaign(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Campaign?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete <strong>{deletingCampaign?.name}</strong>. Posts
              in this campaign will not be deleted — they will simply become
              uncategorised.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
