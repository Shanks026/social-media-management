import { useHeader } from '@/components/misc/header-context'
import { useSubscription } from '@/api/useSubscription'
import { useCampaigns } from '@/api/campaigns'
import { usePermissions } from '@/api/usePermissions'
import { CampaignTab } from '@/components/campaigns/CampaignTab'
import { PlanUpgradePrompt } from '@/components/misc/PlanUpgradePrompt'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Plus } from 'lucide-react'
import { useState, useEffect } from 'react'

export default function CampaignsPage() {
  const { setHeader } = useHeader()
  useEffect(() => {
    setHeader({ title: 'Campaigns', breadcrumbs: [{ label: 'Campaigns' }] })
  }, [setHeader])
  const { data: sub, isLoading: subLoading } = useSubscription()
  const { data: campaigns = [], isLoading: campaignsLoading } = useCampaigns()
  const { canCreateCampaigns } = usePermissions()
  const [isCreateOpen, setIsCreateOpen] = useState(false)

  const campaignCount = campaigns.length
  const campaignsLimit = sub?.campaigns_limit ?? null
  const atLimit = campaignsLimit !== null && campaignCount >= campaignsLimit

  if (subLoading) return null

  // Campaigns previously had no page-level gate at all — only the sidebar nav
  // item was locked, so direct navigation to /campaigns worked on any plan.
  if (!sub?.campaigns) {
    return (
      <div className="min-h-full bg-background selection:bg-primary/10">
        <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-page-fade-in">
          <PageHeader title="Campaigns" />
          <PlanUpgradePrompt
            title="Campaigns are a Velocity feature"
            description="Group posts into named campaigns, track progress, and manage client deliverables — available on Velocity and above."
          />
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-full bg-background selection:bg-primary/10">
      <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-page-fade-in">
        {/* --- SECTION 1: HEADER --- */}
        <PageHeader
          title="Campaigns"
          count={campaignsLoading ? 0 : campaignCount}
          subtitle="Organize and track your content initiatives across all your social channels."
        >
          {canCreateCampaigns && (
            <>
              {campaignsLimit !== null && !campaignsLoading && (
                <span className="text-xs text-muted-foreground">
                  {campaignCount} / {campaignsLimit} campaigns
                </span>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <Button
                      size="sm"
                      onClick={() => !atLimit && setIsCreateOpen(true)}
                      className="gap-1.5"
                      disabled={atLimit}
                    >
                      <Plus className="size-3.5" />
                      New Campaign
                    </Button>
                  </span>
                </TooltipTrigger>
                {atLimit && (
                  <TooltipContent>
                    Campaign limit reached. Upgrade to Velocity for unlimited campaigns.
                  </TooltipContent>
                )}
              </Tooltip>
            </>
          )}
        </PageHeader>

        {/* --- SECTION 2: THE CONTENT --- */}
        <CampaignTab
          isCreateOpen={isCreateOpen}
          setIsCreateOpen={setIsCreateOpen}
        />
      </div>
    </div>
  )
}
