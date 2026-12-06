import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #322 (spec #317): Prospects and Deliverables show their Custom fields: a
// Details section on the Prospect Overview, a Custom fields block in the
// Deliverable sidebar. Prospects are Owner/Admin records; any workspace user
// may edit a Deliverable, so Members fill its fields. A Deliverable's values
// belong to the Deliverable, not the Version.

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
const plan = { custom_fields: true }
vi.mock('@/api/useSubscription', () => ({ useSubscription: () => ({ data: plan, isLoading: false }) }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import ProspectOverviewTab from '@/pages/prospects/prospectSections/ProspectOverviewTab'
import { RecordCustomFields } from '@/components/customFields/RecordCustomFields'
import { fetchPostDetails } from '@/api/posts'

const field = (record_type, key, label, type, extra = {}) => ({
  id: `${record_type}:${key}`, record_type, key, label, type, description: null, position: 0, is_archived: false, options: [], ...extra,
})

const FIELDS = [
  field('prospect', 'budget', 'Monthly budget', 'money'),
  field('prospect', 'decision_maker', 'Decision maker', 'text', { position: 1 }),
  field('deliverable', 'brief', 'Brief', 'url'),
  field('client', 'contract_value', 'Contract value', 'money'),
]

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  Object.assign(auth, { user: { id: 'owner-uid' }, userRole: 'owner' })
  plan.custom_fields = true
  sb.answer('custom_field_definitions', 'select', { data: FIELDS, error: null })
})

const rowOf = async (label) => (await screen.findByText(label)).closest('[data-slot="attribute-row"]')
const setCalls = () => sb.rpcs('set_custom_field').map((c) => c.args)

describe("a Prospect's Details", () => {
  const prospect = {
    id: 'p1', business_name: 'Bloom Bakery', stage: 'new', source: 'manual',
    custom_fields: { budget: 80000 },
  }

  function renderProspect() {
    const Wrapper = createWrapper()
    return render(<Wrapper><ProspectOverviewTab prospect={prospect} onEdit={() => {}} onDelete={() => {}} /></Wrapper>)
  }

  it("shows only the Prospect's fields, with their values, under Details", async () => {
    renderProspect()
    expect(await screen.findByRole('heading', { name: 'Details' })).toBeInTheDocument()
    expect(await within(await rowOf('Monthly budget')).findByText('₹80,000')).toBeInTheDocument()
    expect(await rowOf('Decision maker')).toBeInTheDocument()
    expect(screen.queryByText('Brief')).toBeNull()
    expect(screen.queryByText('Contract value')).toBeNull()
  })

  it('lets the Owner fill a value in place', async () => {
    const user = userEvent.setup()
    renderProspect()
    await user.click(await screen.findByRole('button', { name: 'Edit Decision maker' }))
    await user.type(within(await rowOf('Decision maker')).getByRole('textbox'), 'Neha{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'prospect', p_record_id: 'p1', p_key: 'decision_maker', p_value: 'Neha' }])
  })
})

describe("a Deliverable's Custom fields", () => {
  function renderDeliverable() {
    const Wrapper = createWrapper()
    return render(
      <Wrapper>
        <RecordCustomFields recordType="deliverable" recordId="post-1" values={{}} canEditRecord />
      </Wrapper>,
    )
  }

  it('lets a Member fill them, since Members edit Deliverables', async () => {
    Object.assign(auth, { user: { id: 'member-uid' }, userRole: 'member' })
    const user = userEvent.setup()
    renderDeliverable()
    await user.click(await screen.findByRole('button', { name: 'Edit Brief' }))
    await user.type(within(await rowOf('Brief')).getByRole('textbox'), 'https://docs.test/brief{Enter}')
    expect(setCalls()).toEqual([{ p_record_type: 'deliverable', p_record_id: 'post-1', p_key: 'brief', p_value: 'https://docs.test/brief' }])
    expect(screen.queryByRole('button', { name: 'Add field' })).toBeNull()
  })

  it('offers "+ Add field" to the Owner', async () => {
    renderDeliverable()
    expect(await screen.findByRole('button', { name: 'Add field' })).toBeInTheDocument()
  })

  it('shows "+ Add field" locked to an Owner whose Plan lacks Custom fields', async () => {
    plan.custom_fields = false
    renderDeliverable()
    const button = await screen.findByRole('button', { name: /Add field/ })
    expect(button).toBeDisabled()
  })

  it('shows nothing when the record type has no fields and the caller cannot add one', async () => {
    Object.assign(auth, { user: { id: 'member-uid' }, userRole: 'member' })
    sb.answer('custom_field_definitions', 'select', { data: [FIELDS[0]], error: null })
    const { container } = renderDeliverable()
    await new Promise((r) => setTimeout(r, 50))
    expect(container.textContent).toBe('')
  })
})

describe('the Deliverable detail read', () => {
  it("carries the Deliverable's own values, not the Version's", async () => {
    sb.answer('posts', 'select', {
      data: {
        id: 'post-1', client_id: 'c1', created_by: 'u1', campaign_id: null, campaigns: null, clients: { name: 'Acme' },
        custom_fields: { brief: 'https://docs.test/brief' },
        post_versions: { id: 'v2', title: 'Holiday promo', platform: [] },
      },
      error: null,
    })
    const post = await fetchPostDetails('post-1')
    expect(post.custom_fields).toEqual({ brief: 'https://docs.test/brief' })
    expect(post.id).toBe('v2')
  })
})
