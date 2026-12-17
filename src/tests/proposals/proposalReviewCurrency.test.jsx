import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// #298 (spec #293, ADR 0013): the public Proposal page formats its amounts in
// the Workspace currency and locale that get_proposal_by_token returns. Only
// the Supabase client is replaced; the page needs no sign-in.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

import { __stub as sb } from '@/lib/supabase'
import { fetchProposalByToken } from '@/api/proposals'
import ProposalReview from '@/pages/proposals/ProposalReview'

const row = (extra = {}) => ({
  id: 'p1',
  title: 'Spring retainer',
  status: 'VIEWED',
  agency_name: 'Northwind Social',
  client_name: 'Acme',
  proposal_type: 'builder',
  file_url: null,
  line_items: [
    { id: 'li1', description: 'Content calendar', amount: 1500, sort_order: 0 },
    { id: 'li2', description: 'Reels', amount: 2500, sort_order: 1 },
  ],
  total_value: 4000,
  branding_agency_sidebar: false,
  branding_powered_by: true,
  currency: 'USD',
  locale: 'en-US',
  ...extra,
})

beforeEach(() => sb.reset?.())

describe('fetchProposalByToken', () => {
  it('passes the Workspace currency and locale through as money', async () => {
    sb.answer('rpc.get_proposal_by_token', { data: [row({ currency: 'EUR', locale: 'de-DE' })], error: null })
    const proposal = await fetchProposalByToken('tok')
    expect(proposal.money).toEqual({ currency: 'EUR', locale: 'de-DE' })
  })
})

describe('ProposalReview', () => {
  it('shows a USD / en-US Proposal in dollars', async () => {
    sb.answer('rpc.get_proposal_by_token', { data: [row()], error: null })
    render(
      <MemoryRouter initialEntries={['/proposal/tok']}>
        <Routes>
          <Route path="/proposal/:token" element={<ProposalReview />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('$1,500')).toBeInTheDocument()
    expect(screen.getByText('$2,500')).toBeInTheDocument()
    expect(screen.getByText('$4,000')).toBeInTheDocument()
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument()
  })
})
