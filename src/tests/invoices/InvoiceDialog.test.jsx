import React from 'react'
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// The real dialog on the real API hooks: only Supabase, auth, the plan and the
// preview are replaced.
vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => {
  const auth = { user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid', userRole: 'owner', userPermissions: null }
  return { useAuth: () => auth }
})

vi.mock('@/api/useSubscription', () => ({
  useSubscription: () => ({ data: { campaigns: true, agency_name: 'Agency' } }),
  subscriptionKeys: { all: ['subscription'] },
}))

// The preview shows the category, so a test can see it follow the form.
vi.mock('@/components/HTMLInvoicePreview', () => ({
  default: ({ invoice }) => React.createElement('div', { 'data-testid': 'preview' }, invoice.category || 'no category'),
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { InvoiceDialog } from '@/components/invoices/InvoiceDialog'

const CLIENTS = [
  { id: 'client-a', name: 'Acme', logo_url: null, is_internal: false },
  { id: 'client-b', name: 'Globex', logo_url: null, is_internal: false },
]

const invoiceRow = (fields) => ({
  id: 'inv-1',
  invoice_number: 'INV-2026-007',
  status: 'DRAFT',
  client_id: 'client-a',
  issue_date: '2026-07-01',
  due_date: '2026-07-31',
  category: 'retainer',
  payment_terms: 'Net 30',
  notes: '',
  campaign_id: null,
  campaign: null,
  client: { id: 'client-a', name: 'Acme' },
  ...fields,
})

// The workspace's income finance categories (#304): invoices store the Key.
const financeCategory = (key, label, position, anchor = 'income') => ({
  id: key, vocabulary: 'finance_category', key, label, color: null, anchor, position,
  is_archived: false, is_system: false, confidential_by_default: false,
})
const FINANCE_CATEGORIES = [
  financeCategory('retainer', 'Retainer', 0),
  financeCategory('project_fee', 'Project Fee', 1),
  financeCategory('ad_management', 'Ad Management', 2),
  financeCategory('other_income', 'Other', 3),
  financeCategory('other_expense', 'Other', 0, 'expense'),
]
const ITEMS = [{ id: 'it-1', description: 'Monthly retainer', quantity: 1, unit_price: 5000 }]

beforeAll(shimRadix)

beforeEach(() => {
  sb.reset()
  vi.clearAllMocks()
  sb.answer('auth.getUser', { data: { user: { id: 'owner-uid' } }, error: null })
  sb.answer('agency_members', 'select', { data: [{ agency_user_id: 'owner-uid', is_active: true }], error: null })
  sb.answer('clients', 'select', { data: CLIENTS, error: null })
  sb.answer('vocabulary_values', 'select', { data: FINANCE_CATEGORIES, error: null })
  sb.answer('agency_usage', 'select', { data: { next_invoice_number: 7 }, error: null })
  sb.answer('campaigns', 'select', { data: [{ id: 'camp-1', name: 'Spring launch' }], error: null })
  sb.answer('rpc.create_invoice', { data: { id: 'inv-new' }, error: null })
  sb.answer('invoices', 'update', { data: { id: 'inv-1', client: { name: 'Acme' } }, error: null })
  sb.answer('invoice_items', 'select', { data: ITEMS, error: null })
})

function openDialog(props) {
  const Wrapper = createWrapper()
  return render(
    <MemoryRouter>
      <Wrapper>
        <InvoiceDialog open onOpenChange={vi.fn()} {...props} />
      </Wrapper>
    </MemoryRouter>,
  )
}

function editInvoice(fields) {
  sb.answer('invoices', 'select', { data: invoiceRow(fields), error: null })
  return openDialog({ invoiceId: 'inv-1' })
}

async function pick(name, option) {
  await userEvent.click(screen.getByRole('combobox', { name }))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

// Next month's 15th, always after today's issue date.
async function pickDueDate() {
  await userEvent.click(screen.getByRole('button', { name: 'Due date' }))
  await userEvent.click(await screen.findByRole('button', { name: /next month/i }))
  await userEvent.click(screen.getAllByRole('button', { name: /15th/ })[0])
}

const saveDraft = () => screen.getByRole('button', { name: 'Save as Draft' })
const saveChanges = () => screen.getByRole('button', { name: 'Save Changes' })
const updatePayload = () => sb.writes('invoices', 'update')[0]?.args[0]

describe('InvoiceDialog: create', () => {
  it('needs a category before it saves, then creates the draft', async () => {
    openDialog({ preselectedClientId: 'client-a' })
    await screen.findByText('INV-2026-007')

    await userEvent.type(screen.getByLabelText('Item 1 description'), 'Logo design')
    await userEvent.type(screen.getByLabelText('Item 1 unit price'), '1200')
    await pickDueDate()
    expect(saveDraft()).toBeDisabled()

    await pick('Category', 'Project Fee')
    await waitFor(() => expect(saveDraft()).toBeEnabled())
    await userEvent.click(saveDraft())

    // The draft is created in one create_invoice call (number, invoice, items).
    await waitFor(() => expect(sb.rpcs('create_invoice')).toHaveLength(1))
    const { p_invoice, p_items } = sb.rpcs('create_invoice')[0].args
    expect(p_invoice).toMatchObject({
      client_id: 'client-a',
      category: 'project_fee',
      campaign_id: null,
    })
    expect(p_items).toEqual([
      expect.objectContaining({ description: 'Logo design', quantity: 1, unit_price: 1200 }),
    ])
  })

  it('starts the first row from a prefill', async () => {
    openDialog({ preselectedClientId: 'client-a', prefill: { category: 'retainer', amount: '900' } })

    await waitFor(() => expect(screen.getByLabelText('Item 1 description')).toHaveValue('Retainer'))
    expect(screen.getByLabelText('Item 1 unit price')).toHaveValue(900)
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Retainer')
  })
})

describe('InvoiceDialog: edit', () => {
  it('loads calendar dates without a day shift', async () => {
    editInvoice()
    expect(await screen.findByRole('button', { name: 'Issue date' })).toHaveTextContent('Jul 1, 2026')
    expect(screen.getByRole('button', { name: 'Due date' })).toHaveTextContent('Jul 31, 2026')
  })

  it('saves a campaign change on a Draft', async () => {
    editInvoice()
    await screen.findByText('INV-2026-007')

    await pick('Campaign', 'Spring launch')
    await userEvent.click(saveChanges())

    await waitFor(() => expect(updatePayload()).toBeDefined())
    expect(updatePayload()).toMatchObject({ campaign_id: 'camp-1', client_id: 'client-a' })
  })

  it('clears the campaign when the client changes', async () => {
    editInvoice({ campaign_id: 'camp-1', campaign: { id: 'camp-1', name: 'Spring launch' } })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Campaign' })).toHaveTextContent('Spring launch'))

    await pick('Client', /Globex/)
    await userEvent.click(saveChanges())

    await waitFor(() => expect(updatePayload()).toBeDefined())
    expect(updatePayload()).toMatchObject({ client_id: 'client-b', campaign_id: null })
  })

  it('still shows a linked campaign that is no longer active', async () => {
    editInvoice({ campaign_id: 'camp-old', campaign: { id: 'camp-old', name: 'Winter sale' } })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Campaign' })).toHaveTextContent('Winter sale'),
    )
  })

  it('updates the preview when the category changes', async () => {
    editInvoice()
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('retainer'))

    await pick('Category', 'Ad Management')

    expect(screen.getByTestId('preview')).toHaveTextContent('ad_management')
  })

  it('locks client and line items once Sent, and saves a category-only change', async () => {
    editInvoice({ status: 'SENT' })
    await screen.findByText(/locked after sending/)

    expect(screen.getByRole('combobox', { name: 'Client' })).toBeDisabled()
    expect(screen.getByLabelText('Item 1 description')).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: 'Add Item' })).not.toBeInTheDocument()
    expect(saveChanges()).toBeDisabled()

    await pick('Category', 'Project Fee')
    await waitFor(() => expect(saveChanges()).toBeEnabled())
    await userEvent.click(saveChanges())

    await waitFor(() => expect(updatePayload()).toBeDefined())
    expect(updatePayload()).toMatchObject({ category: 'project_fee' })
    expect(updatePayload()).not.toHaveProperty('client_id')
    expect(sb.writes('invoice_items', 'delete')).toHaveLength(0)
  })

  it.each(['VOID', 'PAID'])('opens a %s invoice read-only', async (status) => {
    editInvoice({ status })

    expect((await within(screen.getByRole('dialog')).findAllByText(status === 'VOID' ? 'Void' : 'Paid')).length).toBeGreaterThan(0)
    expect(screen.getByText('View Invoice')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument()
    expect(screen.getByText('Close', { selector: 'button' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeDisabled()
  })
})
