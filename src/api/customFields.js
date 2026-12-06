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

const blankToNull = (text) => (text?.trim() ? text.trim() : null)

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function fetchCustomFields(workspaceUserId) {
  const { data, error } = await supabase
    .from('custom_field_definitions')
    .select(COLUMNS)
    .eq('user_id', workspaceUserId)
    .order('record_type')
    .order('position')
  if (error) throw error
  return data ?? []
}

/** One record type's fields (`client`, `prospect`, `deliverable`) in order, archived included. */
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
