import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { createWrapper } from '../test-utils'

// #319 (spec #317, ADR 0014): one src/api module reads a workspace's Custom
// field definitions and changes them; every change refreshes the Custom
// fields root. The database owns the rules (Owner/Admin, Plan flag, lock,
// Key / record type / type fixed).

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }) }))

import { __stub as sb } from '@/lib/supabase'
import { renderMutation } from '@/tests/api/mutationHarness'
import {
  useCustomFields,
  createCustomField,
  updateCustomField,
  reorderCustomFields,
  archiveCustomField,
  restoreCustomField,
  deleteCustomField,
  useCreateCustomField,
  useUpdateCustomField,
  useReorderCustomFields,
  useArchiveCustomField,
  useRestoreCustomField,
  useDeleteCustomField,
  useCustomFieldUsage,
  setCustomFieldValue,
  useSetCustomFieldValue,
  addCustomFieldOption,
  renameCustomFieldOption,
  setCustomFieldOptionColor,
  archiveCustomFieldOption,
  restoreCustomFieldOption,
  deleteCustomFieldOption,
  reorderCustomFieldOptions,
  useAddCustomFieldOption,
  useCustomFieldOptionUsage,
} from '@/api/customFields'
import { customFieldKeys, clientKeys } from '@/api/queryKeys'

const field = (record_type, key, label, extra = {}) => ({
  id: `${record_type}:${key}`, record_type, key, label, type: 'text', description: null,
  position: 0, is_archived: false, ...extra,
})

const ROWS = [
  field('client', 'renewal_date', 'Renewal date', { type: 'date', position: 1 }),
  field('client', 'contract_value', 'Contract value', { type: 'money', position: 0 }),
  field('client', 'old_id', 'Old id', { position: 2, is_archived: true }),
  field('prospect', 'budget', 'Budget', { type: 'money' }),
]

beforeEach(() => sb.reset())

