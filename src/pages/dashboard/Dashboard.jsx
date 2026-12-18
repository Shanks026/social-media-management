import { useEffect } from 'react'
import { format } from 'date-fns'
import { useHeader } from '@/components/misc/header-context'
import { PageHeader } from '@/components/ui/page-header'
import SetupChecklistCard from '@/components/onboarding/SetupChecklistCard'
import { useAuth } from '@/context/AuthContext'
import { usePermissions } from '@/api/usePermissions'
import { useSubscription } from '@/api/useSubscription'
import { AdminStats, MemberStats } from './DashboardStats'
import { AdminAttention, MemberAttention } from './NeedsAttention'
import ClientsTable from './ClientsTable'
import MoneyChart from './MoneyChart'
import MyDeliverables from './MyDeliverables'
import PlanNotice from './PlanNotice'
import ThisWeek from './ThisWeek'
import UnpaidInvoices from './UnpaidInvoices'

function greeting(hour) {
  if (hour < 12) return 'Good morning'
  return hour < 17 ? 'Good afternoon' : 'Good evening'
}

/**
 * What needs the person today, then how the agency is doing. Owner and Admin
 * see the whole workspace with its money; a Member sees their own work (they
 * can't read finance, proposals or prospects). Plan warnings are the Owner's.
 */
export default function Dashboard() {
  const { setHeader } = useHeader()
  const { user } = useAuth()
  const { data: sub } = useSubscription()
  const { isAdmin, canBilling } = usePermissions()

  useEffect(() => {
    setHeader({ breadcrumbs: [{ label: 'Dashboard' }], actions: null })
  }, [setHeader])

  const now = new Date()
  const hello = greeting(now.getHours())
  const firstName = user?.user_metadata?.full_name?.split(' ')[0]

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-4 pt-6 pb-20 sm:px-6 lg:px-8">
      <PageHeader title={firstName ? `${hello}, ${firstName}` : hello}>
        <p className="text-[13px] text-muted-foreground">{format(now, 'EEEE, d MMMM')}</p>
      </PageHeader>

      {canBilling && <PlanNotice sub={sub} />}

      {/* Outstanding onboarding steps: nothing once they're done or dismissed. */}
      <SetupChecklistCard />

      {isAdmin ? <AdminStats /> : <MemberStats />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {isAdmin ? <AdminAttention className="lg:col-span-2" /> : <MemberAttention className="lg:col-span-2" />}
        <ThisWeek />
      </div>

      {isAdmin ? <ClientsTable /> : <MyDeliverables />}

      {isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <MoneyChart className="lg:col-span-2" />
          <UnpaidInvoices />
        </div>
      )}
    </div>
  )
}
