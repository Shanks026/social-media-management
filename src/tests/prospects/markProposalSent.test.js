import { describe, it, expect, vi, beforeEach } from 'vitest'

// #281: sending a Proposal is one database function. mark_proposal_sent sets
// the status and advances an early-stage Prospect in the same transaction;
// the browser writes neither table. (The Prospect rules are tested in
// supabase/tests/proposal_lifecycle.test.sql.)

vi.mock('@/lib/supabase', async () => {
  const { createSupabaseStub } = await import('@/tests/api/supabaseStub')
  const sb = createSupabaseStub()
  return { supabase: sb.client, __stub: sb }
})
vi.mock('@/lib/workspace', () => ({
  resolveWorkspace: async () => ({ workspaceUserId: 'ws1' }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ workspaceUserId: 'ws1' }) }))

import { __stub as sb } from '@/lib/supabase'
import { renderMutation } from '@/tests/api/mutationHarness'
import { markProposalSent, useMarkProposalSent } from '@/api/proposals'
import { proposalKeys, prospectKeys, prospectActivityKeys } from '@/api/queryKeys'

describe('markProposalSent', () => {
  beforeEach(() => sb.reset())

  it('calls mark_proposal_sent and writes no table itself', async () => {
    sb.answer('rpc.mark_proposal_sent', { data: { prospect_id: 'p1', advanced: true }, error: null })
    await expect(markProposalSent('prop1')).resolves.toEqual({ prospectId: 'p1', advanced: true })
    expect(sb.rpcs('mark_proposal_sent').map((c) => c.args)).toEqual([{ p_proposal_id: 'prop1' }])
    expect(sb.writes('proposals', 'update')).toEqual([])
    expect(sb.writes('prospects', 'update')).toEqual([])
    expect(sb.writes('prospect_activities', 'insert')).toEqual([])
  })

  it('reports a Proposal with no Prospect as not advanced', async () => {
    sb.answer('rpc.mark_proposal_sent', { data: { prospect_id: null, advanced: false }, error: null })
    await expect(markProposalSent('prop1')).resolves.toEqual({ prospectId: null, advanced: false })
  })

  it('throws the database refusal', async () => {
    sb.answer('rpc.mark_proposal_sent', { data: null, error: new Error('not_allowed') })
    await expect(markProposalSent('prop1')).rejects.toThrow('not_allowed')
  })

  it('refreshes Proposals, and the Prospect when it moved', async () => {
    sb.answer('rpc.mark_proposal_sent', { data: { prospect_id: 'p1', advanced: true }, error: null })
    const { result, invalidated } = renderMutation(useMarkProposalSent)
    await result.current.mutateAsync('prop1')
    expect(invalidated()).toEqual(
      expect.arrayContaining([proposalKeys.all, prospectKeys.all, prospectActivityKeys.list('p1')]),
    )
  })
})
