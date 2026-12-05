import { useEffect } from 'react'

import { useHeader } from '@/components/misc/header-context'
import { useProposals, useProposalLimit } from '@/api/proposals'
import { PageHeader } from '@/components/ui/page-header'
import { ProposalTab } from '@/components/proposals/ProposalTab'

// The Proposals page is its heading around the one Proposals list with no
// scope (spec #200). The list owns the toolbar, filters, tabs, empty state and
// dialogs; the heading's count comes from the Plan-limit hook, so it always
// matches the list's "X of Y used" counter.
export default function ProposalsPage() {
  const { setHeader } = useHeader()
  useEffect(() => {
    setHeader({ title: 'Proposals', breadcrumbs: [{ label: 'Proposals' }] })
  }, [setHeader])

  const { used: activeCount } = useProposalLimit()
  const { isLoading } = useProposals()

  return (
    <div className="min-h-full bg-background">
      <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-page-fade-in">
        <PageHeader
          title="Proposals"
          count={isLoading ? 0 : activeCount}
          subtitle="Upload and track proposals sent to clients and prospects."
        />

        <ProposalTab />
      </div>
    </div>
  )
}
