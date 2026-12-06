import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { createWrapper } from '../test-utils'

// #303 (spec #301, ADR 0014): one src/api module reads a workspace's
// Vocabularies and changes them; every change refreshes the Vocabularies
// root, and the ones that change what records show refresh those domains.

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
  useVocabularies,
  useVocabularyUsage,
  addVocabularyValue,
  renameVocabularyValue,
  reorderVocabularyValues,
  setVocabularyColor,
  setVocabularyConfidentialDefault,
  archiveVocabularyValue,
  restoreVocabularyValue,
  deleteVocabularyValue,
  useAddVocabularyValue,
  useRenameVocabularyValue,
  useReorderVocabularyValues,
  useSetVocabularyColor,
  useSetVocabularyConfidentialDefault,
  useArchiveVocabularyValue,
  useRestoreVocabularyValue,
  useDeleteVocabularyValue,
} from '@/api/vocabularies'
import {
  vocabularyKeys,
  clientKeys,
  prospectKeys,
  transactionKeys,
  expenseKeys,
  invoiceKeys,
  recurringInvoiceKeys,
  documentKeys,
  postKeys,
} from '@/api/queryKeys'

const row = (vocabulary, key, label, extra = {}) => ({
  id: `${vocabulary}:${key}`,
  vocabulary,
  key,
  label,
  color: null,
  anchor: null,
  position: 0,
  is_archived: false,
  is_system: false,
  confidential_by_default: false,
  ...extra,
})

const ROWS = [
  row('finance_category', 'ad_spend', 'Ad Spend', { anchor: 'expense', position: 3 }),
  row('finance_category', 'retainer', 'Retainer', { anchor: 'income', position: 2 }),
  row('finance_category', 'old_fee', 'Old fee', { anchor: 'income', position: 0, is_archived: true }),
  row('finance_category', 'monthly_retainer', 'Monthly Retainer', { anchor: 'income', position: 1 }),
  row('industry', 'saas', 'SaaS & Tech', { color: 'blue', position: 1 }),
  row('industry', 'internal', 'Internal Workspace', { position: 2, is_system: true }),
]

beforeEach(() => sb.reset())

async function readVocabularies() {
  sb.answer('vocabulary_values', 'select', { data: ROWS, error: null })
  const { result } = renderHook(() => useVocabularies(), { wrapper: createWrapper() })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  return result.current.data
}

describe('useVocabularies', () => {
  it("reads the workspace's values", async () => {
    await readVocabularies()
    expect(sb.filters('vocabulary_values')).toContainEqual(['user_id', 'owner-1'])
  })

  it('groups values by Vocabulary, in order', async () => {
    const v = await readVocabularies()
    expect(v.values('finance_category').map((x) => x.key)).toEqual(['old_fee', 'monthly_retainer', 'retainer', 'ad_spend'])
    expect(v.values('industry').map((x) => x.key)).toEqual(['saas', 'internal'])
    expect(v.values('prospect_source')).toEqual([])
  })

  it('gives the active values of a Vocabulary, optionally by Anchor', async () => {
    const v = await readVocabularies()
    expect(v.active('finance_category', 'income').map((x) => x.label)).toEqual(['Monthly Retainer', 'Retainer'])
    expect(v.active('finance_category').map((x) => x.key)).toEqual(['monthly_retainer', 'retainer', 'ad_spend'])
  })

  it('resolves a Key to its Label, archived values included', async () => {
    const v = await readVocabularies()
    expect(v.label('finance_category', 'old_fee')).toBe('Old fee')
    expect(v.label('industry', 'saas')).toBe('SaaS & Tech')
    expect(v.find('industry', 'saas').color).toBe('blue')
  })

  it("shows a Key it doesn't know as is, and nothing for no Key", async () => {
    const v = await readVocabularies()
    expect(v.label('industry', 'Healthcare')).toBe('Healthcare')
    expect(v.label('industry', null)).toBe('')
    expect(v.find('industry', 'Healthcare')).toBeNull()
  })
})

