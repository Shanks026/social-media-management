// Refusals from the database (ADR 0009): SQLSTATE P0001, a stable key as the
// message and readable text in the detail. readRefusal() turns one into what a
// Member sees, so no mutation needs its own error class. The keys are a public
// contract shared with MCP clients: a key never changes meaning.

const LIMIT_MESSAGES = {
  clients: "You've reached your Plan's limit of Clients. Upgrade your Plan to add more.",
  proposals: "You've reached your Plan's limit of active Proposals. Archive one or upgrade your Plan.",
  campaigns: "You've reached your Plan's limit of Campaigns. Archive one or upgrade your Plan.",
  seats: 'Every seat on your Plan is taken. Upgrade your Plan to add Members.',
  storage: "This upload would pass your Plan's storage limit. Delete files or upgrade your Plan.",
}

const FEATURE_NAMES = {
  reports: 'Reports',
  documents_collections: 'document collections',
  finance_recurring_invoices: 'Recurring invoices',
  finance_subscriptions: 'Recurring expenses',
  chat: 'Chat',
  custom_fields: 'Custom fields',
}

const KEY = /^(plan_limit|plan_feature|field_locked):[a-z_]+$|^(plan_locked|not_allowed|invalid_transition|vocabulary_value_in_use|invalid_vocabulary_value|invalid_custom_field_value|custom_field_in_use)$/

function messageFor(key, detail) {
  const [kind, subject] = key.split(':')
  switch (kind) {
    case 'plan_limit':
      return LIMIT_MESSAGES[subject] ?? "You've reached a limit of your Plan. Upgrade your Plan to add more."
    case 'plan_feature':
      return `Your Plan doesn't include ${FEATURE_NAMES[subject] ?? 'this feature'}. Upgrade your Plan to use it.`
    case 'plan_locked':
      // The detail says why: the trial or subscription ended, or (on a
      // public link) that the link is temporarily unavailable.
      return detail || 'Your workspace is locked until its Plan is renewed. You can still view and export your data.'
    case 'not_allowed':
      return detail || "You don't have permission to do that."
    case 'invalid_transition':
      return detail || "This can't change from its current status."
    case 'field_locked':
      return detail || "This field can't change at this status."
    case 'vocabulary_value_in_use':
      return detail || 'Records still use this value. Archive it instead.'
    case 'invalid_vocabulary_value':
      return detail || "That choice isn't in this workspace's list. Pick another one."
    case 'invalid_custom_field_value':
      return detail || "That value doesn't fit this field."
    case 'custom_field_in_use':
      return detail || 'Records still hold values for this field. Archive it instead.'
    default:
      return detail
  }
}

/**
 * Reads a refusal out of an error from supabase-js.
 * @returns {{ key: string, detail: string, message: string } | null} null when
 *   the error isn't a refusal (a network error, a constraint violation, an old
 *   English message).
 */
export function readRefusal(error) {
  // The Storage API hides the key: a trigger's refusal comes back as
  // "database error, code: P0001" (HTTP 500). On an upload that is the storage
  // limit (#257); a Locked workspace never reaches an upload screen.
  if (error?.name === 'StorageApiError' && /\bcode: P0001\b/.test(error.message ?? '')) {
    return { key: 'plan_limit:storage', detail: '', message: messageFor('plan_limit:storage', '') }
  }
  if (!error || error.code !== 'P0001' || !KEY.test(error.message ?? '')) return null
  const detail = error.details ?? ''
  return { key: error.message, detail, message: messageFor(error.message, detail) }
}

/**
 * A refusal as an Error a toast can show as is (`err.message`), with `key` and
 * `detail` kept for callers that branch on the key. Any other error is
 * returned unchanged. useApiMutation rethrows every mutation error through it.
 */
export function asReadableError(error) {
  const refusal = readRefusal(error)
  if (!refusal) return error
  return Object.assign(new Error(refusal.message, { cause: error }), {
    key: refusal.key,
    detail: refusal.detail,
  })
}

/** What to show for any mutation error: the refusal's message, or the error's own. */
export function errorMessage(error, fallback = 'Something went wrong') {
  return readRefusal(error)?.message ?? error?.message ?? fallback
}
