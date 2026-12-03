import { Navigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'

import { usePermissions } from '@/api/usePermissions'
import { clientSections, legacyTabToSection } from '@/lib/clientRealm'
import ContentCalendar from '@/pages/calendar/ContentCalendar'
import DocumentsTab from '@/components/documents/DocumentsTab'
import { CampaignTab } from '@/components/campaigns/CampaignTab'
import { ProposalTab } from '@/components/proposals/ProposalTab'
import TasksTab from '@/components/tasks/TasksTab'
import { ClientBillingTab } from '../ClientBillingTab'
import ManagementTab from '../clientSections/ManagementTab'
import OverviewTab from '../clientSections/OverviewTab'
import WorkflowTab from '../clientSections/WorkflowTab'

// One existing, Client-scoped module per section.
const SECTION_PAGES = {
  overview: ({ client }) => <OverviewTab client={client} />,
  deliverables: ({ client }) => <WorkflowTab client={client} />,
  tasks: ({ client }) => <TasksTab clientId={client.id} />,
  campaigns: ({ client }) => <CampaignTab clientId={client.id} />,
  billing: ({ client }) => <ClientBillingTab clientId={client.id} client={client} />,
  proposals: ({ client }) => <ProposalTab clientId={client.id} />,
  documents: ({ client }) => <DocumentsTab clientId={client.id} />,
  calendar: ({ client }) => <ContentCalendar clientId={client.id} hideHeader={true} />,
  settings: ({ client }) => <ManagementTab client={client} />,
}

/** `/clients/:clientId` redirects to a section; an old `?tab=` picks which. */
export function ClientRealmIndex() {
  const { clientId } = useParams()
  const [searchParams] = useSearchParams()
  const section = legacyTabToSection(searchParams.get('tab'))
  return <Navigate to={`/clients/${clientId}/${section}`} replace />
}

/** `/clients/:clientId/:section`. A hidden or unknown section lands on Overview. */
export default function ClientSectionPage() {
  const { clientId, section } = useParams()
  const { client } = useOutletContext()
  const permissions = usePermissions()

  const visible = clientSections(client, permissions).flatMap((g) => g.sections)
  if (!visible.some((s) => s.value === section)) {
    return <Navigate to={`/clients/${clientId}/overview`} replace />
  }

  const Page = SECTION_PAGES[section]
  return (
    <div key={section} className="animate-in fade-in duration-300">
      <Page client={client} />
    </div>
  )
}
