import { Suspense, useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { RouteFallback } from '@/components/misc/RouteFallback'
import { useHeader } from '@/components/misc/header-context'
import { PageHeader } from '@/components/ui/page-header'
import { PageTabs } from '@/components/ui/page-tabs'

const FINANCE_TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'invoices', label: 'Invoices' },
  { value: 'ledger', label: 'Ledger' },
  { value: 'subscriptions', label: 'Subscriptions' },
]

export default function FinanceLayout() {
  const { setHeader } = useHeader()
  const location = useLocation()
  const navigate = useNavigate()

  // Dynamic Breadcrumb Logic
  useEffect(() => {
    const path = location.pathname.split('/').pop()
    const label = path.charAt(0).toUpperCase() + path.slice(1) // 'overview' -> 'Overview'

    setHeader({
      title: 'Finance Hub',
      breadcrumbs: [
        { label: 'Finance', href: '/finance/overview' },
        { label: label },
      ],
    })
  }, [setHeader, location])

  const segment = location.pathname.split('/').filter(Boolean)[1]
  const activeTab = FINANCE_TABS.some((t) => t.value === segment)
    ? segment
    : 'overview'

  // The page title and the section tabs live here; each tab renders its own toolbar.
  return (
    <div className="h-full overflow-y-auto px-6 pt-6 pb-16 max-w-[1400px] mx-auto animate-in fade-in duration-700">
      <div className="space-y-4">
        <PageHeader
          title="Finance"
          subtitle="Invoices, expenses and cash flow for your agency."
        />
        <PageTabs
          tabs={FINANCE_TABS}
          value={activeTab}
          onValueChange={(value) => navigate(`/finance/${value}`)}
        />
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  )
}
