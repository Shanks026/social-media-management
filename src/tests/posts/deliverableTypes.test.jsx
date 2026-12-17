import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #306 (spec #301, ADR 0014): Deliverable types come from the workspace's
// deliverable_type Vocabulary. The form offers its active values in the
// workspace's order, and cards show a type's Label (archived included).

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
  useSubscription: () => ({ data: { campaigns: false } }),
  subscriptionKeys: { all: ['subscription'] },
}))

import { __stub as sb } from '@/lib/supabase'
import DraftPostForm from '@/pages/posts/DraftPostForm'
import { DeliverableCard } from '@/components/deliverables/DeliverableCard'

const type = (key, label, position, extra = {}) => ({
  id: key, vocabulary: 'deliverable_type', key, label, color: null, anchor: null, position,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('vocabulary_values', 'select', {
    data: [
      type('podcast', 'Podcast Episode', 2),
      type('vlog', 'Behind the Scenes Vlog', 0),
      type('carousel', 'Carousel', 1),
      type('ugc', 'Creator UGC', 3, { is_archived: true }),
    ],
    error: null,
  })
  sb.answer('clients', 'select', {
    data: { id: 'client-a', name: 'Acme', logo_url: null, is_internal: false, platforms: [] },
    error: null,
  })
})

function renderUi(ui) {
  const Wrapper = createWrapper()
  return render(
    <MemoryRouter>
      <Wrapper>{ui}</Wrapper>
    </MemoryRouter>,
  )
}

describe('the Deliverable form', () => {
  it("offers the workspace's active Deliverable types in its order", async () => {
    renderUi(<DraftPostForm open onOpenChange={() => {}} clientId="client-a" />)

    const picker = await screen.findByRole('combobox', { name: /Deliverable Type/ })
    await waitFor(() => expect(picker).toBeEnabled())
    await userEvent.click(picker)
    const options = within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)

    expect(options).toEqual(['Not specified', 'Behind the Scenes Vlog', 'Carousel', 'Podcast Episode'])
  })

  it("keeps an edited Deliverable's archived type showing", async () => {
    renderUi(
      <DraftPostForm
        open
        onOpenChange={() => {}}
        clientId="client-a"
        initialData={{ id: 'v1', title: 'Old', content: 'Copy', platform: [], client_id: 'client-a', deliverable_type: 'ugc' }}
      />,
    )

    const picker = await screen.findByRole('combobox', { name: /Deliverable Type/ })
    await waitFor(() => expect(picker).toHaveTextContent('Creator UGC'))
  })
})

describe('a Deliverable card', () => {
  const post = (deliverable_type) => ({
    id: 'p1', version_id: 'v1', client_id: 'client-a', title: 'Launch reel', content: '', status: 'DRAFT',
    platform: ['instagram'], media_urls: [], version_number: 1, created_by: 'owner-uid', deliverable_type,
  })

  it("shows the type's Label from the workspace's Vocabulary", async () => {
    renderUi(<DeliverableCard post={post('vlog')} client={{ id: 'client-a', name: 'Acme' }} />)
    expect(await screen.findByText('Behind the Scenes Vlog')).toBeInTheDocument()
  })

  it('shows an archived type by its Label', async () => {
    renderUi(<DeliverableCard post={post('ugc')} client={{ id: 'client-a', name: 'Acme' }} />)
    expect(await screen.findByText('Creator UGC')).toBeInTheDocument()
  })
})
