// Invoice status vocabulary: ADR 0006. STATUSES mirrors invoices_status_check.
import { labeler } from './labeler'

export const STATUSES = ['DRAFT', 'SENT', 'PAID', 'OVERDUE', 'VOID']

export const statusLabel = labeler({
  DRAFT: 'Draft',
  SENT: 'Sent',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  VOID: 'Void',
})

const ALL = ['client', 'issueDate', 'items', 'dueDate', 'paymentTerms', 'notes', 'category', 'campaign']
const AFTER_SENDING = ['dueDate', 'paymentTerms', 'notes', 'category', 'campaign']

/**
 * The invoice form fields that can still change at a status. A Draft is fully
 * editable; once Sent or Overdue the client, issue date and line items are
 * fixed; a Paid or Void invoice is read-only. The database enforces the same
 * list (invoice_editable_fields, #282); invoiceFieldDrift.test.js keeps them equal.
 */
export function editableFields(status) {
  if (status === 'DRAFT') return new Set(ALL)
  if (status === 'SENT' || status === 'OVERDUE') return new Set(AFTER_SENDING)
  return new Set()
}
