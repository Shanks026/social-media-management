// Presentation for statuses: tone (colours) and icon, per entity (#77).
// Labels come from the entity's domain module (src/lib/domain/*), never from
// here. Tailwind needs literal class names, so every class below is spelled out.
import {
  Pencil,
  Send,
  MessageSquareWarning,
  ShieldCheck,
  Clock,
  CheckCircle2,
  CircleDashed,
  CalendarClock,
  PackageCheck,
  UploadCloud,
  Archive,
  PlayCircle,
  PauseCircle,
} from 'lucide-react'
import * as deliverable from '@/lib/domain/deliverableStatus'

// One entry per colour family. hex: charts and PDFs. badge: pill. soft: a
// lighter tint with its hover, for calendar events. dot: small
// round marker (version history). border: calendar cell edge. swatch: legend.
const TONES = {
  blue: { hex: '#3b82f6', badge: 'bg-blue-100 text-blue-800 dark:bg-blue-500/10 dark:text-blue-400', dot: 'bg-blue-500', border: 'border-l-blue-600', swatch: 'bg-blue-600', hover: 'hover:bg-blue-200 dark:hover:bg-blue-500/20', soft: 'bg-blue-50 text-blue-800 hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/15' },
  amber: { hex: '#f59e0b', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-400', dot: 'bg-amber-500', border: 'border-l-amber-600', swatch: 'bg-amber-600', hover: 'hover:bg-amber-200 dark:hover:bg-amber-500/20', soft: 'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15' },
  rose: { hex: '#f43f5e', badge: 'bg-rose-100 text-rose-800 dark:bg-rose-500/10 dark:text-rose-400', dot: 'bg-rose-500', border: 'border-l-rose-600', swatch: 'bg-rose-600', hover: 'hover:bg-rose-200 dark:hover:bg-rose-500/20', soft: 'bg-rose-50 text-rose-800 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/15' },
  violet: { hex: '#8b5cf6', badge: 'bg-violet-100 text-violet-800 dark:bg-violet-500/10 dark:text-violet-400', dot: 'bg-violet-500', border: 'border-l-violet-600', swatch: 'bg-violet-600', hover: 'hover:bg-violet-200 dark:hover:bg-violet-500/20', soft: 'bg-violet-50 text-violet-800 hover:bg-violet-100 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/15' },
  orange: { hex: '#f97316', badge: 'bg-orange-100 text-orange-800 dark:bg-orange-500/10 dark:text-orange-400', dot: 'bg-orange-500', border: 'border-l-orange-600', swatch: 'bg-orange-600', hover: 'hover:bg-orange-200 dark:hover:bg-orange-500/20', soft: 'bg-orange-50 text-orange-800 hover:bg-orange-100 dark:bg-orange-500/10 dark:text-orange-300 dark:hover:bg-orange-500/15' },
  green: { hex: '#22c55e', badge: 'bg-green-100 text-green-800 dark:bg-green-500/10 dark:text-green-400', dot: 'bg-green-500', border: 'border-l-green-600', swatch: 'bg-green-600', hover: 'hover:bg-green-200 dark:hover:bg-green-500/20', soft: 'bg-green-50 text-green-800 hover:bg-green-100 dark:bg-green-500/10 dark:text-green-300 dark:hover:bg-green-500/15' },
  pink: { hex: '#ec4899', badge: 'bg-pink-100 text-pink-800 dark:bg-pink-500/10 dark:text-pink-400', dot: 'bg-pink-500', border: 'border-l-pink-600', swatch: 'bg-pink-600', hover: 'hover:bg-pink-200 dark:hover:bg-pink-500/20', soft: 'bg-pink-50 text-pink-800 hover:bg-pink-100 dark:bg-pink-500/10 dark:text-pink-300 dark:hover:bg-pink-500/15' },
  purple: { hex: '#a855f7', badge: 'bg-purple-100 text-purple-800 dark:bg-purple-500/10 dark:text-purple-400', dot: 'bg-purple-500', border: 'border-l-purple-600', swatch: 'bg-purple-600', hover: 'hover:bg-purple-200 dark:hover:bg-purple-500/20', soft: 'bg-purple-50 text-purple-800 hover:bg-purple-100 dark:bg-purple-500/10 dark:text-purple-300 dark:hover:bg-purple-500/15' },
  teal: { hex: '#14b8a6', badge: 'bg-teal-100 text-teal-800 dark:bg-teal-500/10 dark:text-teal-400', dot: 'bg-teal-500', border: 'border-l-teal-600', swatch: 'bg-teal-600', hover: 'hover:bg-teal-200 dark:hover:bg-teal-500/20', soft: 'bg-teal-50 text-teal-800 hover:bg-teal-100 dark:bg-teal-500/10 dark:text-teal-300 dark:hover:bg-teal-500/15' },
  lime: { hex: '#84cc16', badge: 'bg-lime-100 text-lime-800 dark:bg-lime-500/10 dark:text-lime-400', dot: 'bg-lime-500', border: 'border-l-lime-600', swatch: 'bg-lime-600', hover: 'hover:bg-lime-200 dark:hover:bg-lime-500/20', soft: 'bg-lime-50 text-lime-800 hover:bg-lime-100 dark:bg-lime-500/10 dark:text-lime-300 dark:hover:bg-lime-500/15' },
  emerald: { hex: '#10b981', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-400', dot: 'bg-emerald-500', border: 'border-l-emerald-600', swatch: 'bg-emerald-600', hover: 'hover:bg-emerald-200 dark:hover:bg-emerald-500/20', soft: 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/15' },
  indigo: { hex: '#6366f1', badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-400', dot: 'bg-indigo-500', border: 'border-l-indigo-600', swatch: 'bg-indigo-600', hover: 'hover:bg-indigo-200 dark:hover:bg-indigo-500/20', soft: 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/15' },
  red: { hex: '#ef4444', badge: 'bg-red-100 text-red-800 dark:bg-red-500/10 dark:text-red-400', dot: 'bg-red-500', border: 'border-l-red-600', swatch: 'bg-red-600', hover: 'hover:bg-red-200 dark:hover:bg-red-500/20', soft: 'bg-red-50 text-red-800 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15' },
  sky: { hex: '#0ea5e9', badge: 'bg-sky-100 text-sky-800 dark:bg-sky-500/10 dark:text-sky-400', dot: 'bg-sky-500', border: 'border-l-sky-600', swatch: 'bg-sky-600', hover: 'hover:bg-sky-200 dark:hover:bg-sky-500/20', soft: 'bg-sky-50 text-sky-800 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-300 dark:hover:bg-sky-500/15' },
  cyan: { hex: '#06b6d4', badge: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-400', dot: 'bg-cyan-500', border: 'border-l-cyan-600', swatch: 'bg-cyan-600', hover: 'hover:bg-cyan-200 dark:hover:bg-cyan-500/20', soft: 'bg-cyan-50 text-cyan-800 hover:bg-cyan-100 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:bg-cyan-500/15' },
  slate: { hex: '#94a3b8', badge: 'bg-slate-100 text-slate-800 dark:bg-slate-500/20 dark:text-slate-400', dot: 'bg-slate-400', border: 'border-l-slate-500', swatch: 'bg-slate-500', hover: 'hover:bg-slate-200 dark:hover:bg-slate-500/20', soft: 'bg-slate-50 text-slate-800 hover:bg-slate-100 dark:bg-slate-500/10 dark:text-slate-300 dark:hover:bg-slate-500/15' },
}

/** Classes for one colour family by name ('blue', 'green', ...), or undefined. */
export function toneClasses(name) {
  return TONES[name]
}

const t = (tone, icon, extra) => ({ ...TONES[tone], tone, icon, ...extra })

// ── Status rings (StatusIcon, StatusBadge) ─────────────────────────────────
// Icons colour a status by its phase, not its own hue: six phases instead of a
// colour per status, so a colour means one thing everywhere. The per-status
// hues above stay for charts and calendar blocks. `shape` is what StatusIcon
// draws: a dashed or empty ring, a pie filled to `fill` (where the status sits
// in its flow), a pause, or a filled check / alert / x / minus.
export const PHASES = {
  idle: { label: 'Not started', tone: 'slate', text: 'text-zinc-400 dark:text-zinc-500' },
  working: { label: 'With us', tone: 'amber', text: 'text-amber-500' },
  waiting: { label: 'With the client', tone: 'blue', text: 'text-blue-500' },
  done: { label: 'Approved or done', tone: 'green', text: 'text-green-500' },
  attention: { label: 'Needs you', tone: 'red', text: 'text-red-500' },
  closed: { label: 'Closed', tone: 'slate', text: 'text-zinc-400 dark:text-zinc-500' },
}

const ring = (phase, shape, fill = 0) => ({ ring: { phase, shape, fill } })
const FALLBACK_RING = { phase: 'idle', shape: 'ring', fill: 0 }

/** How StatusIcon draws a status: { phase, shape, fill, tone, text }. */
export function statusRing(entity, status) {
  const r = BY_ENTITY[entity]?.[status]?.ring ?? FALLBACK_RING
  return { ...r, ...PHASES[r.phase] }
}

const BY_ENTITY = {
  deliverable: {
    DRAFT: t('blue', Pencil, ring('idle', 'dashed')),
    SUBMITTED: t('amber', Send, ring('working', 'pie', 0.25)),
    CHANGES_REQUESTED: t('rose', MessageSquareWarning, { pulse: true, ...ring('attention', 'alert') }),
    READY: t('violet', ShieldCheck, ring('working', 'pie', 0.5)),
    PENDING_APPROVAL: t('orange', Clock, ring('waiting', 'pie', 0.75)),
    APPROVED: t('green', CheckCircle2, ring('done', 'pie', 0.875)),
    NEEDS_REVISION: t('pink', CircleDashed, { pulse: true, ...ring('attention', 'alert') }),
    SCHEDULED: t('purple', CalendarClock, ring('done', 'pie', 0.875)),
    DELIVERED: t('teal', PackageCheck, ring('done', 'check')),
    PARTIALLY_PUBLISHED: t('lime', UploadCloud, ring('done', 'pie', 1)),
    PUBLISHED: t('emerald', UploadCloud, ring('done', 'check')),
    ARCHIVED: t('slate', Archive, ring('closed', 'minus')),
  },
  client: {
    ACTIVE: t('green', PlayCircle, ring('done', 'pie', 1)),
    PAUSED: t('amber', PauseCircle, ring('working', 'pause')),
    ARCHIVED: t('slate', Archive, ring('closed', 'minus')),
  },
  invoice: {
    DRAFT: t('blue', undefined, ring('idle', 'dashed')),
    SENT: t('sky', UploadCloud, ring('waiting', 'pie', 0.5)),
    PAID: t('emerald', undefined, ring('done', 'check')),
    OVERDUE: t('rose', undefined, ring('attention', 'alert')),
    VOID: t('slate', undefined, ring('closed', 'x')),
  },
  transaction: {
    PAID: t('emerald', undefined, ring('done', 'check')),
    PENDING: t('amber', undefined, ring('waiting', 'pie', 0.5)),
    OVERDUE: t('rose', undefined, ring('attention', 'alert')),
  },
  proposal: {
    DRAFT: t('slate', undefined, ring('idle', 'dashed')),
    SENT: t('blue', undefined, ring('waiting', 'pie', 0.5)),
    VIEWED: t('violet', undefined, ring('waiting', 'pie', 0.75)),
    ACCEPTED: t('green', undefined, ring('done', 'check')),
    DECLINED: t('red', undefined, ring('closed', 'x')),
    CHANGES_REQUESTED: t('orange', undefined, ring('attention', 'alert')),
    EXPIRED: t('amber', undefined, ring('attention', 'alert')),
    ARCHIVED: t('slate', undefined, ring('closed', 'minus')),
  },
  campaign: {
    ACTIVE: t('emerald', undefined, ring('working', 'pie', 0.5)),
    COMPLETED: t('blue', undefined, ring('done', 'check')),
    ARCHIVED: t('slate', undefined, ring('closed', 'minus')),
  },
  task: {
    TODO: t('blue', undefined, ring('idle', 'ring')),
    IN_PROGRESS: t('amber', undefined, ring('working', 'pie', 0.5)),
    COMPLETED: t('emerald', undefined, ring('done', 'check')),
    ARCHIVED: t('slate', undefined, ring('closed', 'minus')),
  },
  taskPriority: {
    LOW: t('emerald'),
    NORMAL: t('slate'),
    HIGH: t('amber'),
    URGENT: t('red'),
  },
  cadence: {
    MONTHLY: t('cyan'),
    QUARTERLY: t('teal'),
    YEARLY: t('violet'),
  },
}

const FALLBACK = t('slate')

/** Tone and icon for a status of an entity; a neutral slate tone if unknown. */
export function statusTone(entity, status) {
  return BY_ENTITY[entity]?.[status] ?? FALLBACK
}

// ── Deliverable charts ────────────────────────────────────────────────────
// Stored + derived statuses in render order; ARCHIVED is left out of charts.
export const CHART_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'READY',
  'PENDING_APPROVAL',
  'APPROVED',
  'NEEDS_REVISION',
  'SCHEDULED',
  'DELIVERED',
  deliverable.PARTIALLY_PUBLISHED,
  'PUBLISHED',
]

// Charts key their series by display name with spaces (PENDING_APPROVAL → 'PENDING APPROVAL').
const chartName = (key) => key.replace(/_/g, ' ')

/** Stored status → chart series name. */
export const STATUS_DISPLAY_MAP = Object.fromEntries(
  CHART_STATUSES.map((k) => [k, chartName(k)]),
)

/** Chart series names, in render order. */
export const ALLOWED_CHART_STATUSES = CHART_STATUSES.map(chartName)

/** recharts/shadcn ChartContainer config keyed by series name. */
export const DELIVERABLE_CHART_CONFIG = Object.fromEntries(
  CHART_STATUSES.map((k) => [
    chartName(k),
    { label: deliverable.statusLabel(k), color: statusTone('deliverable', k).hex },
  ]),
)

/** Calendar cell edge classes for a Deliverable status (pulses while it needs action). */
export function deliverableEdge(status) {
  const tone = statusTone('deliverable', status)
  return `${tone.border}${tone.pulse ? ' animate-pulse' : ''}`
}
