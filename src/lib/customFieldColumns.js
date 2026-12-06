// Which Custom field columns a list table shows (#323, spec #317): a choice
// each person makes for themself, remembered in the browser per workspace
// and record type. Pure helpers over a Storage-like object.

export function columnStorageKey({ userId, workspaceId, recordType }) {
  return `tercero.customFieldColumns.${workspaceId}.${userId}.${recordType}`
}

/**
 * The remembered field Keys, in order. With `fields`, only active fields of
 * that list are kept; without, every remembered Key is.
 */
export function readColumnChoice(storage, key, fields) {
  let keys = []
  try {
    const parsed = JSON.parse(storage?.getItem(key) ?? '[]')
    if (Array.isArray(parsed)) keys = parsed
  } catch {
    keys = []
  }
  if (!fields) return keys.filter((k) => typeof k === 'string')
  const active = new Set(fields.filter((f) => !f.is_archived).map((f) => f.key))
  return keys.filter((k) => active.has(k))
}

export function writeColumnChoice(storage, key, keys) {
  try {
    storage?.setItem(key, JSON.stringify(keys))
  } catch {
    // Storage full or blocked: the choice lasts for this page only.
  }
}
