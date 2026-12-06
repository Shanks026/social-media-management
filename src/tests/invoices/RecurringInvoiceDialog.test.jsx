import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// The real dialog on the real API hooks: only Supabase and auth are replaced.
vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => {
  const auth = { user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid', userRole: 'owner', userPermissions: null }
  return { useAuth: () => auth }
})

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { RecurringInvoiceDialog } from '@/pages/finance/RecurringInvoiceDialog'

const TEMPLATE = {
  id: 'rec-1',
  client_id: 'client-a',
  amount: 25000,
  category: 'retainer',
  description: 'Monthly social media management',
  billing_cycle: 'MONTHLY',
  next_invoice_date: '2026-08-01',
  payment_terms: 'Net 15',
  notes: 'Thanks',
  is_active: true,
}

beforeAll(shimRadix)

beforeEach(() => {
  sb.reset()
  vi.clearAllMocks()
  sb.answer('auth.getUser', { data: { user: { id: 'owner-uid' } }, error: null })
  sb.answer('agency_members', 'select', { data: [{ agency_user_id: 'owner-uid', is_active: true }], error: null })
  sb.answer('clients', 'select', {
    data: [{ id: 'client-a', name: 'Acme', logo_url: null, is_internal: false }],
    error: null,
  })
  sb.answer('recurring_invoices', 'insert', { data: { id: 'rec-new' }, error: null })
  sb.answer('recurring_invoices', 'update', { data: TEMPLATE, error: null })
})

function openDialog(props) {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <RecurringInvoiceDialog open onOpenChange={vi.fn()} {...props} />
    </Wrapper>,
  )
}

async function pick(name, option) {
  await userEvent.click(screen.getByRole('combobox', { name }))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

const save = () => screen.getByRole('button', { name: 'Save Template' })

describe('RecurringInvoiceDialog', () => {
  it('creates a template with the same payload as before', async () => {
    openDialog({ preselectedClientId: 'client-a' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Client' })).toHaveTextContent('Acme'))

    await userEvent.type(screen.getByLabelText('Line item description'), '  Monthly retainer  ')
    await userEvent.type(screen.getByLabelText('Amount'), '15000')
    await pick('Billing cycle', 'Quarterly')
    await pick('Payment terms', 'Net 30')
    await waitFor(() => expect(save()).toBeEnabled())
    await userEvent.click(save())

    await waitFor(() => expect(sb.writes('recurring_invoices', 'insert')).toHaveLength(1))
    expect(sb.writes('recurring_invoices', 'insert')[0].args[0]).toEqual({
      user_id: 'owner-uid',
      client_id: 'client-a',
      amount: 15000,
      category: 'other_income',
      description: 'Monthly retainer',
      billing_cycle: 'QUARTERLY',
      next_invoice_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      payment_terms: 'Net 30',
      notes: null,
      is_active: true,
    })
  })

  it('needs a description and an amount', async () => {
    openDialog({ preselectedClientId: 'client-a' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Client' })).toHaveTextContent('Acme'))

    await userEvent.type(screen.getByLabelText('Line item description'), 'Retainer')
    expect(save()).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Amount'), '0')
    expect(save()).toBeDisabled()
  })

  it('edits a template, loading its date without a day shift', async () => {
    openDialog({ recurringInvoice: TEMPLATE })

    expect(await screen.findByRole('button', { name: 'Next invoice date' })).toHaveTextContent('Aug 1, 2026')
    expect(screen.getByRole('combobox', { name: 'Client' })).toBeDisabled()

    await userEvent.click(screen.getByRole('switch', { name: 'Active' }))
    await userEvent.click(save())

    await waitFor(() => expect(sb.writes('recurring_invoices', 'update')).toHaveLength(1))
    expect(sb.writes('recurring_invoices', 'update')[0].args[0]).toEqual({
      client_id: 'client-a',
      amount: 25000,
      category: 'retainer',
      description: 'Monthly social media management',
      billing_cycle: 'MONTHLY',
      next_invoice_date: '2026-08-01',
      payment_terms: 'Net 15',
      notes: 'Thanks',
      is_active: false,
    })
  })
})