describe('useVocabularyUsage', () => {
  it('says which values records use', async () => {
    sb.answer('rpc.get_vocabulary_usage', { data: [{ vocabulary: 'industry', key: 'saas' }], error: null })
    const { result } = renderHook(() => useVocabularyUsage(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data.inUse('industry', 'saas')).toBe(true)
    expect(result.current.data.inUse('industry', 'fintech')).toBe(false)
    expect(result.current.data.inUse('client_tier', 'saas')).toBe(false)
  })
})

describe('changing values', () => {
  it("adds a value to the workspace's Vocabulary; the database makes its Key", async () => {
    await addVocabularyValue({ vocabulary: 'finance_category', label: '  Bank fees ', anchor: 'expense' })
    const [insert] = sb.writes('vocabulary_values', 'insert')
    expect(insert.args[0]).toEqual({ user_id: 'owner-1', vocabulary: 'finance_category', label: 'Bank fees', anchor: 'expense' })
  })

  it('adds a value without an Anchor or colour when the Vocabulary has none', async () => {
    await addVocabularyValue({ vocabulary: 'prospect_source', label: 'Events' })
    expect(sb.writes('vocabulary_values', 'insert')[0].args[0]).toEqual({
      user_id: 'owner-1', vocabulary: 'prospect_source', label: 'Events',
    })
  })

  it.each([
    ['renames', () => renameVocabularyValue({ id: 'v1', label: ' Media ' }), { label: 'Media' }],
    ['recolours', () => setVocabularyColor({ id: 'v1', color: 'green' }), { color: 'green' }],
    ['sets the confidential default', () => setVocabularyConfidentialDefault({ id: 'v1', confidentialByDefault: true }), { confidential_by_default: true }],
    ['archives', () => archiveVocabularyValue('v1'), { is_archived: true }],
    ['restores', () => restoreVocabularyValue('v1'), { is_archived: false }],
  ])('%s one value', async (_, change, patch) => {
    await change()
    const [update] = sb.writes('vocabulary_values', 'update')
    expect(update.args[0]).toEqual(patch)
    expect(sb.filters('vocabulary_values')).toContainEqual(['id', 'v1'])
  })

  it('reorders values by giving each its place in the list', async () => {
    await reorderVocabularyValues(['c', 'a', 'b'])
    const updates = sb.writes('vocabulary_values', 'update').map((w) => w.args[0].position)
    expect(updates).toEqual([0, 1, 2])
    expect(sb.filters('vocabulary_values')).toEqual([['id', 'c'], ['id', 'a'], ['id', 'b']])
  })

  it('deletes a value', async () => {
    await deleteVocabularyValue('v1')
    expect(sb.writes('vocabulary_values', 'delete')).toHaveLength(1)
    expect(sb.filters('vocabulary_values')).toContainEqual(['id', 'v1'])
  })

  it('throws what the database refuses', async () => {
    sb.answer('vocabulary_values', 'delete', {
      data: null,
      error: { code: 'P0001', message: 'vocabulary_value_in_use', details: 'Records still use "Apollo". Archive it instead.' },
    })
    await expect(deleteVocabularyValue('v1')).rejects.toBeTruthy()
  })

  it('shows a refusal as a sentence through the mutation hook', async () => {
    sb.answer('vocabulary_values', 'delete', {
      data: null,
      error: { code: 'P0001', message: 'vocabulary_value_in_use', details: 'Records still use "Apollo". Archive it instead.' },
    })
    const { result } = renderMutation(useDeleteVocabularyValue)
    await expect(result.current.mutateAsync('v1')).rejects.toThrow('Records still use "Apollo". Archive it instead.')
  })
})

describe('what each change refreshes', () => {
  const RECORD_DOMAINS = [
    clientKeys.all, prospectKeys.all, transactionKeys.all, expenseKeys.all,
    invoiceKeys.all, recurringInvoiceKeys.all, documentKeys.all, postKeys.all,
  ]

  it.each([
    ['add', useAddVocabularyValue, { vocabulary: 'industry', label: 'Pets' }],
    ['reorder', useReorderVocabularyValues, ['a', 'b']],
    ['confidential default', useSetVocabularyConfidentialDefault, { id: 'v1', confidentialByDefault: true }],
    ['delete', useDeleteVocabularyValue, 'v1'],
  ])('%s refreshes the Vocabularies', async (_, useHook, variables) => {
    const { result, invalidated } = renderMutation(useHook)
    await result.current.mutateAsync(variables)
    expect(invalidated()).toContainEqual(vocabularyKeys.all)
  })

  it.each([
    ['rename', useRenameVocabularyValue, { id: 'v1', label: 'Media' }],
    ['colour', useSetVocabularyColor, { id: 'v1', color: 'green' }],
    ['archive', useArchiveVocabularyValue, 'v1'],
    ['restore', useRestoreVocabularyValue, 'v1'],
  ])('%s refreshes the Vocabularies and the records that show them', async (_, useHook, variables) => {
    const { result, invalidated } = renderMutation(useHook)
    await result.current.mutateAsync(variables)
    expect(invalidated()).toContainEqual(vocabularyKeys.all)
    for (const key of RECORD_DOMAINS) expect(invalidated()).toContainEqual(key)
  })
})
