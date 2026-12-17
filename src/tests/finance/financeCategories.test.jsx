import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #304 (spec #301): finance categories come from the workspace's
// finance_category Vocabulary. The transaction form offers only the active
// values of the side being recorded (income or expense), in the workspace's
// order, and stores the Key; finance screens show the Label.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/context/AuthContext', () => {
  const auth = { user: { id: 'owner-1' }, workspaceUserId: 'owner-1', userRole: 'owner', userPermissions: null }
  return { useAuth: () => auth }
})
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { MemoryRouter } from 'react-router-dom'
import { AddTransactionDialog } from '@/pages/finance/AddTransactionDialog'
import LedgerTab from '@/pages/finance/LedgerTab'
import SubscriptionsTab from '@/pages/finance/SubscriptionsTab'
import InvoicesTab from '@/pages/finance/InvoicesTab'

const value = (key, label, anchor, position, extra = {}) => ({
  id: key, vocabulary: 'finance_category', key, label, color: null, anchor, position,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

const FINANCE_CATEGORIES = [
  value('ad_spend', 'Paid Media', 'expense', 1),
  value('monthly_retainer', 'Monthly Retainer', 'income', 0),
  value('old_tools', 'Old tools', 'expense', 2, { is_archived: true }),
  value('freelancers', 'Freelancers', 'expense', 0),
  value('workshops', 'Workshops', 'income', 1),
  value('other_expense', 'Other', 'expense', 3, { is_system: true }),
  value('other_income', 'Other', 'income', 2, { is_system: true }),
]

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('auth.getUser', { data: { user: { id: 'owner-1' } }, error: null })
  sb.answer('vocabulary_values', 'select', { data: FINANCE_CATEGORIES, error: null })
  sb.answer('clients', 'select', {
    data: [{ id: 'internal-1', name: 'Northwind', is_internal: true, status: 'ACTIVE' }],
    error: null,
  })
})

function openDialog(props = {}) {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <AddTransactionDialog open onOpenChange={vi.fn()} {...props} />
    </Wrapper>,
  )
}

async function categoryOptions() {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Category' }))
  const options = within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
  await userEvent.keyboard('{Escape}')
  return options
}

describe('the transaction form picks from the finance categories', () => {
  it("offers the active expense values in the workspace's order", async () => {
    openDialog()
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toBeEnabled())
    expect(await categoryOptions()).toEqual(['Freelancers', 'Paid Media', 'Other'])
  })

  it('offers the active income values when recording income', async () => {
    openDialog()
    await userEvent.click(screen.getByRole('tab', { name: /Income/ }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toBeEnabled())
    expect(await categoryOptions()).toEqual(['Monthly Retainer', 'Workshops', 'Other'])
  })

  it("shows an old transaction's archived category by its Label", async () => {
    openDialog({
      editingData: {
        id: 'tx-1', type: 'EXPENSE', amount: 12, date: '2026-11-02', client_id: null,
        campaign_id: null, category: 'old_tools', description: 'Old licence', status: 'PAID',
      },
    })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Old tools'))
  })
})

function renderScreen(element) {
  const Wrapper = createWrapper()
  return render(
    <MemoryRouter>
      <Wrapper>{element}</Wrapper>
    </MemoryRouter>,
  )
}

describe('finance screens show category Labels', () => {
  it('the ledger shows Labels, archived ones included, and searches by them', async () => {
    sb.answer('transactions', 'select', {
      data: [
        { id: 't1', type: 'EXPENSE', amount: 10, date: '2026-11-02', client_id: null, client: null,
          category: 'ad_spend', description: 'Boosts', status: 'PAID' },
        { id: 't2', type: 'EXPENSE', amount: 5, date: '2026-11-01', client_id: null, client: null,
          category: 'old_tools', description: 'Licence', status: 'PAID' },
      ],
      error: null,
    })
    renderScreen(<LedgerTab />)
    expect(await screen.findByText('Paid Media')).toBeInTheDocument()
    expect(screen.getByText('Old tools')).toBeInTheDocument()
    expect(screen.queryByText('ad_spend')).not.toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText(/search/i), 'paid med')
    await waitFor(() => expect(screen.queryByText('Licence')).not.toBeInTheDocument())
    expect(screen.getByText('Boosts')).toBeInTheDocument()
  })

  it('the Recurring expenses list shows Labels', async () => {
    sb.answer('agency_plan', 'select', { data: { plan_name: 'velocity', finance_subscriptions: true }, error: null })
    sb.answer('expenses', 'select', {
      data: [{ id: 'e1', name: 'Figma', cost: 12, billing_cycle: 'MONTHLY', next_billing_date: '2026-12-20',
        category: 'freelancers', is_active: true, assigned_client_id: null, assigned_client: null }],
      error: null,
    })
    renderScreen(<SubscriptionsTab />)
    expect((await screen.findAllByText('Figma')).length).toBeGreaterThan(0)
    expect(await screen.findByText('Freelancers')).toBeInTheDocument()
    expect(screen.queryByText('freelancers')).not.toBeInTheDocument()
  })

  it('the invoices list shows Labels', async () => {
    sb.answer('invoices', 'select', {
      data: [{ id: 'i1', invoice_number: 'INV-2026-001', status: 'DRAFT', issue_date: '2026-11-01',
        due_date: '2026-11-15', total: 100, subtotal: 100, category: 'monthly_retainer',
        client_id: 'c1', client: { id: 'c1', name: 'Acme' }, items: [] }],
      error: null,
    })
    sb.answer('recurring_invoices', 'select', { data: [], error: null })
    renderScreen(<InvoicesTab />)
    expect(await screen.findByText('INV-2026-001')).toBeInTheDocument()
    expect(await screen.findByText('Monthly Retainer')).toBeInTheDocument()
    expect(screen.queryByText('monthly_retainer')).not.toBeInTheDocument()
  })
})
