import React from 'react'
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #324 (spec #317): the Prospects and Deliverables tables get the same
// Custom field columns and "+ Add column" as the Clients table. Prospects
// are Owner/Admin records; any workspace user edits a Deliverable, so a
// Member edits its cells.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'owner-uid', user: { id: 'owner-uid' } }),
}))
const auth = { user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid', userRole: 'owner', userPermissions: null }
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
const plan = { campaigns: true, custom_fields: true }
vi.mock('@/api/useSubscription', () => ({
  useSubscription: () => ({ data: plan, isSuccess: true }),
  subscriptionKeys: { all: ['subscription'] },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/pages/calendar/CalendarPostCard', () => ({
  CalendarPostCard: ({ post }) => React.createElement('div', { 'data-testid': 'card' }, post.title),
}))
vi.mock('@/pages/posts/DraftPostForm', () => ({ default: () => null }))

import { __stub as sb } from '@/lib/supabase'
import { HeaderProvider } from '@/components/misc/header-context'
import ProspectsPage from '@/pages/prospects/ProspectsPage'
import { DeliverablesTab } from '@/components/deliverables/DeliverablesTab'

const field = (record_type, key, label, type, position = 0) => ({
  id: `${record_type}:${key}`, record_type, key, label, type, description: null, position, is_archived: false, options: [],
})

const FIELDS = [
  field('prospect', 'budget', 'Monthly budget', 'money'),
  field('prospect', 'decision_maker', 'Decision maker', 'text', 1),
  field('deliverable', 'brief', 'Brief', 'url'),
  field('client', 'contract_value', 'Contract value', 'money'),
]

const PROSPECT = {
  id: 'p1', user_id: 'owner-uid', business_name: 'Bloom Bakery', stage: 'new', source: 'manual',
  created_at: '2026-12-01T00:00:00Z', converted_client_id: null, custom_fields: { budget: 80000 },
}

const POST = {
  id: 'post-1', client_id: 'client-a', campaign_id: null, created_by: 'owner-uid', campaigns: null,
  custom_fields: { brief: 'https://docs.test/brief' },
  clients: { id: 'client-a', name: 'Acme', logo_url: null, is_internal: false },
  post_versions: {
    id: 'v-1', title: 'Launch reel', content: '', media_urls: [], platform: ['instagram'], status: 'DRAFT',
    version_number: 1, target_date: null, created_at: '2026-11-01T00:00:00Z', updated_at: null,
    published_at: null, platform_schedules: null, deliverable_type: null, created_by: 'owner-uid',
  },
}

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  localStorage.clear()
  Object.assign(auth, { user: { id: 'owner-uid' }, userRole: 'owner' })
  plan.custom_fields = true
  sb.answer('custom_field_definitions', 'select', { data: FIELDS, error: null })
  sb.answer('vocabulary_values', 'select', { data: [], error: null })
  sb.answer('prospects', 'select', { data: [PROSPECT], error: null })
  sb.answer('clients', 'select', { data: [{ id: 'client-a', name: 'Acme', logo_url: null, is_internal: false, status: 'ACTIVE' }], error: null })
  sb.answer('posts', 'select', { data: [POST], error: null })
})

function renderAt(element, path) {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <HeaderProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={element} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </HeaderProvider>
    </Wrapper>,
  )
}

const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent)
const setCalls = () => sb.rpcs('set_custom_field').map((c) => c.args)

async function addColumn(label) {
  await userEvent.click(await screen.findByRole('button', { name: 'Add column' }))
  await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: label }))
  await userEvent.keyboard('{Escape}')
}

describe('Custom field columns on the Prospects table', () => {
  beforeEach(() => localStorage.setItem('prospects_view', 'table'))

  it("offers only the Prospect fields and shows a picked one before the row menu", async () => {
    renderAt(<ProspectsPage />, '/prospects')
    await screen.findByText('Bloom Bakery')
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }))
    expect((await screen.findAllByRole('menuitemcheckbox')).map((o) => o.textContent)).toEqual(['Monthly budget', 'Decision maker'])
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Monthly budget' }))
    await userEvent.keyboard('{Escape}')
    expect(headers().at(-2)).toBe('Monthly budget')
    expect(within(screen.getByText('Bloom Bakery').closest('tr')).getByText('₹80,000')).toBeInTheDocument()
  })

  it('edits a Prospect value in its cell without opening the Prospect', async () => {
    renderAt(<ProspectsPage />, '/prospects')
    await screen.findByText('Bloom Bakery')
    await addColumn('Decision maker')
    await userEvent.click(within(screen.getByText('Bloom Bakery').closest('tr')).getByRole('button', { name: 'Edit Decision maker' }))
    await userEvent.type(within(screen.getByText('Bloom Bakery').closest('tr')).getByLabelText('Decision maker'), 'Neha{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'prospect', p_record_id: 'p1', p_key: 'decision_maker', p_value: 'Neha' }])
    expect(screen.queryByTestId('where')).toBeNull()
  })

  it('keeps the button to the table view', async () => {
    localStorage.setItem('prospects_view', 'card')
    renderAt(<ProspectsPage />, '/prospects')
    await screen.findByText('Bloom Bakery')
    expect(screen.queryByRole('button', { name: 'Add column' })).toBeNull()
  })
})

describe('Custom field columns on the Deliverables table', () => {
  async function openTable() {
    renderAt(<DeliverablesTab />, '/deliverables')
    await screen.findByText('Launch reel')
    await userEvent.click(screen.getByRole('button', { name: 'Table view' }))
  }

  it('shows a picked Deliverable field before the row menu', async () => {
    await openTable()
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }))
    expect((await screen.findAllByRole('menuitemcheckbox')).map((o) => o.textContent)).toEqual(['Brief'])
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Brief' }))
    await userEvent.keyboard('{Escape}')
    expect(headers().at(-2)).toBe('Brief')
    expect(within(screen.getByText('Launch reel').closest('tr')).getByText('docs.test/brief')).toBeInTheDocument()
  })

  it('lets a Member edit a cell, since Members edit Deliverables', async () => {
    Object.assign(auth, { user: { id: 'member-uid' }, userRole: 'member' })
    await openTable()
    await addColumn('Brief')
    expect(screen.queryByRole('menuitem', { name: 'New field' })).toBeNull()
    await userEvent.click(within(screen.getByText('Launch reel').closest('tr')).getByRole('button', { name: 'Edit Brief' }))
    const input = within(screen.getByText('Launch reel').closest('tr')).getByLabelText('Brief')
    await userEvent.clear(input)
    await userEvent.type(input, 'https://docs.test/v2{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'deliverable', p_record_id: 'post-1', p_key: 'brief', p_value: 'https://docs.test/v2' }])
    expect(screen.queryByTestId('where')).toBeNull()
  })

  it('remembers the choice for this person', async () => {
    await openTable()
    await addColumn('Brief')
    expect(localStorage.getItem('tercero.customFieldColumns.owner-uid.owner-uid.deliverable')).toBe('["brief"]')
  })
})
