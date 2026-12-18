// Deliverable (post_versions.status) vocabulary: ADR 0006.
// Pure domain module: no JSX, icons or colours (those live in StatusBadge).
//
// STATUSES mirrors the post_versions_status_check constraint; the drift test
// in src/tests/domain/statusDrift.test.js fails if the two disagree.
import { labeler } from './labeler'

/** The stored statuses, in lifecycle order. */
export const STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'READY',
  'PENDING_APPROVAL',
  'NEEDS_REVISION',
  'APPROVED',
  'SCHEDULED',
  'PUBLISHED',
  'DELIVERED',
  'ARCHIVED',
]

/** Derived, never stored: some but not all platforms are live. */
export const PARTIALLY_PUBLISHED = 'PARTIALLY_PUBLISHED'

/**
 * Statuses a non-admin Member may delete their own Deliverable in. Everything
 * from READY onward is a committed agency or Client action. Mirrors the
 * posts_workspace_delete RLS policy, which is the real gate.
 */
export const DELETABLE_STATUSES = ['DRAFT', 'SUBMITTED', 'ARCHIVED']

/**
 * Statuses in which an Owner/Admin may change a Deliverable's content and
 * media: everything before it goes to the Client. From PENDING_APPROVAL on,
 * changes go through a new Version. A Member may edit only while drafting and
 * when an Owner/Admin requested changes. The prevent_illegal_updates trigger
 * enforces the same rule.
 */
export const CONTENT_EDITABLE_STATUSES = ['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY']
const MEMBER_CONTENT_EDITABLE_STATUSES = ['DRAFT', 'CHANGES_REQUESTED']

/** Whether the caller may open a Deliverable's edit form in this status. */
export function canEditContent(status = 'DRAFT', { isAdmin }) {
  return (isAdmin ? CONTENT_EDITABLE_STATUSES : MEMBER_CONTENT_EDITABLE_STATUSES).includes(status)
}

// The status tabs a Deliverable list offers, in the order the lists show them.
const FILTER_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'READY',
  'PENDING_APPROVAL',
  'APPROVED',
  'SCHEDULED',
  'NEEDS_REVISION',
  PARTIALLY_PUBLISHED,
  'DELIVERED',
  'PUBLISHED',
  'ARCHIVED',
]

// Client approval never happens on the Internal Account.
const CLIENT_APPROVAL_ONLY = ['PENDING_APPROVAL', 'NEEDS_REVISION']

/** The statuses a Deliverable list can filter by; `internal` for the Internal Account. */
export function filterStatuses({ internal = false } = {}) {
  return internal ? FILTER_STATUSES.filter((s) => !CLIENT_APPROVAL_ONLY.includes(s)) : FILTER_STATUSES
}

const LABELS = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  CHANGES_REQUESTED: 'Changes Requested',
  READY: 'Ready',
  PENDING_APPROVAL: 'Awaiting Approval',
  NEEDS_REVISION: 'Needs Revision',
  APPROVED: 'Approved',
  SCHEDULED: 'Scheduled',
  PUBLISHED: 'Published',
  DELIVERED: 'Delivered',
  ARCHIVED: 'Archived',
  [PARTIALLY_PUBLISHED]: 'Partially Published',
}

// What a Client reads (reports, PDFs). Internal review is invisible to them.
const CLIENT_LABELS = {
  ...LABELS,
  DRAFT: 'In Progress',
  SUBMITTED: 'In Progress',
  CHANGES_REQUESTED: 'In Progress',
  READY: 'In Progress',
  NEEDS_REVISION: 'In Revision',
}

/** Internal label for a stored or display status. */
export const statusLabel = labeler(LABELS)

/** Client-facing label for a stored or display status. */
export const clientStatusLabel = labeler(CLIENT_LABELS)

/**
 * The status to show for a Version: its stored status, unless per-platform
 * schedules say it is fully or partially published.
 */
export function displayStatus(version) {
  if (!version?.platform_schedules) return version?.status
  const entries = Object.values(version.platform_schedules)
  if (!entries.length) return version.status
  const publishedCount = entries.filter((e) => e.published_at).length
  if (publishedCount === 0) return version.status
  if (publishedCount === entries.length) return 'PUBLISHED'
  return PARTIALLY_PUBLISHED
}

// Nothing is left to do on these.
const FINISHED_STATUSES = ['PUBLISHED', 'DELIVERED', 'ARCHIVED']

/** Whether work remains on a Version (by display status). */
export const isUnfinished = (version) => !FINISHED_STATUSES.includes(displayStatus(version))

/** Whether a Version is past its target date with work remaining. */
export function isLate(version, now = new Date()) {
  return !!version?.target_date && new Date(version.target_date) < now && isUnfinished(version)
}

/**
 * Client-facing breakdown of a { status: count } object: counts that share a
 * client label (internal review stages all read "In Progress") are summed.
 * Returns [label, count] pairs in first-seen order, zeros dropped.
 */
export function clientStatusCounts(byStatus = {}) {
  const totals = new Map()
  for (const [status, count] of Object.entries(byStatus)) {
    if (!count) continue
    const label = clientStatusLabel(status)
    totals.set(label, (totals.get(label) ?? 0) + count)
  }
  return [...totals.entries()]
}

/**
 * Status-filter predicate that agrees with what the calendar cells show:
 * compares the derived display status, not the raw stored one (B9).
 */
export function matchesPublishStatus(version, statusFilter) {
  return statusFilter === 'all' || displayStatus(version) === statusFilter
}
