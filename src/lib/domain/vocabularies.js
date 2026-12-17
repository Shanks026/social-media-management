// Workspace Vocabularies (ADR 0014; terms in GLOSSARY.md): the seven lists each
// workspace edits, and pure helpers over a workspace's values. No JSX
// (ADR 0006). The Vocabulary names mirror the vocabulary_values_vocabulary_check
// CHECK; the Anchors mirror vocabulary_values_anchor_check.

// colors: whether the list shows as coloured badges.
// anchors: the fixed meanings a value must take, in display order.
// confidential: whether values carry the confidential-by-default setting.
// addTo: the Anchors workspaces may add values to (default: all of them).
// lockSystem: System values keep their place (no drag), as Prospect stages'
//   do; the database refuses an order that breaks the sections (#313).
export const VOCABULARIES = [
  { name: 'finance_category', label: 'Finance categories', anchors: ['income', 'expense'], colors: false, confidential: false },
  { name: 'document_category', label: 'Document categories', anchors: [], colors: false, confidential: true },
  { name: 'deliverable_type', label: 'Deliverable types', anchors: [], colors: false, confidential: false },
  { name: 'industry', label: 'Industries', anchors: [], colors: true, confidential: false },
  { name: 'client_tier', label: 'Client tiers', anchors: [], colors: true, confidential: false },
  { name: 'prospect_source', label: 'Prospect sources', anchors: [], colors: false, confidential: false },
  {
    name: 'prospect_stage',
    label: 'Prospect stages',
    anchors: ['open', 'proposal', 'won', 'lost'],
    colors: true,
    confidential: false,
    addTo: ['open', 'proposal'],
    lockSystem: true,
  },
]

// Every name the database knows: the lists above, plus the options of select
// Custom fields (#321), which are edited with their field in Settings → Fields,
// not in the Lists tab.
export const CUSTOM_FIELD_OPTION_VOCABULARY = 'custom_field_option'
export const VOCABULARY_NAMES = [...VOCABULARIES.map((v) => v.name), CUSTOM_FIELD_OPTION_VOCABULARY]

export const ANCHOR_LABELS = {
  income: 'Income',
  expense: 'Expense',
  open: 'Open',
  proposal: 'In proposal',
  won: 'Won',
  lost: 'Lost',
}

// Badge tone families (src/lib/statusTone.js); mirrors vocabulary_values_color_check.
export const VOCABULARY_COLORS = [
  'slate', 'blue', 'sky', 'cyan', 'teal', 'emerald', 'green', 'lime',
  'amber', 'orange', 'red', 'rose', 'pink', 'purple', 'violet', 'indigo',
]

export function vocabularyMeta(name) {
  return VOCABULARIES.find((v) => v.name === name) ?? null
}

/**
 * A workspace's Vocabularies from its vocabulary_values rows.
 *   values(name)          every value of a Vocabulary, archived too, in order
 *   active(name, anchor?) the values pickers offer, optionally one Anchor's
 *   find(name, key)       one value, archived included, or null
 *   label(name, key)      its Label; an unknown Key shows as is, none as ''
 */
export function buildVocabularies(rows = []) {
  const groups = {}
  for (const name of VOCABULARY_NAMES) groups[name] = []
  for (const row of rows) (groups[row.vocabulary] ??= []).push(row)
  for (const list of Object.values(groups)) list.sort((a, b) => a.position - b.position)

  const values = (name) => groups[name] ?? []
  const find = (name, key) => values(name).find((v) => v.key === key) ?? null

  return {
    groups,
    values,
    active: (name, anchor) =>
      values(name).filter((v) => !v.is_archived && (anchor == null || v.anchor === anchor)),
    find,
    label: (name, key) => (key == null || key === '' ? '' : find(name, key)?.label ?? String(key)),
  }
}

/** Whether a workspace may add values to this Anchor of the Vocabulary. */
export function canAddTo(meta, anchor) {
  return !meta?.addTo || meta.addTo.includes(anchor)
}

/** Whether a value can be dragged to another place in its section. */
export function canMoveValue(meta, value) {
  return !(meta?.lockSystem && value?.is_system)
}

/** The Internal industry and tier keep their Label (the database refuses a rename). */
export function canRenameValue(value) {
  return !(value?.key === 'internal' && (value.vocabulary === 'industry' || value.vocabulary === 'client_tier'))
}

/** Moves one id to where another sits: the new order after a drag. */
export function moveId(ids, activeId, overId) {
  const from = ids.indexOf(activeId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return ids
  const next = [...ids]
  next.splice(from, 1)
  next.splice(to, 0, activeId)
  return next
}
