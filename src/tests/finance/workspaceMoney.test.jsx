import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createWrapper } from '../test-utils'

// #295 (ADR 0013): screens write the agency's money in the Workspace
// currency and locale from the Agency profile, and in INR / en-IN until the
// profile has loaded.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid' }),
}))

vi.mock('@/api/invoices', () => ({
  useInvoices: () => ({
    data: [{
      id: 'inv-1',
      invoice_number: 'INV-001',
      issue_date: '2026-12-01',
      total: 1234567,
      status: 'SENT',
      client: { name: 'Acme', is_internal: false },
    }],
    isLoading: false,
  }),
}))

import { __stub as sb } from '@/lib/supabase'
import DashboardInvoiceTable from '@/pages/dashboard/DashboardInvoiceTable'

const norm = (s) => s.replace(/\s/g, ' ')

function answerAgency(profile) {
  sb.answer('agency_profile', 'select', profile)
  sb.answer('agency_plan', 'select', { data: { user_id: 'owner-uid', plan_name: 'velocity', max_storage_bytes: 1 }, error: null })
  sb.answer('agency_usage', 'select', { data: { user_id: 'owner-uid', current_storage_used: 0 }, error: null })
  sb.answer('clients', 'select', { data: null, count: 0, error: null })
  sb.answer('rpc.my_workspace_lock_reason', { data: null, error: null })
}

function renderScreen() {
  const Wrapper = createWrapper()
  render(<Wrapper><MemoryRouter><DashboardInvoiceTable /></MemoryRouter></Wrapper>)
}

describe('useWorkspaceMoney() on a money screen', () => {
  beforeEach(() => sb.reset())

  it('shows amounts in the Workspace currency and number format', async () => {
    answerAgency({ data: { user_id: 'owner-uid', currency: 'USD', locale: 'en-US' }, error: null })
    renderScreen()
    expect(await screen.findByText((text) => norm(text) === '$1,234,567')).toBeInTheDocument()
  })

  it('shows rupees while the Agency profile is loading', () => {
    answerAgency(() => new Promise(() => {}))
    renderScreen()
    expect(screen.getByText((text) => norm(text) === '₹12,34,567')).toBeInTheDocument()
  })

  it('shows rupees when the profile has no currency yet', async () => {
    answerAgency({ data: { user_id: 'owner-uid' }, error: null })
    renderScreen()
    expect(await screen.findByText((text) => norm(text) === '₹12,34,567')).toBeInTheDocument()
  })
})
