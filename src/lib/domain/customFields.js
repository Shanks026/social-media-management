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

/**
 * What's wrong with a value for `field`, as the database would say it
 * (custom_field_value_error in check_custom_fields), or null when it is fine.
 * An empty value is fine: it clears the field. Option Keys are checked by the
 * database (they may be archived ones a record already holds).
 */
export function customFieldValueError(field, value) {
  if (isEmptyValue(value)) return null
  const needs = (what) => `${field.label} needs ${what}.`
  const text = typeof value === 'string' ? value : null
  switch (field.type) {
    case 'text':
      return text !== null && text.length <= 500 ? null : needs('text of up to 500 characters')
    case 'long_text':
      return text !== null && text.length <= 10000 ? null : needs('text of up to 10,000 characters')
    case 'url':
      return text !== null && text.length <= 2000 && /^https?:\/\/\S+$/i.test(text)
        ? null
        : needs('a link starting with http:// or https://')
    case 'number':
    case 'money':
      return typeof value === 'number' && Number.isFinite(value) ? null : needs('a number')
    case 'date': {
      const ok = text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toISOString().startsWith(text)
      return ok ? null : needs('a date (YYYY-MM-DD)')
    }
    case 'checkbox':
      return value === true ? null : needs('true or nothing')
    case 'single_select':
      return text !== null ? null : needs('one of its options')
    case 'multi_select':
      return Array.isArray(value) && value.every((k) => typeof k === 'string') && new Set(value).size === value.length
        ? null
        : needs('some of its options, each once')
    default:
      return needs("a value of a type this workspace can't store")
  }
}

/** A record type's active fields, in order. */
export const activeFields = (fields = []) => fields.filter((f) => !f.is_archived)