describe('useCustomFields', () => {
  it("reads one record type's fields of the workspace, in order, archived included", async () => {
    sb.answer('custom_field_definitions', 'select', { data: ROWS, error: null })
    const { result } = renderHook(() => useCustomFields('client'), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(sb.filters('custom_field_definitions')).toContainEqual(['user_id', 'owner-1'])
    expect(result.current.data.map((f) => f.key)).toEqual(['contract_value', 'renewal_date', 'old_id'])
  })
})

describe('changing fields', () => {
  it('defines a field of a record type; the database makes its Key and position', async () => {
    await createCustomField({ recordType: 'client', label: '  Contract value ', type: 'money', description: ' Per year ' })
    const [insert] = sb.writes('custom_field_definitions', 'insert')
    expect(insert.args[0]).toEqual({
      user_id: 'owner-1', record_type: 'client', label: 'Contract value', type: 'money', description: 'Per year',
    })
  })

  it('stores no description when none is given', async () => {
    await createCustomField({ recordType: 'prospect', label: 'Budget', type: 'money', description: '  ' })
    expect(sb.writes('custom_field_definitions', 'insert')[0].args[0].description).toBeNull()
  })

  it.each([
    ['renames and describes', () => updateCustomField({ id: 'f1', label: ' Annual value ', description: '' }), { label: 'Annual value', description: null }],
    ['archives', () => archiveCustomField('f1'), { is_archived: true }],
    ['restores', () => restoreCustomField('f1'), { is_archived: false }],
  ])('%s one field', async (_, change, patch) => {
    await change()
    const [update] = sb.writes('custom_field_definitions', 'update')
    expect(update.args[0]).toEqual(patch)
    expect(sb.filters('custom_field_definitions')).toContainEqual(['id', 'f1'])
  })

  it('reorders fields in one call', async () => {
    await reorderCustomFields(['b', 'a'])
    expect(sb.rpcs('reorder_custom_fields')).toEqual([{ rpc: 'reorder_custom_fields', args: { p_ids: ['b', 'a'] } }])
  })

  it('deletes a field', async () => {
    await deleteCustomField('f1')
    expect(sb.writes('custom_field_definitions', 'delete')).toHaveLength(1)
    expect(sb.filters('custom_field_definitions')).toContainEqual(['id', 'f1'])
  })

  it('shows a Plan refusal as a sentence through the mutation hook', async () => {
    sb.answer('custom_field_definitions', 'insert', {
      data: null,
      error: { code: 'P0001', message: 'plan_feature:custom_fields', details: "This Workspace's Plan doesn't include this feature." },
    })
    const { result } = renderMutation(useCreateCustomField)
    await expect(result.current.mutateAsync({ recordType: 'client', label: 'X', type: 'text' }))
      .rejects.toThrow("Your Plan doesn't include Custom fields. Upgrade your Plan to use it.")
  })
})

describe('what each change refreshes', () => {
  it.each([
    ['create', useCreateCustomField, { recordType: 'client', label: 'X', type: 'text' }],
    ['update', useUpdateCustomField, { id: 'f1', label: 'Y' }],
    ['reorder', useReorderCustomFields, ['a', 'b']],
    ['archive', useArchiveCustomField, 'f1'],
    ['restore', useRestoreCustomField, 'f1'],
    ['delete', useDeleteCustomField, 'f1'],
  ])('%s refreshes the Custom fields', async (_, useHook, variables) => {
    const { result, invalidated } = renderMutation(useHook)
    await result.current.mutateAsync(variables)
    expect(invalidated()).toContainEqual(customFieldKeys.all)
  })
})

describe('values', () => {
  it('sets one value of a record through set_custom_field', async () => {
    await setCustomFieldValue({ recordType: 'client', recordId: 'c1', key: 'renewal_date', value: '2027-03-31' })
    expect(sb.rpcs('set_custom_field')).toEqual([{
      rpc: 'set_custom_field',
      args: { p_record_type: 'client', p_record_id: 'c1', p_key: 'renewal_date', p_value: '2027-03-31' },
    }])
  })

  it('sends null to clear a value', async () => {
    await setCustomFieldValue({ recordType: 'client', recordId: 'c1', key: 'notes', value: '' })
    expect(sb.rpcs('set_custom_field')[0].args.p_value).toBeNull()
  })

  it("refreshes the record's domain and the field usage", async () => {
    const { result, invalidated } = renderMutation(useSetCustomFieldValue)
    await result.current.mutateAsync({ recordType: 'client', recordId: 'c1', key: 'x', value: 1 })
    expect(invalidated()).toEqual(expect.arrayContaining([clientKeys.all, customFieldKeys.all]))
  })

  it('reads how many records hold each field', async () => {
    sb.answer('rpc.get_custom_field_usage', { data: [{ field_id: 'f1', records: 3 }], error: null })
    const { result } = renderHook(() => useCustomFieldUsage(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data.count('f1')).toBe(3)
    expect(result.current.data.count('f2')).toBe(0)
  })
})

describe('select options (#321)', () => {
  it("reads each field's options in order with the field", async () => {
    sb.answer('custom_field_definitions', 'select', {
      data: [field('client', 'voice', 'Voice', {
        type: 'single_select',
        options: [
          { id: 'o2', key: 'bold', label: 'Bold', color: 'orange', position: 1, is_archived: false },
          { id: 'o1', key: 'warm', label: 'Warm', color: 'amber', position: 0, is_archived: false },
        ],
      })],
      error: null,
    })
    const { result } = renderHook(() => useCustomFields('client'), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data[0].options.map((o) => o.key)).toEqual(['warm', 'bold'])
  })

  it('gives fields without options an empty list', async () => {
    sb.answer('custom_field_definitions', 'select', { data: [field('client', 'notes', 'Notes')], error: null })
    const { result } = renderHook(() => useCustomFields('client'), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data[0].options).toEqual([])
  })

  it('adds an option to a field as a Vocabulary value; the database makes its Key', async () => {
    await addCustomFieldOption({ fieldId: 'f1', label: ' Warm ', color: 'amber' })
    expect(sb.writes('vocabulary_values', 'insert')[0].args[0]).toEqual({
      user_id: 'owner-1', vocabulary: 'custom_field_option', custom_field_id: 'f1', label: 'Warm', color: 'amber',
    })
  })

  it.each([
    ['renames', () => renameCustomFieldOption({ id: 'o1', label: ' Cosy ' }), { label: 'Cosy' }],
    ['recolours', () => setCustomFieldOptionColor({ id: 'o1', color: 'rose' }), { color: 'rose' }],
    ['archives', () => archiveCustomFieldOption('o1'), { is_archived: true }],
    ['restores', () => restoreCustomFieldOption('o1'), { is_archived: false }],
  ])('%s an option', async (_, change, patch) => {
    await change()
    expect(sb.writes('vocabulary_values', 'update')[0].args[0]).toEqual(patch)
    expect(sb.filters('vocabulary_values')).toContainEqual(['id', 'o1'])
  })

  it('deletes an option and reorders options in one call', async () => {
    await deleteCustomFieldOption('o1')
    expect(sb.writes('vocabulary_values', 'delete')).toHaveLength(1)
    await reorderCustomFieldOptions(['o2', 'o1'])
    expect(sb.rpcs('reorder_vocabulary_values')[0].args).toEqual({ p_ids: ['o2', 'o1'] })
  })

  it('refreshes the Custom fields after an option change', async () => {
    const { result, invalidated } = renderMutation(useAddCustomFieldOption)
    await result.current.mutateAsync({ fieldId: 'f1', label: 'X' })
    expect(invalidated()).toContainEqual(customFieldKeys.all)
  })

  it('reads which options records hold', async () => {
    sb.answer('rpc.get_custom_field_option_usage', { data: [{ field_id: 'f1', key: 'warm' }], error: null })
    const { result } = renderHook(() => useCustomFieldOptionUsage(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data.inUse('f1', 'warm')).toBe(true)
    expect(result.current.data.inUse('f1', 'bold')).toBe(false)
  })
})
