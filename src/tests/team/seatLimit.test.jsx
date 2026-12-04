import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { createWrapper } from '../test-utils'

// #256 (ADR 0009): the database owns the seat limit. Creating an invite and
// joining through one both surface its refusal (plan_limit:seats) as a
// sentence the Team page and the join page can show, and neither counts seats
// in the browser any more.

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'owner-uid' }, workspaceUserId: 'owner-uid' }),
}))

import { __stub as sb } from '@/lib/supabase'
import { joinTeam, useGenerateInvite } from '@/api/team'

const SEATS_FULL = {
  code: 'P0001',
  message: 'plan_limit:seats',
  details: 'This Plan has 4 seats, and all are taken.',
}

beforeEach(() => sb.reset())

describe('joinTeam', () => {
  it("throws the database's seat refusal as a readable error", async () => {
    sb.answer('rpc.join_team', { data: null, error: SEATS_FULL })
    await expect(joinTeam({ token: 't', firstName: 'Jo', lastName: 'Iner' })).rejects.toMatchObject({
      key: 'plan_limit:seats',
      message: 'Every seat on your Plan is taken. Upgrade your Plan to add Members.',
    })
  })
})

describe('useGenerateInvite', () => {
  it('leaves the seat count to the database and shows its refusal', async () => {
    sb.answer('agency_invites', 'insert', { data: null, error: SEATS_FULL })
    const { result } = renderHook(() => useGenerateInvite(), { wrapper: createWrapper() })
    await expect(result.current.mutateAsync({})).rejects.toMatchObject({
      key: 'plan_limit:seats',
      message: 'Every seat on your Plan is taken. Upgrade your Plan to add Members.',
    })
    expect(sb.writes('agency_plan', 'select')).toEqual([])
    expect(sb.writes('agency_members', 'select')).toEqual([])
  })

  it('returns the join link for a new invite', async () => {
    sb.answer('agency_invites', 'insert', { data: { token: 'tok-1' }, error: null })
    const { result } = renderHook(() => useGenerateInvite(), { wrapper: createWrapper() })
    let url
    await waitFor(async () => { url = await result.current.mutateAsync({}) })
    expect(url).toMatch(/\/join\/tok-1$/)
  })
})
