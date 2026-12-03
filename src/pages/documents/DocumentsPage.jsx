import { useEffect } from 'react'

import { useHeader } from '@/components/misc/header-context'
import { useDocuments } from '@/api/documents'
import { PageHeader } from '@/components/ui/page-header'
import DocumentsTab from '@/components/documents/DocumentsTab'

// The Documents page is its heading around the one Documents list with no
// scope (spec #208). The list owns the toolbar, filters, tabs, empty states
// and dialogs. The heading's count is the workspace's active documents, read
// from the same cached list, so it does not move as the filters change.
export default function DocumentsPage() {
  const { setHeader } = useHeader()
  useEffect(() => {
    setHeader({
      title: 'Documents',
      breadcrumbs: [
        { label: 'Operations', href: '/operations' },
        { label: 'Documents', href: '/documents' },
      ],
    })
  }, [setHeader])

  const { data: documents, isLoading } = useDocuments()
  const activeCount = (documents ?? []).filter((d) => d.status !== 'ARCHIVED').length

  return (
    <div className="min-h-full bg-background selection:bg-primary/10">
      <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-page-fade-in">
        <PageHeader
          title="Documents"
          count={isLoading ? 0 : activeCount}
          subtitle="All documents across your clients and workspace."
        />

        <DocumentsTab />
      </div>
    </div>
  )
}
