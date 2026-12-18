// What the dashboard's Needs attention list holds: pure functions over rows
// the hooks already loaded. Each item is { id, reason, tone, title, client?,
// amount?, date, to }. `date` is the day it was or is due.
import { addDays, endOfDay, format } from 'date-fns'
import { displayStatus, isLate } from '@/lib/domain/deliverableStatus'
import { displayStatus as proposalDisplayStatus } from '@/lib/domain/proposalStatus'
import { stageAnchor } from '@/lib/domain/prospectStages'

/** Proposals this close to their valid-until date are worth a nudge. */
const PROPOSAL_WARNING_DAYS = 3

const day = (date) => format(date, 'yyyy-MM-dd')
// Invoice and Proposal dates are days with no time, so compare them as text.
const onDay = (value) => String(value).slice(0, 10)
// Rows without a date go last.
const byDateKey = (key) => (a, b) => String(a[key] ?? '9999').localeCompare(String(b[key] ?? '9999'))

/** A sent invoice past its due date, whether or not it was marked Overdue yet. */
export function isInvoiceOverdue(invoice, now = new Date()) {
  if (invoice.status === 'OVERDUE') return true
  return invoice.status === 'SENT' && !!invoice.due_date && onDay(invoice.due_date) < day(now)
}

/** Sent invoices still to be paid, the soonest due first. */
export function unpaidInvoices(invoices) {
  return invoices.filter((i) => i.status === 'SENT' || i.status === 'OVERDUE').sort(byDateKey('due_date'))
}

export const isTaskOverdue = (task, now = new Date()) => !!task.due_at && new Date(task.due_at) < now

const deliverableItem = (post, reason, tone) => ({
  id: `deliverable-${post.id}`,
  reason,
  tone,
  title: post.title || 'Untitled',
  client: { name: post.client_name, logo_url: post.client_logo },
  date: post.target_date,
  to: `/clients/${post.client_id}/deliverables/${post.version_id}`,
})

/** The caller's own overdue tasks (not ones they raised for others). */
const overdueTaskItems = (tasks, userId, now) =>
  tasks
    .filter((t) => t.assigned_to === userId && isTaskOverdue(t, now))
    .map((t) => ({
      id: `task-${t.id}`,
      reason: 'Task overdue',
      tone: 'red',
      title: t.title,
      date: t.due_at,
      to: `/tasks/${t.id}`,
    }))

// Every kind shows a few items before any kind shows the rest, so ten late
// deliverables never hide the one overdue invoice.
function interleave(groups, each = 2) {
  const sorted = groups.map((g) => [...g].sort(byDateKey('date')))
  return [...sorted.flatMap((g) => g.slice(0, each)), ...sorted.flatMap((g) => g.slice(each))]
}

/** An Owner's or Admin's list: the whole workspace, and their own late tasks. */
export function adminAttention({ posts, tasks, invoices, proposals, prospects, vocabularies, userId, now = new Date() }) {
  const revisions = []
  const reviews = []
  const late = []
  for (const post of posts) {
    const status = displayStatus(post)
    if (status === 'NEEDS_REVISION') revisions.push(deliverableItem(post, 'Client asked for changes', 'pink'))
    else if (status === 'SUBMITTED') reviews.push(deliverableItem(post, 'To review', 'amber'))
    else if (isLate(post, now)) late.push(deliverableItem(post, 'Late', 'red'))
  }

  const overdueInvoices = invoices
    .filter((i) => isInvoiceOverdue(i, now))
    .map((i) => ({
      id: `invoice-${i.id}`,
      reason: 'Invoice overdue',
      tone: 'red',
      title: i.invoice_number,
      client: i.client,
      amount: i.total,
      date: i.due_date,
      to: '/finance/invoices',
    }))

  const soon = day(addDays(now, PROPOSAL_WARNING_DAYS))
  const openProposals = proposals.flatMap((p) => {
    const item = { id: `proposal-${p.id}`, title: p.title, date: p.valid_until, to: `/proposals/${p.id}` }
    const status = proposalDisplayStatus(p, now)
    if (status === 'CHANGES_REQUESTED') return [{ ...item, reason: 'Proposal changes requested', tone: 'pink' }]
    if ((status === 'SENT' || status === 'VIEWED') && p.valid_until && onDay(p.valid_until) <= soon) {
      return [{ ...item, reason: 'Proposal expires soon', tone: 'amber' }]
    }
    return []
  })

  const followUps = prospects
    .filter((p) => p.next_followup_at && new Date(p.next_followup_at) <= endOfDay(now))
    .filter((p) => ['open', 'proposal'].includes(stageAnchor(vocabularies, p.stage)))
    .map((p) => ({
      id: `prospect-${p.id}`,
      reason: 'Follow up',
      tone: 'blue',
      title: p.business_name,
      date: p.next_followup_at,
      to: `/prospects/${p.id}`,
    }))

  return interleave([
    revisions,
    reviews,
    overdueInvoices,
    late,
    overdueTaskItems(tasks, userId, now),
    openProposals,
    followUps,
  ])
}

/** A Member's list: only their own work. */
export function memberAttention({ posts, tasks, userId, now = new Date() }) {
  const changes = []
  const late = []
  for (const post of posts.filter((p) => p.created_by === userId)) {
    if (displayStatus(post) === 'CHANGES_REQUESTED') changes.push(deliverableItem(post, 'Changes requested', 'rose'))
    else if (isLate(post, now)) late.push(deliverableItem(post, 'Late', 'red'))
  }
  return interleave([changes, overdueTaskItems(tasks, userId, now), late])
}
