import React from 'react'
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'
import { filterControl, pickFilter, statusOptions } from '../toolbarHelpers'

// The real list on the real API hooks: only Supabase, auth and the plan are
// replaced. The card and the create form are stand-ins showing their inputs.
vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => {
  const auth = { user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid', userRole: 'owner', userPermissions: null }
  return { useAuth: () => auth }
})

vi.mock('@/api/useSubscription', () => ({
  useSubscription: () => ({ data: { campaigns: true } }),
  subscriptionKeys: { all: ['subscription'] },
}))

vi.mock('@/pages/calendar/CalendarPostCard', () => ({
  CalendarPostCard: ({ post }) => React.createElement('div', { 'data-testid': 'card' }, post.title),
}))

vi.mock('@/pages/posts/DraftPostForm', () => ({
  default: ({ open, clientId, availableClients = [] }) =>
    open
      ? React.createElement('div', {
          'data-testid': 'create-form',
          'data-client-id': clientId ?? '',
          'data-choices': availableClients.length,
        })
      : null,
}))

import { __stub as sb } from '@/lib/supabase'
import { DeliverablesTab } from '@/components/deliverables/DeliverablesTab'

const CLIENTS = [
  { id: 'client-a', name: 'Acme', logo_url: null, is_internal: false, status: 'ACTIVE' },
  { id: 'internal', name: 'Our Agency', logo_url: null, is_internal: true, status: 'ACTIVE' },
]

const row = (id, title, status, client = CLIENTS[0]) => ({
  id,
  client_id: client.id,
  campaign_id: null,
  created_by: 'owner-uid',
  campaigns: null,
  clients: { id: client.id, name: client.name, logo_url: null, is_internal: client.is_internal },
  post_versions: {
    id: `v-${id}`,
    title,
    content: `${title} copy`,
    media_urls: [],
    platform: ['instagram'],
    status,
    version_number: 1,
    target_date: null,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: null,
    published_at: null,
    platform_schedules: null,
    deliverable_type: null,
    created_by: 'owner-uid',
  },
})

beforeAll(shimRadix)

beforeEach(() => {
  sb.reset()
  sb.answer('clients', 'select', { data: CLIENTS, error: null })
  sb.answer('posts', 'select', {
    data: [row('p1', 'Launch reel', 'DRAFT'), row('p2', 'Old banner', 'ARCHIVED')],
    error: null,
  })
  sb.answer('rpc.get_campaigns_with_post_summary', { data: [{ id: 'camp-1', name: 'Spring launch' }], error: null })
})

function renderTab(props = {}) {
  const Wrapper = createWrapper()
  return render(
    <MemoryRouter>
      <Wrapper>
        <DeliverablesTab {...props} />
      </Wrapper>
    </MemoryRouter>,
  )
}

const postFilters = (method) => sb.filters('posts', method)
const scopedToClient = (id) => postFilters('eq').some(([col, val]) => col === 'client_id' && val === id)

