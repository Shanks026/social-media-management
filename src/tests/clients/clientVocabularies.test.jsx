import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'
import { filterControl, pickFilter } from '../toolbarHelpers'

// #307 (spec #301): industries and Client tiers are the workspace's
// Vocabularies. The Client form and the Clients list filters offer them, and
// the badges show their Labels and colours. Only Supabase, auth and the plan
// are replaced.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/context/AuthContext', () => {
  const auth = { user: { id: 'owner-1' }, workspaceUserId: 'owner-1', userRole: 'owner', userPermissions: null }
  return { useAuth: () => auth }
})
vi.mock('@/api/useSubscription', () => ({
  useSubscription: () => ({ data: { agency_name: 'Northwind', is_client_limit_reached: false }, isSuccess: true }),
  subscriptionKeys: { all: ['subscription'] },
}))

import { __stub as sb } from '@/lib/supabase'
import { HeaderProvider } from '@/components/misc/header-context'
import Clients from '@/pages/clients/Clients'
import CreateClientPage from '@/pages/clients/CreateClientPage'

const value = (vocabulary, key, label, position, extra = {}) => ({
  id: `${vocabulary}:${key}`, vocabulary, key, label, color: 'slate', anchor: null, position,
  is_archived: false, is_system: false, confidential_by_default: false, ...extra,
})

const VALUES = [
  value('industry', 'dental', 'Dental Clinics', 0, { color: 'teal' }),
  value('industry', 'saas', 'SaaS & Tech', 1, { color: 'blue' }),
  value('industry', 'food', 'Food & Beverage', 2, { is_archived: true }),
  value('industry', 'internal', 'Internal Workspace', 3, { is_system: true }),
  value('client_tier', 'gold', 'Gold', 0, { color: 'amber' }),
  value('client_tier', 'silver', 'Silver', 1),
  value('client_tier', 'basic', 'Basic', 2, { is_archived: true }),
  value('client_tier', 'internal', 'Internal', 3, { is_system: true, color: 'blue' }),
]

const CLIENT = {
  id: 'c1', name: 'Acme Dental', status: 'ACTIVE', client_type: null, logo_url: null,
  tier: 'gold', industry: 'dental', is_internal: false, platforms: [], created_at: '2026-11-01T00:00:00Z',
  drafts: 0, pending: 0, revisions: 0, approved: 0, scheduled: 0, next_scheduled: null,
}

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  sb.answer('vocabulary_values', 'select', { data: VALUES, error: null })
  sb.answer('rpc', 'get_clients_with_pipeline', { data: { clients: [CLIENT], counts: {} }, error: null })
  sb.answer('posts', 'select', { data: [], error: null })
  sb.answer('campaigns', 'select', { data: [], error: null })
  sb.answer('tasks', 'select', { data: [], error: null })
})

function renderAt(path, element) {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <HeaderProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={element} />
          </Routes>
        </MemoryRouter>
      </HeaderProvider>
    </Wrapper>,
  )
}

const optionNames = async () =>
  within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)

describe('Clients list', () => {
  it("filters by the workspace's industries and tiers, by Key", async () => {
    renderAt('/clients', <Clients />)
    await userEvent.click(await filterControl('Industry'))
    expect(await optionNames()).toEqual(['All industries', 'Dental Clinics', 'SaaS & Tech', 'Food & Beverage'])
    await userEvent.keyboard('{Escape}')

    await pickFilter('Tier', 'Gold')
    await waitFor(() =>
      expect(sb.calls.some((c) => c.rpc === 'get_clients_with_pipeline' && c.args.p_tier === 'gold')).toBe(true),
    )
  })

  it('shows tier and industry badges with their Labels and colours', async () => {
    renderAt('/clients', <Clients />)
    const tier = await screen.findByText('Gold')
    expect(tier.className).toMatch(/bg-amber-100/)
    const industry = await screen.findByText('Dental Clinics')
    expect(industry.parentElement.querySelector('svg').getAttribute('class')).toMatch(/text-teal-600/)
  })

  it('shows no tier badge for Basic, the default tier', async () => {
    sb.answer('rpc', 'get_clients_with_pipeline', {
      data: { clients: [{ ...CLIENT, id: 'c2', name: 'Plain Co', tier: 'basic' }], counts: {} },
      error: null,
    })
    renderAt('/clients', <Clients />)
    await screen.findByText('Plain Co')
    expect(screen.queryByText('Basic')).not.toBeInTheDocument()
  })
})

describe('Client form', () => {
  it("offers the workspace's active industries and tiers, never Internal", async () => {
    renderAt('/clients/create', <CreateClientPage />)

    await userEvent.click(await screen.findByRole('combobox', { name: /^Industry/ }))
    expect(await optionNames()).toEqual(['Dental Clinics', 'SaaS & Tech'])
    await userEvent.keyboard('{Escape}')

    const tier = screen.getByRole('combobox', { name: 'Service Tier' })
    // A new Client starts on the first active tier.
    await waitFor(() => expect(tier).toHaveTextContent('Gold'))
    await userEvent.click(tier)
    expect(await optionNames()).toEqual(['Gold', 'Silver'])
  })
})
