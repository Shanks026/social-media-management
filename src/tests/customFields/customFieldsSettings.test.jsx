import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #319 (spec #317, ADR 0014): Settings → Fields. An Owner or Admin defines
// Custom fields per record type (Clients, Prospects, Deliverables), names
// them, picks a type from a grid, describes, reorders, archives, restores and
// deletes them. A Member reads them; a Plan without Custom fields shows them
// locked.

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
const plan = { custom_fields: true }
vi.mock('@/api/useSubscription', () => ({ useSubscription: () => ({ data: plan, isLoading: false }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import CustomFieldsSettings from '@/pages/settings/CustomFieldsSettings'

const field = (record_type, key, label, extra = {}) => ({
  id: `${record_type}:${key}`, record_type, key, label, type: 'text', description: null,
  position: 0, is_archived: false, ...extra,
})

const ROWS = [
  field('client', 'contract_value', 'Contract value', { type: 'money', position: 0, description: 'Per year' }),
  field('client', 'renewal_date', 'Renewal date', { type: 'date', position: 1 }),
  field('client', 'old_id', 'Old id', { position: 2, is_archived: true }),
  field('prospect', 'budget', 'Budget', { type: 'money' }),
  field('client', 'brand_voice', 'Brand voice', {
    type: 'single_select',
    position: 3,
    options: [
      { id: 'o-warm', key: 'warm', label: 'Warm', color: 'amber', position: 0, is_archived: false },
      { id: 'o-bold', key: 'bold', label: 'Bold', color: 'orange', position: 1, is_archived: false },
      { id: 'o-shy', key: 'shy', label: 'Shy', color: 'slate', position: 2, is_archived: true },
    ],
  }),
]

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  Object.assign(auth, { user: { id: 'owner-uid' }, userRole: 'owner' })
  plan.custom_fields = true
  sb.answer('custom_field_definitions', 'select', { data: ROWS, error: null })
  sb.answer('rpc.get_custom_field_usage', { data: [{ field_id: 'client:contract_value', records: 2 }], error: null })
  sb.answer('rpc.get_custom_field_option_usage', { data: [{ field_id: 'client:brand_voice', key: 'warm' }], error: null })
})

function renderFields() {
  const Wrapper = createWrapper()
  return render(<Wrapper><CustomFieldsSettings /></Wrapper>)
}

const rowOf = async (label) => (await screen.findByText(label)).closest('tr')
const inserts = () => sb.writes('custom_field_definitions', 'insert').map((w) => w.args[0])
const updates = () => sb.writes('custom_field_definitions', 'update').map((w) => w.args[0])

describe('Settings → Fields, as the Owner', () => {
  it("shows one record type's fields at a time, with their type, active ones counted", async () => {
    renderFields()
    expect(await screen.findByRole('tab', { name: /Clients\s*3/ })).toHaveAttribute('aria-selected', 'true')
    expect(within(await rowOf('Contract value')).getByText('Money')).toBeInTheDocument()
    expect(within(await rowOf('Renewal date')).getByText('Date')).toBeInTheDocument()
    expect(screen.queryByText('Budget')).toBeNull()

    await userEvent.click(screen.getByRole('tab', { name: /Prospects\s*1/ }))
    expect(await screen.findByText('Budget')).toBeInTheDocument()
    expect(screen.queryByText('Contract value')).toBeNull()
  })

  it('marks archived fields and offers to restore them', async () => {
    renderFields()
    const row = await rowOf('Old id')
    expect(within(row).getByText('Archived')).toBeInTheDocument()
    await userEvent.click(within(row).getByRole('button', { name: 'Restore Old id' }))
    expect(updates()).toEqual([{ is_archived: false }])
  })

  it('defines a field from the type grid, for the record type on screen', async () => {
    renderFields()
    await userEvent.click(await screen.findByRole('tab', { name: /Prospects/ }))
    await userEvent.click(screen.getByRole('button', { name: 'New field' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Decision maker')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Text' }))
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Who signs off')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create field' }))
    expect(inserts()).toEqual([{
      user_id: 'owner-uid', record_type: 'prospect', label: 'Decision maker', type: 'text', description: 'Who signs off',
    }])
  })

  it('needs a name before creating a field', async () => {
    renderFields()
    await userEvent.click(await screen.findByRole('button', { name: 'New field' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create field' }))
    expect(await within(dialog).findByText('Enter a name.')).toBeInTheDocument()
    expect(inserts()).toEqual([])
  })

  it('renames and describes a field; its type is shown, not editable', async () => {
    renderFields()
    await userEvent.click(within(await rowOf('Contract value')).getByRole('button', { name: 'Contract value' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Money')).toBeInTheDocument()
    expect(within(dialog).queryByRole('radio')).toBeNull()
    const name = within(dialog).getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Annual value')
    await userEvent.clear(within(dialog).getByLabelText('Description'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(updates()).toEqual([{ label: 'Annual value', description: null }])
  })

  it('moves a field down in one reorder call', async () => {
    renderFields()
    await userEvent.click(within(await rowOf('Contract value')).getByRole('button', { name: 'Move Contract value down' }))
    expect(sb.rpcs('reorder_custom_fields')[0].args).toEqual({ p_ids: ['client:renewal_date', 'client:contract_value', 'client:brand_voice'] })
  })

  it('says how many records hold each field, and offers only archive for a held one (#320)', async () => {
    renderFields()
    const held = await rowOf('Contract value')
    expect(await within(held).findByText('2')).toBeInTheDocument()
    await userEvent.click(within(held).getByRole('button', { name: 'Contract value actions' }))
    expect(await screen.findByRole('menuitem', { name: 'Archive' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull()
  })

  it('archives and deletes a field from its menu', async () => {
    renderFields()
    await userEvent.click(within(await rowOf('Renewal date')).getByRole('button', { name: 'Renewal date actions' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    expect(updates()).toEqual([{ is_archived: true }])

    await userEvent.click(within(await rowOf('Renewal date')).getByRole('button', { name: 'Renewal date actions' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(sb.writes('custom_field_definitions', 'delete')).toHaveLength(1)
  })
})

describe('select options (#321)', () => {
  const optionWrites = (op) => sb.writes('vocabulary_values', op).map((w) => w.args[0])
  const openBrandVoice = async () => {
    renderFields()
    await userEvent.click(within(await rowOf('Brand voice')).getByRole('button', { name: 'Brand voice' }))
    return screen.findByRole('dialog')
  }

  it("lists a select field's options in order, archived ones marked", async () => {
    const dialog = await openBrandVoice()
    const names = within(dialog).getAllByRole('textbox', { name: /^Option / }).map((i) => i.value)
    expect(names).toEqual(['Warm', 'Bold', 'Shy'])
    expect(within(dialog).getByRole('button', { name: 'Restore Shy' })).toBeInTheDocument()
  })

  it('adds an option', async () => {
    const dialog = await openBrandVoice()
    await userEvent.type(within(dialog).getByLabelText('New option'), 'Playful{Enter}')
    expect(optionWrites('insert')).toEqual([{
      user_id: 'owner-uid', vocabulary: 'custom_field_option', custom_field_id: 'client:brand_voice', label: 'Playful',
    }])
  })

  it('renames an option when its name loses focus', async () => {
    const dialog = await openBrandVoice()
    const bold = within(dialog).getByRole('textbox', { name: 'Option Bold' })
    await userEvent.clear(bold)
    await userEvent.type(bold, 'Loud')
    await userEvent.tab()
    expect(optionWrites('update')).toEqual([{ label: 'Loud' }])
  })

  it('archives any option, and deletes only one no record holds', async () => {
    const dialog = await openBrandVoice()
    expect(within(dialog).queryByRole('button', { name: 'Delete Warm' })).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive Warm' }))
    expect(optionWrites('update')).toEqual([{ is_archived: true }])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete Bold' }))
    expect(sb.writes('vocabulary_values', 'delete')).toHaveLength(1)
  })

  it('moves an option down in one reorder call', async () => {
    const dialog = await openBrandVoice()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move Warm down' }))
    expect(sb.rpcs('reorder_vocabulary_values')[0].args).toEqual({ p_ids: ['o-bold', 'o-warm'] })
  })

  it('goes on to the options right after creating a select field', async () => {
    sb.answer('custom_field_definitions', 'insert', {
      data: field('client', 'tone', 'Tone', { id: 'client:tone', type: 'multi_select', options: [] }),
      error: null,
    })
    renderFields()
    await userEvent.click(await screen.findByRole('button', { name: 'New field' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Tone')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Multi select' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create field' }))
    expect(await screen.findByLabelText('New option')).toBeInTheDocument()
  })
})

describe('Settings → Fields, read-only and locked', () => {
  it('lets a Member read the fields without changing them', async () => {
    Object.assign(auth, { user: { id: 'member-uid' }, userRole: 'member' })
    renderFields()
    expect(await screen.findByText('Contract value')).toBeInTheDocument()
    expect(screen.getByText('Owners and Admins manage fields.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New field' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Contract value actions' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Contract value' })).toBeNull()
  })

  it('shows existing fields but locks changes on a Plan without Custom fields', async () => {
    plan.custom_fields = false
    renderFields()
    expect(await screen.findByText('Contract value')).toBeInTheDocument()
    expect(screen.getByText('Available on Velocity & Quantum')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New field/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Contract value actions' })).toBeNull()
  })
})
