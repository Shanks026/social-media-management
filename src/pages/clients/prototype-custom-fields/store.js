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
    { id: 10, record_type: 'prospect', key: 'budget', label: 'Monthly budget', type: 'money', description: 'What they said they can spend each month.', is_archived: false, options: [] },
    { id: 11, record_type: 'prospect', key: 'decision_maker', label: 'Decision maker', type: 'text', description: '', is_archived: false, options: [] },
    { id: 13, record_type: 'prospect', key: 'expected_start', label: 'Expected start', type: 'date', description: '', is_archived: false, options: [] },
    { id: 14, record_type: 'prospect', key: 'interested_in', label: 'Interested in', type: 'multi_select', description: '', is_archived: false, options: [opt('social', 'Social media', 'blue'), opt('ads', 'Paid ads', 'orange'), opt('seo', 'SEO', 'green'), opt('video', 'Video', 'purple')] },
    { id: 15, record_type: 'prospect', key: 'met_in_person', label: 'Met in person', type: 'checkbox', description: '', is_archived: false, options: [] },
    { id: 12, record_type: 'deliverable', key: 'shoot_location', label: 'Shoot location', type: 'text', description: '', is_archived: false, options: [] },
    { id: 16, record_type: 'deliverable', key: 'brief_link', label: 'Brief', type: 'url', description: 'Link to the brief this was made from.', is_archived: false, options: [] },
    { id: 17, record_type: 'deliverable', key: 'content_pillar', label: 'Content pillar', type: 'single_select', description: '', is_archived: false, options: [opt('educate', 'Educate', 'sky'), opt('entertain', 'Entertain', 'pink'), opt('promote', 'Promote', 'orange'), opt('community', 'Community', 'teal')] },
    { id: 18, record_type: 'deliverable', key: 'approver_notes', label: 'Approver notes', type: 'long_text', description: '', is_archived: false, options: [] },
    { id: 19, record_type: 'deliverable', key: 'boost_budget', label: 'Boost budget', type: 'money', description: '', is_archived: false, options: [] },
  ],
  // values[recordId] = { [fieldKey]: value } — the jsonb column on the record
  values: {},
  // Per person, remembered in the browser: which Custom field columns a table shows
  columns: { client: ['contract_value', 'brand_voice'], prospect: ['budget', 'interested_in'], deliverable: ['content_pillar', 'brief_link'] },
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

export function useProtoStore() {
  return useSyncExternalStore(subscribe, () => state)
}

// Deterministic fake values so tables of real records look filled.
function hash(str) {
  let h = 2166136261
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return Math.abs(h)
}
const SAMPLE = {
  text: ['Priya Shah', 'Rahul Mehta', 'Studio 4, Andheri', 'Anita Rao', 'Rooftop, Bandra'],
  long_text: ['Wants a softer tone on the captions.', 'Approved by the brand lead on the call.', 'Check the logo placement before scheduling.'],
  url: ['https://docs.example.com/brief-q1', 'https://drive.example.com/brand-kit', 'https://notion.example.com/brief'],
}
function fakeValue(field, seed) {
  if (seed % 10 < 4) return undefined // about 40% empty
  switch (field.type) {
    case 'money': return (seed % 40 + 5) * 5000
    case 'number': return seed % 30 + 1
    case 'date': return `2027-0${(seed % 9) + 1}-${String((seed % 27) + 1).padStart(2, '0')}`
    case 'checkbox': return seed % 2 === 0 ? true : undefined
    case 'single_select': return field.options[seed % field.options.length]?.key
    case 'multi_select': return field.options.filter((_, i) => (seed >> i) % 2 === 1).map((o) => o.key)
    default: { const list = SAMPLE[field.type] ?? SAMPLE.text; return list[seed % list.length] }
  }
}

/**
 * The record's values, made up on first sight. Written in place without
 * emitting, so it is safe during render.
 */
export function ensureValues(s, recordType, recordId) {
  const id = String(recordId)
  if (!s.values[id]) {
    const v = {}
    s.fields.filter((f) => f.record_type === recordType).forEach((f) => {
      const val = fakeValue(f, hash(id + f.key))
      if (val != null && !(Array.isArray(val) && !val.length)) v[f.key] = val
    })
    s.values[id] = v
  }
  return s.values[id]
}

export function setColumnVisible(recordType, key, on) {
  const current = state.columns[recordType].filter((k) => k !== key)
  state = { ...state, columns: { ...state.columns, [recordType]: on ? [...current, key] : current } }
  emit()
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
