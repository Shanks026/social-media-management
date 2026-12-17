// Custom fields API (ADR 0014, spec #317): the fields a workspace adds to its
// Clients, Prospects and Deliverables, one row per field in
// custom_field_definitions. The database owns the rules: Owner/Admin define,
// only on a Plan with the custom_fields flag (plan_feature:custom_fields),
// never while Locked; a field's Key, record type and type never change.
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { resolveWorkspace } from '@/lib/workspace'
import { useApiMutation, refresh } from '@/api/mutation'
import { customFieldKeys, clientKeys, prospectKeys, postKeys } from '@/api/queryKeys'
import { isEmptyValue } from '@/lib/domain/customFields'

export { customFieldKeys }

const COLUMNS = 'id, record_type, key, label, type, description, position, is_archived'
// Select options are Vocabulary values tied to their field (#321).
const OPTION_COLUMNS = 'id, key, label, color, position, is_archived'
const WITH_OPTIONS = `${COLUMNS}, options:vocabulary_values(${OPTION_COLUMNS})`

const byPosition = (a, b) => a.position - b.position
const withSortedOptions = (field) => ({ ...field, options: [...(field.options ?? [])].sort(byPosition) })

const blankToNull = (text) => (text?.trim() ? text.trim() : null)

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function fetchCustomFields(workspaceUserId) {
  const { data, error } = await supabase
    .from('custom_field_definitions')
    .select(WITH_OPTIONS)
    .eq('user_id', workspaceUserId)
    .order('record_type')
    .order('position')
  if (error) throw error
  return (data ?? []).map(withSortedOptions)
}

/** One record type's fields (`client`, `prospect`, `deliverable`) in order, archived included, each with its `options` in order. */
export function useCustomFields(recordType) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: customFieldKeys.list(workspaceUserId),
    queryFn: () => fetchCustomFields(workspaceUserId),
    enabled: !!workspaceUserId,
    select: (rows) =>
      rows.filter((f) => f.record_type === recordType).sort((a, b) => a.position - b.position),
    staleTime: 5 * 60 * 1000,
  })
}

/** How many records hold each field: `data.count(fieldId)`. Settings offers delete only at 0. */
export function useCustomFieldUsage({ enabled = true } = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: customFieldKeys.usage(workspaceUserId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_custom_field_usage')
      if (error) throw error
      return data ?? []
    },
    enabled: enabled && !!workspaceUserId,
    select: (rows) => {
      const counts = new Map(rows.map((r) => [r.field_id, Number(r.records)]))
      return { count: (fieldId) => counts.get(fieldId) ?? 0 }
    },
  })
}

/** Which select options records hold: `data.inUse(fieldId, key)`. The option editor offers delete only when false. */
export function useCustomFieldOptionUsage({ enabled = true } = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: customFieldKeys.optionUsage(workspaceUserId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_custom_field_option_usage')
      if (error) throw error
      return data ?? []
    },
    enabled: enabled && !!workspaceUserId,
    select: (rows) => {
      const used = new Set(rows.map((r) => `${r.field_id}:${r.key}`))
      return { inUse: (fieldId, key) => used.has(`${fieldId}:${key}`) }
    },
  })
}

// ─── Write ────────────────────────────────────────────────────────────────────

/** Defines a field at the end of its record type; the database makes its Key from the Label. */
export async function createCustomField({ recordType, label, type, description }) {
  const { workspaceUserId } = await resolveWorkspace()
  const { data, error } = await supabase
    .from('custom_field_definitions')
    .insert({
      user_id: workspaceUserId,
      record_type: recordType,
      label: label.trim(),
      type,
      description: blankToNull(description),
    })
    .select(COLUMNS)
    .single()
  if (error) throw error
  return data
}

async function updateField(id, patch) {
  const { error } = await supabase.from('custom_field_definitions').update(patch).eq('id', id)
  if (error) throw error
}

/** Renames a field and sets its description (empty clears it). */
export const updateCustomField = ({ id, label, description }) =>
  updateField(id, { label: label.trim(), description: blankToNull(description) })
export const archiveCustomField = (id) => updateField(id, { is_archived: true })
export const restoreCustomField = (id) => updateField(id, { is_archived: false })

/** Puts one record type's fields in the given order, in one call. */
export async function reorderCustomFields(ids) {
  const { error } = await supabase.rpc('reorder_custom_fields', { p_ids: ids })
  if (error) throw error
}