describe('DeliverablesTab for one client', () => {
  it("lists and counts only that client's deliverables, without a Client filter", async () => {
    renderTab({ clientId: 'client-a' })

    expect(await screen.findByText('Launch reel')).toBeInTheDocument()
    expect(scopedToClient('client-a')).toBe(true)
    expect(sb.calls.filter((c) => c.table === 'posts' && c.method === 'select')).toHaveLength(2) // list + counts
    expect(postFilters('eq').filter(([col]) => col === 'client_id')).toHaveLength(2)
    expect(screen.queryByRole('combobox', { name: 'Client' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Deliverables/ })).not.toBeInTheDocument()
  })

  it('offers Archived, with its count', async () => {
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }))
    // The count fills in once the counts query lands.
    expect(await screen.findByRole('option', { name: /^Archived\s*1$/ })).toBeInTheDocument()
  })

  it('searches', async () => {
    const user = userEvent.setup()
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await user.type(screen.getByLabelText('Search deliverables'), 'reel')

    await waitFor(() => expect(postFilters('ilike')).toContainEqual(['post_versions.content', '%reel%']))
  })

  it('filters by platform', async () => {
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await pickFilter('Platform', /Instagram/)

    await waitFor(() => expect(postFilters('contains')).toContainEqual(['post_versions.platform', ['instagram']]))
  })

  it("filters by that client's campaigns", async () => {
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    expect(sb.rpcs('get_campaigns_with_post_summary')[0].args).toEqual({ p_client_id: 'client-a' })
    await pickFilter('Campaign', 'Spring launch')

    await waitFor(() => expect(postFilters('eq')).toContainEqual(['campaign_id', 'camp-1']))
  })

  it('leaves the Client column out of the table', async () => {
    const user = userEvent.setup()
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await user.click(screen.getByRole('button', { name: 'Table view' }))

    expect(screen.getByRole('columnheader', { name: 'Title' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Client' })).not.toBeInTheDocument()
  })

  it('creates a deliverable for that client', async () => {
    const user = userEvent.setup()
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await user.click(screen.getByRole('button', { name: /New Deliverable/ }))

    expect(screen.getByTestId('create-form')).toHaveAttribute('data-client-id', 'client-a')
  })

  it('hides Client approval statuses on the Internal Account', async () => {
    renderTab({ clientId: 'internal' })

    await screen.findByText('Launch reel')
    // The statuses settle once the client list says this is the Internal Account.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toBeInTheDocument())
    const options = await statusOptions()
    expect(options.some((o) => o.startsWith('Archived'))).toBe(true)
    expect(options.some((o) => o.startsWith('Awaiting Approval'))).toBe(false)
    expect(options.some((o) => o.startsWith('Needs Revision'))).toBe(false)
  })
})

describe('DeliverablesTab for the workspace', () => {
  it('lists every client, with the Client filter and both approval statuses', async () => {
    renderTab()

    expect(await screen.findByText('Launch reel')).toBeInTheDocument()
    expect(postFilters('eq').some(([col]) => col === 'client_id')).toBe(false)
    expect(screen.getByRole('heading', { name: /Deliverables/ })).toBeInTheDocument()
    expect(await filterControl('Client')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect((await statusOptions()).some((o) => o.startsWith('Awaiting Approval'))).toBe(true)
  })

  it('lets the create form choose the client', async () => {
    const user = userEvent.setup()
    renderTab()
    await screen.findByText('Launch reel')

    await user.click(screen.getByRole('button', { name: /New Deliverable/ }))

    expect(screen.getByTestId('create-form')).toHaveAttribute('data-client-id', '')
    await waitFor(() => expect(screen.getByTestId('create-form')).toHaveAttribute('data-choices', '2'))
  })
})

// #306 (spec #301): Deliverable types come from the workspace's Vocabulary.
describe("DeliverablesTab and the workspace's Deliverable types", () => {
  const type = (key, label, position, extra = {}) => ({
    id: key, vocabulary: 'deliverable_type', key, label, color: null, anchor: null, position,
    is_archived: false, is_system: false, confidential_by_default: false, ...extra,
  })

  beforeEach(() => {
    sb.answer('vocabulary_values', 'select', {
      data: [type('vlog', 'Behind the Scenes Vlog', 0), type('old_kind', 'Old kind', 1, { is_archived: true })],
      error: null,
    })
    const typed = row('p1', 'Launch reel', 'DRAFT')
    typed.post_versions.deliverable_type = 'vlog'
    sb.answer('posts', 'select', { data: [typed], error: null })
  })

  it("shows a Deliverable's type by its Label in the table", async () => {
    const user = userEvent.setup()
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await user.click(screen.getByRole('button', { name: 'Table view' }))

    expect(await screen.findByText('Behind the Scenes Vlog')).toBeInTheDocument()
  })

  it("filters by the workspace's types, archived ones included", async () => {
    renderTab({ clientId: 'client-a' })
    await screen.findByText('Launch reel')

    await userEvent.click(await filterControl('Type'))
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent)
    expect(options).toEqual(['All types', 'Behind the Scenes Vlog', 'Old kind (archived)'])
    await userEvent.click(screen.getByRole('option', { name: 'Behind the Scenes Vlog' }))

    await waitFor(() => expect(postFilters('eq')).toContainEqual(['post_versions.deliverable_type', 'vlog']))
  })
})
