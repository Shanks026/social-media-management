// PROTOTYPE (throwaway, branch prototype/custom-fields): in-memory Custom field
// definitions and values, shared by the Client record variants and the Settings
// variants so a field defined in Settings shows on the Client. Nothing persists:
// a reload resets it.
import { useSyncExternalStore } from 'react'

export const FIELD_TYPES = [
  { value: 'text', label: 'Text', icon: 'Type' },
  { value: 'long_text', label: 'Long text', icon: 'AlignLeft' },
  { value: 'number', label: 'Number', icon: 'Hash' },
  { value: 'money', label: 'Money', icon: 'CircleDollarSign' },
  { value: 'date', label: 'Date', icon: 'Calendar' },
  { value: 'checkbox', label: 'Checkbox', icon: 'CheckSquare' },
  { value: 'url', label: 'URL', icon: 'Link' },
  { value: 'single_select', label: 'Single select', icon: 'CircleDot' },
  { value: 'multi_select', label: 'Multi select', icon: 'ListChecks' },
]

export const RECORD_TYPES = [
  { value: 'client', label: 'Clients' },
  { value: 'prospect', label: 'Prospects' },
  { value: 'deliverable', label: 'Deliverables' },
]

let nextId = 100
const opt = (key, label, color) => ({ key, label, color, is_archived: false })

let state = {
  role: 'owner', // owner | admin | member: Client writes are Owner/Admin
  fields: [
    { id: 1, record_type: 'client', key: 'contract_value', label: 'Contract value', type: 'money', description: 'Yearly value of the signed contract.', is_archived: false, options: [] },
    { id: 2, record_type: 'client', key: 'renewal_date', label: 'Renewal date', type: 'date', description: '', is_archived: false, options: [] },
    { id: 3, record_type: 'client', key: 'brand_voice', label: 'Brand voice', type: 'single_select', description: 'How the client wants to sound.', is_archived: false, options: [opt('playful', 'Playful', 'pink'), opt('formal', 'Formal', 'slate'), opt('bold', 'Bold', 'orange'), opt('warm', 'Warm', 'amber')] },
    { id: 4, record_type: 'client', key: 'channels_managed', label: 'Channels managed', type: 'multi_select', description: '', is_archived: false, options: [opt('organic', 'Organic', 'green'), opt('paid', 'Paid ads', 'blue'), opt('influencer', 'Influencer', 'purple'), opt('community', 'Community', 'teal')] },
    { id: 5, record_type: 'client', key: 'posts_per_month', label: 'Posts per month', type: 'number', description: '', is_archived: false, options: [] },
    { id: 6, record_type: 'client', key: 'has_brand_kit', label: 'Brand kit received', type: 'checkbox', description: '', is_archived: false, options: [] },
    { id: 7, record_type: 'client', key: 'brand_guidelines', label: 'Brand guidelines', type: 'url', description: '', is_archived: false, options: [] },
    { id: 8, record_type: 'client', key: 'onboarding_notes', label: 'Onboarding notes', type: 'long_text', description: '', is_archived: false, options: [] },
    { id: 9, record_type: 'client', key: 'old_crm_id', label: 'Old CRM id', type: 'text', description: 'From the spreadsheet we used before.', is_archived: true, options: [] },
    { id: 10, record_type: 'prospect', key: 'budget', label: 'Budget', type: 'money', description: '', is_archived: false, options: [] },
    { id: 11, record_type: 'prospect', key: 'decision_maker', label: 'Decision maker', type: 'text', description: '', is_archived: false, options: [] },
    { id: 12, record_type: 'deliverable', key: 'shoot_location', label: 'Shoot location', type: 'text', description: '', is_archived: false, options: [] },
  ],
  // values[recordId] = { [fieldKey]: value } — the jsonb column on the record
  values: {},
}

function seedValues(recordId) {
  if (state.values[recordId]) return
  state = {
    ...state,
    values: {
      ...state.values,
      [recordId]: {
        contract_value: 1250000,
        renewal_date: '2027-03-31',
        brand_voice: 'warm',
        channels_managed: ['organic', 'paid'],
        has_brand_kit: true,
        old_crm_id: 'CRM-0042',
      },
    },
  }
}

// Seed the local Acme Coffee Client so Settings shows usage after a reload.
seedValues('c1111111-1111-4111-8111-111111111111')

const listeners = new Set()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useProtoStore(recordId) {
  if (recordId != null) seedValues(String(recordId))
  return useSyncExternalStore(subscribe, () => state)
}

export const canWrite = (s) => s.role === 'owner' || s.role === 'admin'
export const canDefine = canWrite

export function setRole(role) {
  state = { ...state, role }
  emit()
}

export function setValue(recordId, key, value) {
  const id = String(recordId)
  const current = { ...(state.values[id] ?? {}) }
  const empty = value === '' || value == null || (Array.isArray(value) && value.length === 0) || value === false
  if (empty) delete current[key]
  else current[key] = value
  state = { ...state, values: { ...state.values, [id]: current } }
  emit()
}

export function setValues(recordId, patch) {
  Object.entries(patch).forEach(([k, v]) => setValue(recordId, k, v))
}

function keyFromLabel(label) {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'field'
}

export function addField({ record_type, label, type, description = '', options = [] }) {
  const field = {
    id: nextId++,
    record_type,
    key: keyFromLabel(label),
    label: label.trim(),
    type,
    description,
    is_archived: false,
    options: options.map((o) => ({ ...opt(keyFromLabel(o.label), o.label, o.color ?? 'slate') })),
  }
  state = { ...state, fields: [...state.fields, field] }
  emit()
  return field
}

export function updateField(id, patch) {
  state = { ...state, fields: state.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) }
  emit()
}

export function addOption(fieldId, label, color = 'slate') {
  const f = state.fields.find((x) => x.id === fieldId)
  updateField(fieldId, { options: [...f.options, opt(keyFromLabel(label), label, color)] })
}

export function updateOption(fieldId, key, patch) {
  const f = state.fields.find((x) => x.id === fieldId)
  updateField(fieldId, { options: f.options.map((o) => (o.key === key ? { ...o, ...patch } : o)) })
}

export function moveField(id, dir) {
  const fields = [...state.fields]
  const i = fields.findIndex((f) => f.id === id)
  const sameType = fields.filter((f) => f.record_type === fields[i].record_type)
  const j = sameType.findIndex((f) => f.id === id) + dir
  if (j < 0 || j >= sameType.length) return
  const k = fields.findIndex((f) => f.id === sameType[j].id)
  ;[fields[i], fields[k]] = [fields[k], fields[i]]
  state = { ...state, fields }
  emit()
}

/** How many records hold a value for the field: deleting is refused when > 0. */
export function usageOf(s, field) {
  return Object.values(s.values).filter((v) => v[field.key] != null).length
}

export function deleteField(id) {
  state = { ...state, fields: state.fields.filter((f) => f.id !== id) }
  emit()
}

export const activeFields = (s, recordType) =>
  s.fields.filter((f) => f.record_type === recordType && !f.is_archived)
