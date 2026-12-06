import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { createWrapper } from '../test-utils'
import { shimRadix } from '../tasks/taskDialogHarness'

// #297 (ADR 0013): the onboarding agency step asks for the Workspace currency,
// INR by default, and picking one pre-fills its Number format.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
// The workspace's saved money settings; null until the profile loads.
const subscription = { data: null }
vi.mock('@/api/useSubscription', () => ({ useSubscription: () => subscription }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import OnboardingPage from '@/pages/onboarding/Onboarding'
import { CURRENCIES } from '@/lib/domain/workspaceCurrency'

beforeAll(shimRadix)
beforeEach(() => {
  sb.reset()
  subscription.data = null
})

function renderOnboarding() {
  const Wrapper = createWrapper()
  const page = () => (
    <MemoryRouter>
      <Wrapper>
        <OnboardingPage user={{ email: 'o@x.io', user_metadata: { full_name: 'Olive Owner' } }} />
      </Wrapper>
    </MemoryRouter>
  )
  const result = render(page())
  return { ...result, rerender: () => result.rerender(page()) }
}

describe('onboarding currency', () => {
  it('starts on Indian rupee with the Indian number format', () => {
    renderOnboarding()
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveTextContent('Indian rupee (INR)')
    expect(screen.getByRole('combobox', { name: 'Number format' })).toHaveTextContent('Indian (1,23,456.78)')
  })

  it('offers only the supported currencies', async () => {
    renderOnboarding()
    await userEvent.click(screen.getByRole('combobox', { name: 'Currency' }))
    expect(await screen.findAllByRole('option')).toHaveLength(CURRENCIES.length)
  })

  it('pre-fills the number format of the currency picked', async () => {
    renderOnboarding()
    await userEvent.click(screen.getByRole('combobox', { name: 'Currency' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Euro (EUR)' }))
    expect(screen.getByRole('combobox', { name: 'Number format' })).toHaveTextContent('German (1.234,56)')
  })

  // Settings reopens the wizard (Reconfigure) on a workspace that already
  // chose its money; finishing it must not reset that choice to INR.
  it('starts on the workspace currency and number format already chosen', () => {
    subscription.data = { currency: 'USD', locale: 'en-GB' }
    renderOnboarding()
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveTextContent('US dollar (USD)')
    expect(screen.getByRole('combobox', { name: 'Number format' })).toHaveTextContent('UK (123,456.78)')
  })

  it('takes up the saved currency when the profile loads after the wizard opens', () => {
    const { rerender } = renderOnboarding()
    subscription.data = { currency: 'AED', locale: 'en-AE' }
    rerender()
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveTextContent('UAE dirham (AED)')
    expect(screen.getByRole('combobox', { name: 'Number format' })).toHaveTextContent('UAE (123,456.78)')
  })
})
