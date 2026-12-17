import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #318 (spec #317): the Prospects table view uses the shared CustomTable, like
// the Clients and Deliverables tables, and shows what it showed before.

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
import { HeaderProvider } from '@/components/misc/header-context'

const STAGES = [
  { id: 's1', vocabulary: 'prospect_stage', key: 'new', label: 'Fresh lead', color: 'blue', anchor: 'open', position: 0, is_archived: false, is_system: false },
  { id: 's2', vocabulary: 'prospect_stage', key: 'won', label: 'Signed', color: 'green', anchor: 'won', position: 1, is_archived: false, is_system: true },
]

const PROSPECTS = [
  {
    id: 'p1', user_id: 'owner-1', business_name: 'Bloom Bakery', contact_name: 'Neha Kapoor', email: 'neha@bloom.test',
    location: 'Pune', stage: 'new', source: 'manual', next_followup_at: '2020-01-02T00:00:00Z',
    created_at: '2026-12-01T00:00:00Z', converted_client_id: null,
  },
  {
    id: 'p2', user_id: 'owner-1', business_name: 'Summit Gym', contact_name: null, email: null,
    location: null, stage: 'won', source: 'manual', next_followup_at: null,
    created_at: '2026-12-01T00:00:00Z', converted_client_id: 'client-9',
  },
]

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  localStorage.setItem('prospects_view', 'table')
  sb.answer('vocabulary_values', 'select', { data: STAGES, error: null })
  sb.answer('prospects', 'select', { data: PROSPECTS, error: null })
})

function renderPage() {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/prospects']}>
        <HeaderProvider>
          <Routes>
            <Route path="/prospects" element={<ProspectsPage />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </HeaderProvider>
      </MemoryRouter>
    </Wrapper>,
  )
}

const rowOf = async (name) => (await screen.findByText(name)).closest('[data-slot="table-row"]')

describe('the Prospects table view', () => {
  it('is the shared table with one row per Prospect and the usual columns', async () => {
    renderPage()
    const row = await rowOf('Bloom Bakery')
    expect(row).not.toBeNull()
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(expect.arrayContaining(['Prospect', 'Location', 'Stage', 'Source', 'Follow-up']))
    expect(within(row).getByText('Neha Kapoor · neha@bloom.test')).toBeInTheDocument()
    expect(within(row).getByText('Pune')).toBeInTheDocument()
    expect(within(row).getByText('Fresh lead')).toBeInTheDocument()
  })

  it('marks an overdue follow-up', async () => {
    renderPage()
    const row = await rowOf('Bloom Bakery')
    const followUp = within(row).getByText(/2020/)
    expect(followUp.className).toMatch(/text-amber/)
  })

  it('leaves empty cells empty', async () => {
    renderPage()
    const row = await rowOf('Summit Gym')
    expect(within(row).queryByText('—')).toBeNull()
  })

  it('opens the Prospect on a row click', async () => {
    renderPage()
    fireEvent.click(await screen.findByText('Bloom Bakery'))
    expect((await screen.findByTestId('where')).textContent).toBe('/prospects/p1')
  })

  it('opens the converted Client from its link, not the Prospect', async () => {
    renderPage()
    const row = await rowOf('Summit Gym')
    fireEvent.click(within(row).getByText('Client'))
    expect((await screen.findByTestId('where')).textContent).toBe('/clients/client-9/overview')
  })

  it('asks before deleting from the row menu without opening the row', async () => {
    const user = userEvent.setup()
    renderPage()
    const row = await rowOf('Bloom Bakery')
    await user.click(within(row).getByRole('button', { name: 'Prospect actions' }))
    await user.click(await screen.findByRole('menuitem', { name: /Delete/ }))
    expect(await screen.findByText('Delete Prospect?')).toBeInTheDocument()
    expect(screen.queryByTestId('where')).toBeNull()
  })
})
