import { useEffect } from 'react'
import {
  useSearchParams,
  useNavigate,
  } from 'react-router-dom'
import { toast } from 'sonner'
import { LayoutGrid, Lock, Plus, TableProperties } from 'lucide-react'

import { useClientsWithPipeline } from '@/api/clients'
import { getUrgencyStatus } from '@/lib/client-helpers'
import { isNeedsAttention } from '@/lib/domain/clientStatus'
import { useHeader } from '@/components/misc/header-context'
import { useSubscription } from '../../api/useSubscription'
import { usePermissions } from '@/api/usePermissions'
import { useCustomFieldColumns } from '@/hooks/useCustomFieldColumns'
import { AddColumnButton } from '@/components/customFields/AddColumnButton'
import { customFieldTableColumns } from '@/components/customFields/customFieldTableColumns'

import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { Toolbar } from '@/components/ui/toolbar'
import { Filters } from '@/components/ui/filters'
import { useVocabularies } from '@/api/vocabularies'
import { cn } from '@/lib/utils'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  EmptyMedia,
} from '@/components/ui/empty'

// CreateClient import removed as it's now a dedicated page
import ClientCard from './ClientCard'
import { ClientCardSkeleton } from './ClientCardSkeleton'
import ClientsTable from './ClientsTable'
import {
  SearchBar,
  UrgencyFilter,
  StatusFilter,
} from './ClientFilters'

