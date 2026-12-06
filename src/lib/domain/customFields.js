// Custom fields (ADR 0014, spec #317; term in GLOSSARY.md): the record types a
// workspace adds fields to, the nine field types, and pure helpers. No JSX
// (ADR 0006). The lists mirror the custom_field_definitions record_type and
// type CHECKs. Icons are lucide names, resolved by the component that renders
// them.

export const CUSTOM_FIELD_RECORD_TYPES = [
  { value: 'client', label: 'Clients', noun: 'Client' },
  { value: 'prospect', label: 'Prospects', noun: 'Prospect' },
  { value: 'deliverable', label: 'Deliverables', noun: 'Deliverable' },
]

export const CUSTOM_FIELD_TYPES = [
  { value: 'text', label: 'Text', icon: 'Type' },
  { value: 'long_text', label: 'Long text', icon: 'AlignLeft' },
  { value: 'number', label: 'Number', icon: 'Hash' },
  { value: 'money', label: 'Money', icon: 'CircleDollarSign' },
  { value: 'date', label: 'Date', icon: 'Calendar' },
  { value: 'checkbox', label: 'Checkbox', icon: 'SquareCheck' },
  { value: 'url', label: 'URL', icon: 'Link' },
  { value: 'single_select', label: 'Single select', icon: 'CircleDot' },
  { value: 'multi_select', label: 'Multi select', icon: 'ListChecks' },
]

export const fieldType = (type) => CUSTOM_FIELD_TYPES.find((t) => t.value === type) ?? CUSTOM_FIELD_TYPES[0]

export const recordTypeMeta = (recordType) =>
  CUSTOM_FIELD_RECORD_TYPES.find((r) => r.value === recordType) ?? CUSTOM_FIELD_RECORD_TYPES[0]

export const isSelectType = (type) => type === 'single_select' || type === 'multi_select'

/** An empty value is never stored: null, '', false or []. */
export const isEmptyValue = (value) =>
  value == null || value === '' || value === false || (Array.isArray(value) && value.length === 0)

/** A record type's active fields, in order. */
export const activeFields = (fields = []) => fields.filter((f) => !f.is_archived)
