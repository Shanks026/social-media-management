import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #303 (spec #301, ADR 0014): Settings → Lists. An Owner or Admin adds,
// renames, archives, restores and deletes Vocabulary values; System values
// show a lock and can't be archived; a value records use can't be deleted;
// a Member sees the lists read-only.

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
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import { toast } from 'sonner'
import VocabularyListsSettings from '@/pages/settings/VocabularyListsSettings'

const value = (vocabulary, key, label, extra = {}) => ({
  id: `${vocabulary}:${key}`, vocabulary, key, label, color: null, anchor: null, position: 0,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

const ROWS = [
  value('finance_category', 'monthly_retainer', 'Monthly Retainer', { anchor: 'income', position: 0 }),
  value('finance_category', 'retainer', 'Retainer', { anchor: 'income', position: 1 }),
  value('finance_category', 'other_income', 'Other', { anchor: 'income', position: 2, is_system: true }),
  value('finance_category', 'old_fee', 'Old fee', { anchor: 'income', position: 3, is_archived: true }),
  value('finance_category', 'ad_spend', 'Ad Spend', { anchor: 'expense', position: 4 }),
  value('industry', 'saas', 'SaaS & Tech', { color: 'blue' }),
  value('industry', 'internal', 'Internal Workspace', { color: 'slate', position: 1, is_system: true }),
]

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  vi.mocked(toast.error).mockClear()
  Object.assign(auth, { user: { id: 'owner-uid' }, userRole: 'owner' })
  sb.answer('vocabulary_values', 'select', { data: ROWS, error: null })
  sb.answer('rpc.get_vocabulary_usage', { data: [{ vocabulary: 'finance_category', key: 'monthly_retainer' }], error: null })
})

function renderLists() {
  const Wrapper = createWrapper()
  return render(<Wrapper><VocabularyListsSettings /></Wrapper>)
}

const section = async (name) => screen.findByRole('region', { name })
const updates = () => sb.writes('vocabulary_values', 'update').map((w) => w.args[0])
const updatedIds = () => sb.filters('vocabulary_values').filter(([col]) => col === 'id').map(([, id]) => id)

async function pickList(name) {
  await userEvent.click(screen.getByRole('combobox', { name: 'List' }))
  await userEvent.click(await screen.findByRole('option', { name }))
}

describe('Settings → Lists, as the Owner', () => {
  it('shows finance categories split into income and expense, archived ones apart', async () => {
    renderLists()
    const income = await section('Income')
    expect(within(income).getByText('Monthly Retainer')).toBeInTheDocument()
    expect(within(income).queryByText('Old fee')).not.toBeInTheDocument()
    expect(within(await section('Expense')).getByText('Ad Spend')).toBeInTheDocument()
    expect(within(await section('Archived')).getByText('Old fee')).toBeInTheDocument()
  })

  it('adds a value with its Anchor', async () => {
    renderLists()
    const income = await section('Income')
    await userEvent.type(within(income).getByRole('textbox', { name: 'New Income value' }), 'Bank interest')
    await userEvent.click(within(income).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(sb.writes('vocabulary_values', 'insert')).toHaveLength(1))
    expect(sb.writes('vocabulary_values', 'insert')[0].args[0]).toEqual({
      user_id: 'owner-uid', vocabulary: 'finance_category', label: 'Bank interest', anchor: 'income',
    })
  })

  it("won't add a value without a Label", async () => {
    renderLists()
    const income = await section('Income')
    await userEvent.click(within(income).getByRole('button', { name: 'Add' }))
    expect(await within(income).findByText(/enter a name/i)).toBeInTheDocument()
    expect(sb.writes('vocabulary_values', 'insert')).toHaveLength(0)
  })

  it('renames a value', async () => {
    renderLists()
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Retainer' }))
    const input = screen.getByRole('textbox', { name: 'Label' })
    await userEvent.clear(input)
    await userEvent.type(input, 'Retainer fee')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updates()).toEqual([{ label: 'Retainer fee' }]))
    expect(updatedIds()).toEqual(['finance_category:retainer'])
  })

  it('archives and restores a value', async () => {
    renderLists()
    await userEvent.click(await screen.findByRole('button', { name: 'Archive Retainer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Restore Old fee' }))
    await waitFor(() => expect(updates()).toEqual([{ is_archived: true }, { is_archived: false }]))
    expect(updatedIds()).toEqual(['finance_category:retainer', 'finance_category:old_fee'])
  })

  it('deletes only a value no record uses', async () => {
    renderLists()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Retainer' }))
    await waitFor(() => expect(sb.writes('vocabulary_values', 'delete')).toHaveLength(1))
    expect(updatedIds()).toEqual(['finance_category:retainer'])
    expect(screen.queryByRole('button', { name: 'Delete Monthly Retainer' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Archive Monthly Retainer' })).toBeInTheDocument()
  })

  it("says why when the database refuses a delete", async () => {
    sb.answer('vocabulary_values', 'delete', {
      data: null,
      error: { code: 'P0001', message: 'vocabulary_value_in_use', details: 'Records still use "Retainer". Archive it instead.' },
    })
    renderLists()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Retainer' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Records still use "Retainer". Archive it instead.'))
  })

  it('shows System values locked, with no archive or delete', async () => {
    renderLists()
    const income = await section('Income')
    expect(within(income).getByLabelText('System value')).toBeInTheDocument()
    expect(within(income).queryByRole('button', { name: 'Archive Other' })).not.toBeInTheDocument()
    expect(within(income).queryByRole('button', { name: 'Delete Other' })).not.toBeInTheDocument()
    expect(within(income).getByRole('button', { name: 'Rename Other' })).toBeInTheDocument()
  })

  it("can't rename the Internal industry; picks a colour for industries", async () => {
    renderLists()
    await screen.findByRole('region', { name: 'Income' })
    await pickList('Industries')
    expect(await screen.findByText('Internal Workspace')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rename Internal Workspace' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('combobox', { name: 'Colour of SaaS & Tech' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Green' }))
    await waitFor(() => expect(updates()).toEqual([{ color: 'green' }]))
  })
})

describe('Settings → Lists, as a Member', () => {
  it('shows every list read-only', async () => {
    Object.assign(auth, { user: { id: 'member-uid' }, userRole: 'member' })
    renderLists()
    const income = await section('Income')
    expect(within(income).getByText('Retainer')).toBeInTheDocument()
    expect(within(income).getByLabelText('System value')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Add|Rename|Archive|Restore|Delete)/ })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'List' })).toBeInTheDocument()
  })
})