export default function Clients() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { setHeader } = useHeader()

  const { data: subscription, isLoading: isSubLoading } = useSubscription()
  const { canCreateClients, isAdmin } = usePermissions()
  // Custom field columns (#323): each person picks their own; Client writes
  // are Owner/Admin, so they edit values in the cells on a Plan with them.
  const customColumns = useCustomFieldColumns('client')
  const canEditCustomFields = isAdmin && !!subscription?.custom_fields
  const extraColumns = customFieldTableColumns({
    fields: customColumns.shownFields,
    recordType: 'client',
    writable: canEditCustomFields,
  })

  useEffect(() => {
    setHeader({
      title: 'Clients',
      breadcrumbs: [{ label: 'Clients', href: '/clients' }],
      actions: null,
    })
  }, [setHeader])

  // state for CreateClient modal removed

  const search = searchParams.get('q') || ''
  const urgency = searchParams.get('urgency') || 'all'
  const industry = searchParams.get('industry') || 'all'
  const tier = searchParams.get('tier') || 'all'
  const status = searchParams.get('status') || 'ACTIVE'
  // Table is the default; the card grid is the other view, kept in the URL.
  const view = searchParams.get('view') === 'card' ? 'card' : 'table'

  // Refactored to navigate to the dedicated page
  const handleCreateClick = () => {
    if (subscription?.is_client_limit_reached) {
      toast.error(`Plan limit reached. Please upgrade to add more.`)
      return
    }
    navigate('/clients/create')
  }

  const updateParams = (key, value) => {
    const newParams = new URLSearchParams(searchParams)
    if (value === 'all' || value === '') {
      newParams.delete(key)
    } else {
      newParams.set(key, value)
    }
    setSearchParams(newParams, { replace: true })
  }

  const isFilterActive =
    search !== '' ||
    urgency !== 'all' ||
    industry !== 'all' ||
    tier !== 'all' ||
    status !== 'ACTIVE'
  const resetFilters = () => setSearchParams(view === 'card' ? { view: 'card' } : {})

  // Filter options: every industry and tier of the workspace, archived ones
  // too (old Clients still hold them); the Internal client isn't listed here.
  const { data: vocabularies } = useVocabularies()
  const filterOptions = (name) =>
    (vocabularies?.values(name) ?? [])
      .filter((v) => v.key !== 'internal')
      .map((v) => ({ value: v.key, label: v.label }))

  const { data, isLoading } = useClientsWithPipeline({
    search,
    industry,
    tier,
    urgency: 'all',
    status,
  })

  const allClients = data?.clients || []

  // 1. Calculate counts for ALL urgency buckets based on the current set of clients (matched by search/industry/tier)
  const counts = {
    all: allClients.length,
    urgent: 0,
    upcoming: 0,
    idle: 0,
  }

  allClients.forEach((client) => {
    const health = getUrgencyStatus(client.pipeline?.next_post_at)
    if (!health) {
      counts.idle++
    } else if (isNeedsAttention(health.key)) {
      counts.urgent++
    } else if (health.key === 'WARNING') {
      counts.upcoming++
    }
  })

  // 2. Filter the displayed clients based on the selected urgency tab
  const clients = allClients.filter((client) => {
    if (urgency === 'all') return true
    const health = getUrgencyStatus(client.pipeline?.next_post_at)
    if (urgency === 'urgent')
      return isNeedsAttention(health?.key)
    if (urgency === 'upcoming') return health?.key === 'WARNING'
    if (urgency === 'idle') return !health
    return true
  })

  const sortedClients = [...clients].sort((a, b) => {
    if (a.is_internal && !b.is_internal) return -1
    if (!a.is_internal && b.is_internal) return 1
    return new Date(b.created_at || 0) - new Date(a.created_at || 0)
  })

  const realClientCount = clients.filter((c) => !c.is_internal).length

  function handleOpenClient(client) {
    if (client.is_internal) {
      // The Internal client's realm lives under its own base path
      navigate('/myorganization/overview')
    } else {
      navigate(`/clients/${client.id}/overview`)
    }
  }

  return (
    <div className="min-h-full bg-background selection:bg-primary/10">
      <div className="px-6 pt-6 pb-16 space-y-4 max-w-[1400px] mx-auto animate-page-fade-in">
        <PageHeader
          title="Clients"
          count={realClientCount}
          subtitle="Manage your active partnerships and social pipelines."
        >
          {canCreateClients && (
            <Button
              size="sm"
              onClick={handleCreateClick}
              disabled={isSubLoading}
              className={cn(
                'gap-1.5',
                subscription?.is_client_limit_reached &&
                  'bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border text-xs',
              )}
            >
              {subscription?.is_client_limit_reached ? (
                <>
                  <Lock className="size-3.5" />
                  <span>Limit Reached</span>
                </>
              ) : (
                <>
                  <Plus className="size-3.5" />
                  <span>Create Client</span>
                </>
              )}
            </Button>
          )}
        </PageHeader>

        <UrgencyFilter
          activeValue={urgency}
          onSelect={(v) => updateParams('urgency', v)}
          counts={counts}
        />

        {/* --- THE TOOLBAR: search, status, one Filter button --- */}
        <Toolbar>
          <SearchBar value={search} onChange={(v) => updateParams('q', v)} />
          <StatusFilter value={status} onValueChange={(v) => updateParams('status', v)} />
          <Filters
            filters={[
              {
                id: 'industry',
                label: 'Industry',
                type: 'select',
                value: industry,
                onChange: (v) => updateParams('industry', v),
                options: [
                  { value: 'all', label: 'All industries' },
                  ...filterOptions('industry'),
                ],
              },
              {
                id: 'tier',
                label: 'Tier',
                type: 'select',
                value: tier,
                onChange: (v) => updateParams('tier', v),
                options: [
                  { value: 'all', label: 'All tiers' },
                  ...filterOptions('client_tier'),
                ],
              },
            ]}
          />
          <div className="ml-auto flex items-center gap-2">
          {view === 'table' && (
            <AddColumnButton recordType="client" columns={customColumns} canDefine={canEditCustomFields} defineLocked={isAdmin && !canEditCustomFields} />
          )}
          <div className="flex items-center overflow-hidden rounded-md border bg-background">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Table view"
              onClick={() => updateParams('view', '')}
              className={cn('h-8 w-8 rounded-none', view === 'table' && 'bg-muted')}
            >
              <TableProperties className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Card view"
              onClick={() => updateParams('view', 'card')}
              className={cn('h-8 w-8 rounded-none', view === 'card' && 'bg-muted')}
            >
              <LayoutGrid className="size-3.5" />
            </Button>
          </div>
          </div>
        </Toolbar>

        {/* --- THE CLIENTS TABLE --- */}
        {!isLoading && sortedClients.length === 0 ? (
          <Empty>
            <EmptyContent>
              <EmptyMedia>
                {isFilterActive ? '🔍' : '🤝'}
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>
                  {isFilterActive
                    ? 'No clients match your criteria'
                    : 'Ready to scale your agency?'}
                </EmptyTitle>
                <EmptyDescription>
                  {isFilterActive
                    ? 'Adjust your filters or search terms to find specific client profiles.'
                    : 'Onboard your first partner to start managing their content strategy and workflow.'}
                </EmptyDescription>
              </EmptyHeader>
              {isFilterActive ? (
                <Button
                  variant="link"
                  onClick={resetFilters}
                  className="text-primary font-medium"
                >
                  Clear all filters
                </Button>
              ) : (
                canCreateClients && (
                  <Button
                    onClick={handleCreateClick}
                    variant="outline"
                    size="sm"
                    disabled={
                      isSubLoading || subscription?.is_client_limit_reached
                    }
                  >
                    <Plus className="size-4 mr-2" />
                    Onboard Your First Client
                  </Button>
                )
              )}
            </EmptyContent>
          </Empty>
        ) : view === 'card' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {isLoading
              ? Array.from({ length: 6 }).map((_, i) => <ClientCardSkeleton key={i} />)
              : sortedClients.map((client) => (
                  <ClientCard key={client.id} client={client} onOpen={handleOpenClient} />
                ))}
          </div>
        ) : (
          <ClientsTable clients={sortedClients} isLoading={isLoading} onOpen={handleOpenClient} extraColumns={extraColumns} />
        )}
      </div>

      {/* --- MODALS --- */}
      {/* CreateClient modal removed */}
    </div>
  )
}
