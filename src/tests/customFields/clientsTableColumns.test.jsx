import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #323 (spec #317): on the Clients table, "+ Add column" shows Custom fields
// as columns, a choice each person keeps in their browser. Owners and Admins
// edit values in the cells (Client writes are theirs) and can make a new
// field there; a Member reads them.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }),
}))
const auth = { user: { id: 'owner-1' }, workspaceUserId: 'owner-1', userRole: 'owner', userPermissions: null }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
const plan = { agency_name: 'Northwind', is_client_limit_reached: false, custom_fields: true }
vi.mock('@/api/useSubscription', () => ({
  useSubscription: () => ({ data: plan, isSuccess: true }),
  subscriptionKeys: { all: ['subscription'] },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { HeaderProvider } from '@/components/misc/header-context'
import Clients from '@/pages/clients/Clients'

const field = (key, label, type, position, extra = {}) => ({
  id: `client:${key}`, record_type: 'client', key, label, type, description: null, position, is_archived: false, options: [], ...extra,
})

const FIELDS = [
  field('contract_value', 'Contract value', 'money', 0),
  field('renewal_date', 'Renewal date', 'date', 1),
  field('old_id', 'Old id', 'text', 2, { is_archived: true }),
  { ...field('budget', 'Budget', 'money', 0), record_type: 'prospect', id: 'prospect:budget' },
]

const CLIENT = {
  id: 'c1', name: 'Acme Dental', status: 'ACTIVE', client_type: null, logo_url: null,
  tier: 'basic', industry: null, is_internal: false, platforms: [], created_at: '2026-11-01T00:00:00Z',
  drafts: 0, pending: 0, revisions: 0, approved: 0, scheduled: 0, next_scheduled: null,
  custom_fields: { contract_value: 1250000 },
}

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  localStorage.clear()
  Object.assign(auth, { user: { id: 'owner-1' }, userRole: 'owner' })
  plan.custom_fields = true
  sb.answer('vocabulary_values', 'select', { data: [], error: null })
  sb.answer('custom_field_definitions', 'select', { data: FIELDS, error: null })
  sb.answer('rpc', 'get_clients_with_pipeline', { data: { clients: [CLIENT], counts: {} }, error: null })
  sb.answer('posts', 'select', { data: [], error: null })
  sb.answer('campaigns', 'select', { data: [], error: null })
  sb.answer('tasks', 'select', { data: [], error: null })
})

function renderClients() {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <HeaderProvider>
        <MemoryRouter initialEntries={['/clients']}>
          <Routes>
            <Route path="/clients" element={<Clients />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </HeaderProvider>
    </Wrapper>,
  )
}

const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent)
const setCalls = () => sb.rpcs('set_custom_field').map((c) => c.args)

async function addColumn(label) {
  await userEvent.click(await screen.findByRole('button', { name: 'Add column' }))
  await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: label }))
  await userEvent.keyboard('{Escape}')
}

describe('Custom field columns on the Clients table', () => {
  it('offers the active Client fields and shows a picked one as a column', async () => {
    renderClients()
    await screen.findByText('Acme Dental')
    expect(headers()).not.toContain('Contract value')
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }))
    const offered = (await screen.findAllByRole('menuitemcheckbox')).map((o) => o.textContent)
    expect(offered).toEqual(['Contract value', 'Renewal date'])
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Contract value' }))
    await userEvent.keyboard('{Escape}')
    expect(headers()).toContain('Contract value')
    const row = screen.getByText('Acme Dental').closest('tr')
    expect(within(row).getByText('₹12,50,000')).toBeInTheDocument()
  })

  it('remembers the choice for this person', async () => {
    const first = renderClients()
    await screen.findByText('Acme Dental')
    await addColumn('Renewal date')
    first.unmount()
    renderClients()
    await screen.findByText('Acme Dental')
    expect(await screen.findByRole('columnheader', { name: /Renewal date/ })).toBeInTheDocument()
  })

  it('edits a value in its cell without opening the Client', async () => {
    renderClients()
    await screen.findByText('Acme Dental')
    await addColumn('Renewal date')
    const row = screen.getByText('Acme Dental').closest('tr')
    await userEvent.click(within(row).getByRole('button', { name: 'Edit Renewal date' }))
    const input = within(screen.getByText('Acme Dental').closest('tr')).getByLabelText('Renewal date')
    await userEvent.type(input, '2027-03-31{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'client', p_record_id: 'c1', p_key: 'renewal_date', p_value: '2027-03-31' }])
    expect(screen.queryByTestId('where')).toBeNull()
  })

  it('makes a new field from the menu', async () => {
    renderClients()
    await screen.findByText('Acme Dental')
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'New field' }))
    expect(await screen.findByRole('dialog', { name: 'New Client field' })).toBeInTheDocument()
  })

  it('shows a Member the values read-only, with no new field', async () => {
    Object.assign(auth, { user: { id: 'member-1' }, userRole: 'member' })
    renderClients()
    await screen.findByText('Acme Dental')
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }))
    expect(screen.queryByRole('menuitem', { name: 'New field' })).toBeNull()
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Contract value' }))
    await userEvent.keyboard('{Escape}')
    const row = screen.getByText('Acme Dental').closest('tr')
    expect(within(row).getByText('₹12,50,000')).toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: /Edit Contract value/ })).toBeNull()
  })

  it('shows "New field" locked to an Owner whose Plan lacks Custom fields', async () => {
    plan.custom_fields = false
    renderClients()
    await screen.findByText('Acme Dental')
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }))
    const item = await screen.findByRole('menuitem', { name: /New field/ })
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(within(item).getByText('Velocity & Quantum', { exact: false })).toBeInTheDocument()
  })

  it('keeps the button to the table view', async () => {
    renderClients()
    await screen.findByText('Acme Dental')
    await userEvent.click(screen.getByRole('button', { name: 'Card view' }))
    expect(screen.queryByRole('button', { name: 'Add column' })).toBeNull()
  })
})
