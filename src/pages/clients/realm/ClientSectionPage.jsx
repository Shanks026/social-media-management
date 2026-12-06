import { Navigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'

import { usePermissions } from '@/api/usePermissions'
import { clientSections, legacyTabToSection } from '@/lib/clientRealm'
import ContentCalendar from '@/pages/calendar/ContentCalendar'
import DocumentsTab from '@/components/documents/DocumentsTab'
import { CampaignTab } from '@/components/campaigns/CampaignTab'
import { ProposalTab } from '@/components/proposals/ProposalTab'
import TasksTab from '@/components/tasks/TasksTab'
import { ClientBillingTab } from '../ClientBillingTab'
import ClientMetricsRow from '../ClientMetricsRow'
import ManagementTab from '../clientSections/ManagementTab'
import OverviewTab from '../clientSections/OverviewTab'
import WorkflowTab from '../clientSections/WorkflowTab'
// PROTOTYPE (throwaway, branch prototype/custom-fields)
import PrototypeSwitcher, { useVariant } from '@/components/misc/PrototypeSwitcher'
import { CLIENT_VARIANTS, ClientFieldsPrototype, ProtoStatePanel } from '../prototype-custom-fields/ClientFieldsVariants'

function OverviewPrototype({ client }) {
  const variant = useVariant(CLIENT_VARIANTS.map((v) => v.key))
  return (
    <>
      <ClientFieldsPrototype client={client} variant={variant} />
      <PrototypeSwitcher variants={CLIENT_VARIANTS} />
      <ProtoStatePanel recordId={client.id} />
    </>
  )
}

// Title, one-line subtitle and the existing Client-scoped module per section.
const SECTION_PAGES = {
  overview: {
    title: 'Overview',
    subtitle: 'Where this client stands at a glance.',
    metrics: true,
    render: ({ client }) => (import.meta.env.PROD ? <OverviewTab client={client} /> : <OverviewPrototype client={client} />),
  },
  deliverables: {
    title: 'Deliverables',
    subtitle: 'Posts and assets moving through review for this client.',
    render: ({ client }) => <WorkflowTab client={client} />,
  },
  tasks: {
    title: 'Tasks',
    subtitle: 'Work to do for this client.',
    render: ({ client }) => <TasksTab clientId={client.id} />,
  },
  campaigns: {
    title: 'Campaigns',
    subtitle: 'Campaigns running for this client.',
    render: ({ client }) => <CampaignTab clientId={client.id} />,
  },
  billing: {
    title: 'Billing',
    subtitle: 'Invoices and payments for this client.',
    render: ({ client }) => <ClientBillingTab clientId={client.id} client={client} />,
  },
  proposals: {
    title: 'Proposals',
    subtitle: 'Proposals sent to this client.',
    render: ({ client }) => <ProposalTab clientId={client.id} />,
  },
  documents: {
    title: 'Documents',
    subtitle: 'Files and agreements kept for this client.',
    render: ({ client }) => <DocumentsTab clientId={client.id} />,
  },
  calendar: {
    title: 'Calendar',
    subtitle: 'Scheduled posts for this client.',
    render: ({ client }) => <ContentCalendar clientId={client.id} hideHeader={true} />,
  },
  settings: {
    title: 'Settings',
    subtitle: 'Profile and account details for this client.',
    render: ({ client }) => <ManagementTab client={client} />,
  },
}

/** `/clients/:clientId` redirects to a section; an old `?tab=` picks which. */
export function ClientRealmIndex() {
  const { basePath } = useOutletContext()
  const [searchParams] = useSearchParams()
  const section = legacyTabToSection(searchParams.get('tab'))
  return <Navigate to={`${basePath}/${section}`} replace />
}

/** A realm section. A hidden or unknown section lands on Overview. */
export default function ClientSectionPage() {
  const { section } = useParams()
  const { client, basePath } = useOutletContext()
  const permissions = usePermissions()

  const visible = clientSections(client, permissions).flatMap((g) => g.sections)
  const page = SECTION_PAGES[section]
  if (!page || !visible.some((s) => s.value === section)) {
    return <Navigate to={`${basePath}/overview`} replace />
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{page.title}</h1>
        <p className="text-sm text-muted-foreground">{page.subtitle}</p>
        {page.metrics && <ClientMetricsRow client={client} section="financials" className="pt-1" />}
      </div>
      <div key={section} className="animate-in fade-in duration-300">
        {page.render({ client })}
      </div>
    </div>
  )
}
