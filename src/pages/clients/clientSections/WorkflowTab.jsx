import { DeliverablesTab } from '@/components/deliverables/DeliverablesTab'

/** A client's Deliverables, in the Client realm's Deliverables section. */
export default function WorkflowTab({ client }) {
  return <DeliverablesTab clientId={client.id} />
}
