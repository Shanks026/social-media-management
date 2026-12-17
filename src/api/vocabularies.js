// Vocabularies API (ADR 0014, spec #301): a workspace's editable choice lists
// (finance categories, document categories, Deliverable types, industries,
// Client tiers, Prospect sources), one row per value in vocabulary_values.
// Every screen reads them here and picks with VocabularyPicker; none
// hardcodes a list. The database owns the rules: Owner/Admin write, Keys and
// Anchors never change, System values stay, a value in use is archived, not
// deleted (vocabulary_value_in_use).
import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { resolveWorkspace } from '@/lib/workspace'
import { useApiMutation, refresh } from '@/api/mutation'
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
import { buildVocabularies } from '@/lib/domain/vocabularies'

export { vocabularyKeys }

const COLUMNS =
  'id, vocabulary, key, label, color, anchor, position, is_archived, is_system, confidential_by_default'

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function fetchVocabularyValues(workspaceUserId) {
  const { data, error } = await supabase
    .from('vocabulary_values')
    .select(COLUMNS)
    .eq('user_id', workspaceUserId)
    // Custom field options come with their field (src/api/customFields.js).
    .neq('vocabulary', 'custom_field_option')
    .order('vocabulary')
    .order('position')
  if (error) throw error
  return data ?? []
}

/**
 * The workspace's Vocabularies. `data` (see buildVocabularies):
 *   values(name), active(name, anchor?), find(name, key), label(name, key)
 */
export function useVocabularies() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: vocabularyKeys.list(workspaceUserId),
    queryFn: () => fetchVocabularyValues(workspaceUserId),
    enabled: !!workspaceUserId,
    select: buildVocabularies,
    staleTime: 5 * 60 * 1000,
  })
}

/** Which values records use: `data.inUse(name, key)`. The Lists tab offers delete only when false. */
export function useVocabularyUsage({ enabled = true } = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: vocabularyKeys.usage(workspaceUserId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_vocabulary_usage')
      if (error) throw error
      return data ?? []
    },
    enabled: enabled && !!workspaceUserId,
    select: (rows) => {
      const used = new Set(rows.map((r) => `${r.vocabulary}:${r.key}`))
      return { inUse: (name, key) => used.has(`${name}:${key}`) }
    },
  })
}

// ─── Write ────────────────────────────────────────────────────────────────────

/** Adds a value at the end of its Vocabulary; the database makes its Key from the Label. */
export async function addVocabularyValue({ vocabulary, label, anchor, color }) {
  const { workspaceUserId } = await resolveWorkspace()
  const row = { user_id: workspaceUserId, vocabulary, label: label.trim() }
  if (anchor) row.anchor = anchor
  if (color) row.color = color
  const { data, error } = await supabase.from('vocabulary_values').insert(row).select(COLUMNS).single()
  if (error) throw error
  return data
}

async function updateValue(id, patch) {
  const { error } = await supabase.from('vocabulary_values').update(patch).eq('id', id)
  if (error) throw error
}

export const renameVocabularyValue = ({ id, label }) => updateValue(id, { label: label.trim() })
export const setVocabularyColor = ({ id, color }) => updateValue(id, { color })
export const setVocabularyConfidentialDefault = ({ id, confidentialByDefault }) =>
  updateValue(id, { confidential_by_default: confidentialByDefault })
export const archiveVocabularyValue = (id) => updateValue(id, { is_archived: true })
export const restoreVocabularyValue = (id) => updateValue(id, { is_archived: false })

/**
 * Puts values of one Vocabulary in the given order, within the positions they
 * already hold, in one call: the database checks the result as a whole
 * (Prospect stages keep their sections, #313).
 */
export async function reorderVocabularyValues(ids) {
  const { error } = await supabase.rpc('reorder_vocabulary_values', { p_ids: ids })
  if (error) throw error
}

/** Deletes an unused value; one records use is refused with vocabulary_value_in_use. */
export async function deleteVocabularyValue(id) {
  const { error } = await supabase.from('vocabulary_values').delete().eq('id', id)
  if (error) throw error
}

// ─── Mutation hooks ───────────────────────────────────────────────────────────

const refreshVocabularies = refresh(vocabularyKeys.all)

// A change to what a value shows (Label, colour, archived) also refreshes the
// records that show it.
const refreshVocabulariesAndRecords = refresh(
  vocabularyKeys.all,
  clientKeys.all,
  prospectKeys.all,
  transactionKeys.all,
  expenseKeys.all,
  invoiceKeys.all,
  recurringInvoiceKeys.all,
  documentKeys.all,
  postKeys.all,
)

export const useAddVocabularyValue = (options) =>
  useApiMutation(addVocabularyValue, refreshVocabularies, options)
export const useReorderVocabularyValues = (options) =>
  useApiMutation(reorderVocabularyValues, refreshVocabularies, { invalidateOn: 'settled', ...options })
export const useSetVocabularyConfidentialDefault = (options) =>
  useApiMutation(setVocabularyConfidentialDefault, refreshVocabularies, options)
export const useDeleteVocabularyValue = (options) =>
  useApiMutation(deleteVocabularyValue, refreshVocabularies, options)

export const useRenameVocabularyValue = (options) =>
  useApiMutation(renameVocabularyValue, refreshVocabulariesAndRecords, options)
export const useSetVocabularyColor = (options) =>
  useApiMutation(setVocabularyColor, refreshVocabulariesAndRecords, options)
export const useArchiveVocabularyValue = (options) =>
  useApiMutation(archiveVocabularyValue, refreshVocabulariesAndRecords, options)
export const useRestoreVocabularyValue = (options) =>
  useApiMutation(restoreVocabularyValue, refreshVocabulariesAndRecords, options)

/**
 * A function from a Key of `name` to its Label (archived included), for
 * screens that show stored Keys: `const categoryLabel = useVocabularyLabel('finance_category')`.
 * Until the Vocabularies load, a Key shows as is.
 */
export function useVocabularyLabel(name) {
  const { data: vocabularies } = useVocabularies()
  return useCallback((key) => (vocabularies ? vocabularies.label(name, key) : (key ?? '')), [vocabularies, name])
}