export async function deleteCustomField(id) {
  const { error } = await supabase.from('custom_field_definitions').delete().eq('id', id)
  if (error) throw error
}

/**
 * Sets one Custom field value of a record (an empty value clears it). The
 * database checks the value and the record's own write rule (ADR 0009).
 */
export async function setCustomFieldValue({ recordType, recordId, key, value }) {
  const { error } = await supabase.rpc('set_custom_field', {
    p_record_type: recordType,
    p_record_id: recordId,
    p_key: key,
    p_value: isEmptyValue(value) ? null : value,
  })
  if (error) throw error
}

// ─── Select options (#321) ───────────────────────────────────────────────────

/** Adds an option at the end of its field; the database makes its Key from the Label. */
export async function addCustomFieldOption({ fieldId, label, color }) {
  const { workspaceUserId } = await resolveWorkspace()
  const row = { user_id: workspaceUserId, vocabulary: 'custom_field_option', custom_field_id: fieldId, label: label.trim() }
  if (color) row.color = color
  const { data, error } = await supabase.from('vocabulary_values').insert(row).select(OPTION_COLUMNS).single()
  if (error) throw error
  return data
}

async function updateOption(id, patch) {
  const { error } = await supabase.from('vocabulary_values').update(patch).eq('id', id)
  if (error) throw error
}

export const renameCustomFieldOption = ({ id, label }) => updateOption(id, { label: label.trim() })
export const setCustomFieldOptionColor = ({ id, color }) => updateOption(id, { color })
export const archiveCustomFieldOption = (id) => updateOption(id, { is_archived: true })
export const restoreCustomFieldOption = (id) => updateOption(id, { is_archived: false })

/** Deletes an unused option; one records hold is refused with vocabulary_value_in_use. */
export async function deleteCustomFieldOption(id) {
  const { error } = await supabase.from('vocabulary_values').delete().eq('id', id)
  if (error) throw error
}

/** Puts a field's options in the given order, in one call. */
export async function reorderCustomFieldOptions(ids) {
  const { error } = await supabase.rpc('reorder_vocabulary_values', { p_ids: ids })
  if (error) throw error
}

const RECORD_KEYS = { client: clientKeys, prospect: prospectKeys, deliverable: postKeys }

// ─── Mutation hooks ───────────────────────────────────────────────────────────

const refreshFields = refresh(customFieldKeys.all)

export const useCreateCustomField = (options) => useApiMutation(createCustomField, refreshFields, options)
export const useUpdateCustomField = (options) => useApiMutation(updateCustomField, refreshFields, options)
export const useReorderCustomFields = (options) =>
  useApiMutation(reorderCustomFields, refreshFields, { invalidateOn: 'settled', ...options })
export const useArchiveCustomField = (options) => useApiMutation(archiveCustomField, refreshFields, options)
export const useRestoreCustomField = (options) => useApiMutation(restoreCustomField, refreshFields, options)
export const useDeleteCustomField = (options) => useApiMutation(deleteCustomField, refreshFields, options)

export const useAddCustomFieldOption = (options) => useApiMutation(addCustomFieldOption, refreshFields, options)
export const useRenameCustomFieldOption = (options) => useApiMutation(renameCustomFieldOption, refreshFields, options)
export const useSetCustomFieldOptionColor = (options) => useApiMutation(setCustomFieldOptionColor, refreshFields, options)
export const useArchiveCustomFieldOption = (options) => useApiMutation(archiveCustomFieldOption, refreshFields, options)
export const useRestoreCustomFieldOption = (options) => useApiMutation(restoreCustomFieldOption, refreshFields, options)
export const useDeleteCustomFieldOption = (options) => useApiMutation(deleteCustomFieldOption, refreshFields, options)
export const useReorderCustomFieldOptions = (options) =>
  useApiMutation(reorderCustomFieldOptions, refreshFields, { invalidateOn: 'settled', ...options })

/** Refreshes the record's domain (its lists and detail) and the field usage. */
export const useSetCustomFieldValue = (options) =>
  useApiMutation(
    setCustomFieldValue,
    (queryClient, _data, { recordType }) => {
      queryClient.invalidateQueries({ queryKey: RECORD_KEYS[recordType].all })
      queryClient.invalidateQueries({ queryKey: customFieldKeys.all })
    },
    options,
  )
