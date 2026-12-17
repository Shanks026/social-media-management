import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #320 (spec #317): a Client's Details panel beside its Overview: its
// built-in attributes, then its active Custom fields in order. An Owner or
// Admin edits a value in place, one value per save; a Member reads them.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'owner-uid', user: { id: 'owner-uid' } }),
}))
const auth = { user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid', userRole: 'owner', userPermissions: null }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
const plan = { custom_fields: true, currency: 'INR', locale: 'en-IN' }
vi.mock('@/api/useSubscription', () => ({ useSubscription: () => ({ data: plan, isLoading: false }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import ClientDetailsPanel from '@/pages/clients/clientSections/ClientDetailsPanel'

const field = (key, label, type, position, extra = {}) => ({
  id: `client:${key}`, record_type: 'client', key, label, type, description: null, position, is_archived: false, ...extra,
})

const FIELDS = [
  field('contract_value', 'Contract value', 'money', 0, { description: 'Signed contract, per year' }),
  field('renewal_date', 'Renewal date', 'date', 1),
  field('posts_per_month', 'Posts per month', 'number', 2),
  field('brand_kit', 'Brand kit received', 'checkbox', 3),
  field('guidelines', 'Brand guidelines', 'url', 4),
  field('old_id', 'Old id', 'text', 5, { is_archived: true }),
  field('brand_voice', 'Brand voice', 'single_select', 6, {
    options: [
      { id: 'o1', key: 'warm', label: 'Warm', color: 'amber', position: 0, is_archived: false },
      { id: 'o2', key: 'bold', label: 'Bold', color: 'orange', position: 1, is_archived: false },
      { id: 'o3', key: 'shy', label: 'Shy', color: 'slate', position: 2, is_archived: true },
    ],
  }),
  field('channels', 'Channels', 'multi_select', 7, {
    options: [
      { id: 'o4', key: 'organic', label: 'Organic', color: 'green', position: 0, is_archived: false },
      { id: 'o5', key: 'paid', label: 'Paid ads', color: 'blue', position: 1, is_archived: false },
    ],
  }),
]

const CLIENT = {
  id: 'c1', name: 'Acme Coffee', industry: 'food', tier: 'pro', contact_name: 'Ravi', email: 'ravi@acme.test',
  website: 'https://acme.test', is_internal: false,
  custom_fields: { contract_value: 1250000, renewal_date: '2027-03-31', old_id: 'CRM-42', brand_voice: 'shy', channels: ['organic'] },
}

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  Object.assign(auth, { user: { id: 'owner-uid' }, userRole: 'owner' })
  plan.custom_fields = true
  sb.answer('custom_field_definitions', 'select', { data: FIELDS, error: null })
  sb.answer('vocabulary_values', 'select', {
    data: [
      { id: 'i1', vocabulary: 'industry', key: 'food', label: 'Food & Beverage', color: 'orange', anchor: null, position: 0, is_archived: false, is_system: false },
      { id: 't1', vocabulary: 'client_tier', key: 'pro', label: 'Pro', color: 'violet', anchor: null, position: 0, is_archived: false, is_system: false },
    ],
    error: null,
  })
})

function renderPanel(client = CLIENT) {
  const Wrapper = createWrapper()
  return render(<Wrapper><ClientDetailsPanel client={client} /></Wrapper>)
}

const rowOf = async (label) => (await screen.findByText(label)).closest('[data-slot="attribute-row"]')
const setCalls = () => sb.rpcs('set_custom_field').map((c) => c.args)

describe("a Client's Details panel", () => {
  it('shows the built-in attributes, then the active Custom fields in order', async () => {
    renderPanel()
    expect(await within(await rowOf('Industry')).findByText('Food & Beverage')).toBeInTheDocument()
    expect(within(await rowOf('Email')).getByText('ravi@acme.test')).toBeInTheDocument()
    expect(within(await rowOf('Contract value')).getByText('₹12,50,000')).toBeInTheDocument()
    expect(within(await rowOf('Renewal date')).getByText('31 Mar 2027')).toBeInTheDocument()
    const labels = screen.getAllByTestId('custom-field-label').map((el) => el.textContent)
    expect(labels).toEqual(['Contract value', 'Renewal date', 'Posts per month', 'Brand kit received', 'Brand guidelines', 'Brand voice', 'Channels'])
    expect(screen.queryByText('Old id')).toBeNull()
  })

  it('invites the Owner to fill an empty field', async () => {
    renderPanel({ ...CLIENT, custom_fields: {} })
    expect(within(await rowOf('Posts per month')).getByText('Set a value…')).toBeInTheDocument()
    expect(within(await rowOf('Brand voice')).getByText('Set a value…')).toBeInTheDocument()
    expect(within(await rowOf('Brand voice')).queryByText('None')).toBeNull()
  })

  it('edits a value in place and saves only that value', async () => {
    renderPanel()
    await userEvent.click(within(await rowOf('Posts per month')).getByRole('button', { name: /Posts per month/ }))
    const input = within(await rowOf('Posts per month')).getByRole('spinbutton')
    await userEvent.type(input, '12{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'client', p_record_id: 'c1', p_key: 'posts_per_month', p_value: 12 }])
  })

  it('cancels an edit with Escape', async () => {
    renderPanel()
    await userEvent.click(within(await rowOf('Brand guidelines')).getByRole('button', { name: /Brand guidelines/ }))
    await userEvent.type(within(await rowOf('Brand guidelines')).getByRole('textbox'), 'https://x.test{Escape}')
    expect(setCalls()).toEqual([])
    expect(within(await rowOf('Brand guidelines')).getByText('Set a value…')).toBeInTheDocument()
  })

  it('ticks a checkbox in one click', async () => {
    renderPanel()
    await userEvent.click(within(await rowOf('Brand kit received')).getByRole('checkbox'))
    expect(setCalls()).toEqual([{ p_record_type: 'client', p_record_id: 'c1', p_key: 'brand_kit', p_value: true }])
  })

  it('clears a value when the input is emptied', async () => {
    renderPanel()
    await userEvent.click(within(await rowOf('Contract value')).getByRole('button', { name: /Contract value/ }))
    const input = within(await rowOf('Contract value')).getByRole('spinbutton')
    await userEvent.clear(input)
    await userEvent.keyboard('{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'client', p_record_id: 'c1', p_key: 'contract_value', p_value: null }])
  })

  it('shows select values as their option badges, an archived option included (#321)', async () => {
    renderPanel()
    expect(within(await rowOf('Brand voice')).getByText('Shy')).toBeInTheDocument()
    expect(within(await rowOf('Channels')).getByText('Organic')).toBeInTheDocument()
  })

  it('picks a single select option from the active ones (#321)', async () => {
    renderPanel()
    await userEvent.click(within(await rowOf('Brand voice')).getByRole('combobox', { name: 'Brand voice' }))
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent)
    expect(options).toEqual(['None', 'Warm', 'Bold', 'Shy'])
    await userEvent.click(screen.getByRole('option', { name: 'Bold' }))
    expect(setCalls()).toEqual([{ p_record_type: 'client', p_record_id: 'c1', p_key: 'brand_voice', p_value: 'bold' }])
  })

  it('toggles multi select options one at a time (#321)', async () => {
    renderPanel()
    await userEvent.click(within(await rowOf('Channels')).getByRole('button', { name: 'Edit Channels' }))
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Paid ads' }))
    expect(setCalls()).toEqual([{ p_record_type: 'client', p_record_id: 'c1', p_key: 'channels', p_value: ['organic', 'paid'] }])
  })

  it('adds a field from the record', async () => {
    renderPanel()
    await userEvent.click(await screen.findByRole('button', { name: 'Add field' }))
    expect(await screen.findByRole('dialog', { name: 'New Client field' })).toBeInTheDocument()
  })

  it('shows a Member the values read-only', async () => {
    Object.assign(auth, { user: { id: 'member-uid' }, userRole: 'member' })
    renderPanel()
    expect(within(await rowOf('Contract value')).getByText('₹12,50,000')).toBeInTheDocument()
    expect(within(await rowOf('Contract value')).queryByRole('button')).toBeNull()
    expect(within(await rowOf('Brand kit received')).queryByRole('checkbox')).toBeNull()
    expect(screen.queryByText('Set a value…')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add field' })).toBeNull()
  })

  it('keeps values read-only, and "+ Add field" locked, on a Plan without Custom fields', async () => {
    plan.custom_fields = false
    renderPanel()
    expect(within(await rowOf('Contract value')).getByText('₹12,50,000')).toBeInTheDocument()
    expect(within(await rowOf('Contract value')).queryByRole('button')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add field' })).toBeDisabled()
  })

  it('says what a value needs and keeps editing instead of saving a wrong one', async () => {
    const { toast } = await import('sonner')
    renderPanel()
    await userEvent.click(within(await rowOf('Brand guidelines')).getByRole('button', { name: /Brand guidelines/ }))
    await userEvent.type(within(await rowOf('Brand guidelines')).getByRole('textbox'), 'brand.example.com{Enter}')
    expect(setCalls()).toEqual([])
    expect(toast.error).toHaveBeenCalledWith('Brand guidelines needs a link starting with http:// or https://.')
    expect(within(await rowOf('Brand guidelines')).getByRole('textbox')).toBeInTheDocument()
  })
})
