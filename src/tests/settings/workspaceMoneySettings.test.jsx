import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #297 (ADR 0013): Settings shows the Workspace currency and Number format.
// The Owner changes them (a currency change asks first, since amounts are
// relabelled, not converted); Admins and Members only read them.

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

vi.mock('@/api/useSubscription', () => ({
  useSubscription: () => ({ data: { currency: 'USD', locale: 'en-US' } }),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import WorkspaceMoneySettings from '@/pages/settings/WorkspaceMoneySettings'

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  Object.assign(auth, { user: { id: 'owner-uid' }, userRole: 'owner' })
})

function renderSettings() {
  const Wrapper = createWrapper()
  return render(
    <Wrapper>
      <WorkspaceMoneySettings />
    </Wrapper>,
  )
}

async function pick(name, option) {
  await userEvent.click(screen.getByRole('combobox', { name }))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

const savedMoney = () => sb.writes('agency_profile', 'update').map((w) => ({
  currency: w.args[0].currency,
  locale: w.args[0].locale,
}))

describe('Workspace currency settings, as the Owner', () => {
  it('shows the saved currency and number format', () => {
    renderSettings()
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveTextContent('US dollar (USD)')
    expect(screen.getByRole('combobox', { name: 'Number format' })).toHaveTextContent('US (123,456.78)')
  })

  it('pre-fills the number format when a currency is picked', async () => {
    renderSettings()
    await pick('Currency', 'British pound (GBP)')
    expect(screen.getByRole('combobox', { name: 'Number format' })).toHaveTextContent('UK (123,456.78)')
  })

  it('asks before changing the currency, saying amounts are not converted', async () => {
    renderSettings()
    await pick('Currency', 'Euro (EUR)')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    const confirm = await screen.findByRole('alertdialog')
    expect(confirm).toHaveTextContent(/not converted/i)
    expect(savedMoney()).toEqual([])

    await userEvent.click(screen.getByRole('button', { name: 'Change currency' }))
    await waitFor(() => expect(savedMoney()).toEqual([{ currency: 'EUR', locale: 'de-DE' }]))
  })

  it('saves nothing when the change is cancelled', async () => {
    renderSettings()
    await pick('Currency', 'Euro (EUR)')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(savedMoney()).toEqual([])
  })

  it('saves a number format change on its own without asking', async () => {
    renderSettings()
    await pick('Number format', 'UK (123,456.78)')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(savedMoney()).toEqual([{ currency: 'USD', locale: 'en-GB' }]))
  })
})

// Only the Owner may write agency_profile (refuse_writes_unless_owner), so
// every other role, superadmin included, reads the values.
describe('Workspace currency settings, as anyone but the Owner', () => {
  it.each(['admin', 'member', 'superadmin'])('a %s sees both values read-only', (role) => {
    Object.assign(auth, { user: { id: `${role}-uid` }, userRole: role })
    renderSettings()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.getByText('US dollar (USD)')).toBeInTheDocument()
    expect(screen.getByText('US (123,456.78)')).toBeInTheDocument()
  })
})
