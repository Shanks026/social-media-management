import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { createWrapper } from '../test-utils'

// #234 (spec #232): useSubscription() reads agency_profile, agency_plan and
// agency_usage instead of agency_subscriptions, and returns exactly the
// object it returned before the split. The expected object below was
// captured from the hook as it was, reading the single old row.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid' }),
}))

import { __stub as sb } from '@/lib/supabase'
import { useSubscription } from '@/api/useSubscription'

const PROFILE = {
  user_id: 'owner-uid',
  agency_name: 'Northwind Social',
  logo_url: 'https://stub/logo.png',
  logo_horizontal_url: null,
  primary_color: '#6366f1',
  social_links: {},
  industry: 'SaaS',
  platforms: ['instagram'],
  email: 'hello@northwind.test',
  mobile_number: '+91 90000 00000',
  description: 'An agency',
  address: '1 Main St',
  website: 'https://northwind.test',
  signatory_name: 'Owner',
  signatory_designation: 'Founder',
  signature_url: null,
  onboarding_completed_at: '2026-11-20T00:00:00Z',
  onboarding_skipped_steps: ['team'],
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-20T00:00:00Z',
}
const PLAN = {
  user_id: 'owner-uid',
  plan_name: 'trial',
  is_active: true,
  billing_cycle: 'monthly',
  trial_ends_at: '2026-12-10T12:00:00Z',
  subscription_ends_at: null,
  scheduled_for_deletion_at: null,
  max_clients: null,
  max_storage_bytes: 214748364800,
  max_team_members: null,
  proposals_limit: null,
  extra_client_price_inr: null,
  extra_seat_price_inr: null,
  branding_agency_sidebar: true,
  branding_powered_by: false,
  finance_subscriptions: true,
  finance_recurring_invoices: true,
  finance_accrual: true,
  calendar_export: true,
  documents_collections: true,
  campaigns_limit: null,
  reports: true,
  chat: true,
  custom_fields: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
}
const USAGE = {
  user_id: 'owner-uid',
  current_storage_used: 524288000,
  next_invoice_number: 12,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-25T00:00:00Z',
}

function answerAgency() {
  sb.answer('agency_profile', 'select', { data: PROFILE, error: null })
  sb.answer('agency_plan', 'select', { data: PLAN, error: null })
  sb.answer('agency_usage', 'select', { data: USAGE, error: null })
  sb.answer('clients', 'select', { data: { email: 'agency@northwind.test', website: null, address: null }, count: 3, error: null })
  sb.answer('rpc.my_workspace_lock_reason', { data: null, error: null })
}

describe('useSubscription()', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-02T12:00:00Z'))
    answerAgency()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns the same object as before the split', async () => {
    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(EXPECTED)
  })
})

// #254 (ADR 0009): the Campaign limit is stored per Workspace, not derived
// from the Plan's name, so a Superadmin can raise it for one agency.
describe('useSubscription() campaigns_limit', () => {
  beforeEach(() => {
    answerAgency()
  })

  async function subWith(plan) {
    sb.answer('agency_plan', 'select', { data: { ...PLAN, ...plan }, error: null })
    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    return result.current.data
  }

  it("reads the Workspace's own limit", async () => {
    expect((await subWith({ plan_name: 'ignite', campaigns_limit: 8 })).campaigns_limit).toBe(8)
    expect((await subWith({ plan_name: 'ignite', campaigns_limit: 12 })).campaigns_limit).toBe(12)
  })

  it('is unlimited when the Workspace has no limit, whatever the Plan', async () => {
    expect((await subWith({ plan_name: 'ignite', campaigns_limit: null })).campaigns_limit).toBeNull()
  })
})

// #260 (ADR 0009): the database decides whether the Workspace is Locked; the
// hook reads that answer instead of working it out from the dates. The phases
// shown before the lock (warning, critical, grace) still come from the dates.
describe('useSubscription() lock', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-02T12:00:00Z'))
    answerAgency()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function lockedBy(reason, plan = PLAN) {
    sb.answer('agency_plan', 'select', { data: plan, error: null })
    sb.answer('rpc.my_workspace_lock_reason', { data: reason, error: null })
    const { result } = renderHook(() => useSubscription(), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    return result.current.data
  }

  it('locks a trial when the database says its trial ended, whatever the dates say', async () => {
    const sub = await lockedBy('trial_ended')
    expect(sub).toMatchObject({ is_locked: true, lock_reason: 'trial_ended', is_trial_locked: true, is_sub_locked: false })
    expect(sub.trial_phase).toBe('active')
  })

  it('locks a paid Plan when the database says its subscription ended', async () => {
    const sub = await lockedBy('subscription_ended', { ...PLAN, plan_name: 'ignite', subscription_ends_at: '2026-12-20T00:00:00Z' })
    expect(sub).toMatchObject({ is_locked: true, is_trial_locked: false, is_sub_locked: true })
  })

  it('sends a deactivated Workspace to its Plan\'s expired screen', async () => {
    expect(await lockedBy('inactive')).toMatchObject({ is_trial_locked: true, is_sub_locked: false })
    expect(await lockedBy('inactive', { ...PLAN, plan_name: 'velocity' })).toMatchObject({ is_trial_locked: false, is_sub_locked: true })
  })

  it('is not Locked when the database says so, even with an ended trial date', async () => {
    const sub = await lockedBy(null, { ...PLAN, trial_ends_at: '2026-11-20T00:00:00Z' })
    expect(sub).toMatchObject({ is_locked: false, lock_reason: null, is_trial_locked: false, trial_phase: 'expired' })
  })
})

// Captured 2026-12-02 from useSubscription() reading { ...profile, ...usage, ...plan }
// as one agency_subscriptions row, with the clock at 2026-12-02T12:00Z.
const EXPECTED = {
  agency_name: 'Northwind Social',
  logo_url: 'https://stub/logo.png',
  logo_horizontal_url: null,
  plan_name: 'trial',
  branding_agency_sidebar: true,
  branding_powered_by: false,
  basic_whitelabel_enabled: false,
  full_whitelabel_enabled: true,
  finance_recurring_invoices: true,
  finance_subscriptions: true,
  finance_accrual: true,
  calendar_export: true,
  documents_collections: true,
  reports: true,
  campaigns: true,
  chat: true,
  custom_fields: true,
  campaigns_limit: null,
  proposals_limit: null,
  client_count: 3,
  max_clients: null,
  is_client_limit_reached: false,
  max_team_members: null,
  is_trial: true,
  trial_phase: 'active',
  trial_days_remaining: 8,
  trial_ends_at: '2026-12-10T12:00:00Z',
  is_trial_locked: false,
  sub_phase: null,
  sub_days_remaining: null,
  subscription_ends_at: null,
  is_sub_locked: false,
  is_locked: false,
  lock_reason: null,
  deletion_scheduled_at: null,
  is_pending_deletion: false,
  onboarding_completed_at: '2026-11-20T00:00:00Z',
  onboarding_skipped_steps: [
    'team'
  ],
  email: 'agency@northwind.test',
  mobile_number: '+91 90000 00000',
  agency_address: '1 Main St',
  agency_website: 'https://northwind.test',
  signatory_name: 'Owner',
  signatory_designation: 'Founder',
  signature_url: null,
  currency: null,
  locale: null,
  storage_display: {
    usage_value: '500.0',
    usage_unit: 'MB',
    max_value: '200',
    max_unit: 'GB',
    percent: 0.244140625,
    remaining_label: '199.5 GB remaining'
  }
}
