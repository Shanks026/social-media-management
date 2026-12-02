import { DeliverablesTab } from '@/components/deliverables/DeliverablesTab'

/** A client's Deliverables, inside ClientProfileView. */
export default function WorkflowTab({ client }) {
  return <DeliverablesTab clientId={client.id} />
}
