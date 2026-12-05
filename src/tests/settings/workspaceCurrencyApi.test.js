import { describe, it, expect, vi, beforeEach } from 'vitest'

// #297 (ADR 0013): the Owner chooses the Workspace currency and locale in
// onboarding and in Settings; both land on the Agency profile.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: () => Promise.resolve({ workspaceUserId: 'owner-1', user: { id: 'owner-1' } }),
}))

import { __stub as sb } from '@/lib/supabase'
import { renderMutation } from '@/tests/api/mutationHarness'
import { completeAgencyOnboarding, saveWorkspaceMoney, useSaveWorkspaceMoney } from '@/api/agency'
import { subscriptionKeys } from '@/api/queryKeys'

const AGENCY = { agency_name: 'Acme Social', email: 'a@x.io', platforms: [], social_links: {} }

beforeEach(() => sb.reset())

describe('completeAgencyOnboarding', () => {
  it('saves the chosen currency and locale on the Agency profile', async () => {
    await completeAgencyOnboarding({ ...AGENCY, currency: 'USD', locale: 'en-US' })
    expect(sb.writes('agency_profile', 'update')[0].args[0]).toMatchObject({
      currency: 'USD',
      locale: 'en-US',
    })
  })

  it('saves INR / en-IN when none was chosen', async () => {
    await completeAgencyOnboarding(AGENCY)
    expect(sb.writes('agency_profile', 'update')[0].args[0]).toMatchObject({
      currency: 'INR',
      locale: 'en-IN',
    })
  })
})

describe('saveWorkspaceMoney', () => {
  it("writes currency and locale to the workspace's Agency profile", async () => {
    await saveWorkspaceMoney({ currency: 'EUR', locale: 'fr-FR' })
    expect(sb.writes('agency_profile', 'update')[0].args[0]).toMatchObject({
      currency: 'EUR',
      locale: 'fr-FR',
    })
    expect(sb.filters('agency_profile')).toContainEqual(['user_id', 'owner-1'])
  })

  it('throws what the database refuses', async () => {
    sb.answer('agency_profile', 'update', { data: null, error: { code: 'P0001', message: 'not_allowed', details: 'Owner only' } })
    await expect(saveWorkspaceMoney({ currency: 'EUR', locale: 'de-DE' })).rejects.toBeTruthy()
  })

  it('refreshes the Agency profile read so amounts update', async () => {
    const { result, invalidated } = renderMutation(useSaveWorkspaceMoney)
    await result.current.mutateAsync({ currency: 'USD', locale: 'en-US' })
    expect(invalidated()).toContainEqual(subscriptionKeys.all)
  })
})
