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
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() } }))

import { __stub as sb } from '@/lib/supabase'
import OnboardingPage from '@/pages/onboarding/Onboarding'
import { CURRENCIES } from '@/lib/domain/workspaceCurrency'

beforeAll(shimRadix)
beforeEach(() => sb.reset())

function renderOnboarding() {
  const Wrapper = createWrapper()
  return render(
    <MemoryRouter>
      <Wrapper>
        <OnboardingPage user={{ email: 'o@x.io', user_metadata: { full_name: 'Olive Owner' } }} />
      </Wrapper>
    </MemoryRouter>,
  )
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
})
