import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'
import { statusOptions } from '../toolbarHelpers'

// #315 (spec #311): the Prospects page reads the pipeline by section (Anchor),
// not by named Stages; its Stage filter follows the workspace's order and
// keeps an archived Stage while Prospects sit in it; Convert to Client follows
// the won Anchor.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ workspaceUserId: 'owner-1', user: { id: 'owner-1' }, userRole: 'owner', userPermissions: null }),
}))
vi.mock('@/lib/workspace', () => ({ resolveWorkspace: async () => ({ workspaceUserId: 'owner-1' }) }))

import { __stub as sb } from '@/lib/supabase'
import ProspectsPage from '@/pages/prospects/ProspectsPage'
import ProspectDetailPage from '@/pages/prospects/ProspectDetailPage'
import { HeaderProvider } from '@/components/misc/header-context'

const stage = (key, label, position, anchor, extra = {}) => ({
  id: key, vocabulary: 'prospect_stage', key, label, color: 'blue', anchor, position,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

// Renamed and added Stages; one archived Stage still holds a Prospect, another holds none.
const STAGES = [
  stage('new', 'Fresh lead', 0, 'open'),
  stage('pitch_meeting', 'Pitch meeting', 1, 'open'),
  stage('contacted', 'Contacted', 2, 'open', { is_archived: true }),
  stage('follow_up', 'Follow-up', 3, 'open', { is_archived: true }),
  stage('proposal_sent', 'Proposal out', 4, 'proposal', { is_system: true }),
  stage('negotiation', 'Negotiation', 5, 'proposal'),
  stage('won', 'Signed', 6, 'won', { is_system: true }),
  stage('lost', 'Lost', 7, 'lost', { is_system: true }),
]

const prospect = (id, stageKey, extra = {}) => ({
  id, user_id: 'owner-1', business_name: `Lead ${id}`, stage: stageKey, source: 'manual',
  created_at: '2026-12-01T00:00:00Z', converted_client_id: null, ...extra,
})

const PROSPECTS = [
  prospect('a', 'new'),
  prospect('b', 'pitch_meeting'),
  prospect('c', 'contacted'),
  prospect('d', 'proposal_sent'),
  prospect('e', 'negotiation'),
  prospect('f', 'negotiation'),
  prospect('g', 'won'),
  prospect('h', 'won', { converted_client_id: 'client-1' }),
  prospect('i', 'lost'),
]

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('vocabulary_values', 'select', { data: STAGES, error: null })
  sb.answer('prospects', 'select', { data: PROSPECTS, error: null })
})

function renderAt(path, element, route) {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={[path]}>
        <HeaderProvider>
          <Routes>
            <Route path={route ?? path} element={element} />
          </Routes>
        </HeaderProvider>
      </MemoryRouter>
    </Wrapper>,
  )
}

const tile = (label) => screen.getByText(label, { selector: 'p' }).nextSibling.textContent

describe('the Prospects page by Anchor', () => {
  it('counts Open, In proposal and Won Prospects whatever the Stages are called', async () => {
    renderAt('/prospects', <ProspectsPage />)
    await screen.findByText('Lead a')
    await waitFor(() => expect(tile('Open')).toBe('3'))
    expect(tile('Total')).toBe('9')
    expect(tile('In proposal')).toBe('3')
    expect(tile('Won')).toBe('2')
    expect(screen.queryByText('Discovery Call', { selector: 'p' })).not.toBeInTheDocument()
  })

  it("filters by the workspace's Stages in order, keeping an archived Stage that holds Prospects", async () => {
    renderAt('/prospects', <ProspectsPage />)
    await screen.findByText('Lead a')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toBeEnabled())
    expect(await statusOptions()).toEqual([
      'All stages 9',
      'Fresh lead 1',
      'Pitch meeting 1',
      'Contacted (archived) 1',
      'Proposal out 1',
      'Negotiation 2',
      'Signed 2',
      'Lost 1',
    ])
  })
})

describe('Convert to Client', () => {
  function renderDetail(p) {
    sb.answer('prospects', 'select', { data: p, error: null })
    return renderAt(`/prospects/${p.id}`, <ProspectDetailPage />, '/prospects/:prospectId')
  }

  it('is offered for a won-anchored Prospect without a Client', async () => {
    renderDetail(prospect('g', 'won'))
    expect(await screen.findByRole('button', { name: /convert to client/i })).toBeInTheDocument()
  })

  it('is not offered for a converted Prospect', async () => {
    renderDetail(prospect('h', 'won', { converted_client_id: 'client-1' }))
    expect(await screen.findByRole('button', { name: /view client/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /convert to client/i })).not.toBeInTheDocument()
  })

  it('is not offered in an open Stage', async () => {
    renderDetail(prospect('a', 'new'))
    await screen.findByRole('heading', { name: 'Lead a' })
    expect(screen.queryByRole('button', { name: /convert to client/i })).not.toBeInTheDocument()
  })
})
