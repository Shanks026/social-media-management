import { describe, it, expect, vi } from 'vitest'
import { rotateReviewLink } from '../../../supabase/functions/_shared/reviewLink.ts'

// E3 follow-up (#104 note): resending a review link used to retire the old
// links before the email went out, so a failed send left the Client with no
// working link. The old links now retire only once the new one is delivered.

function fakeSupabase({ token = 'new-token', mintError = null } = {}) {
  const updates = []
  return {
    updates,
    rpc: vi.fn(async (name) => {
      if (name !== 'generate_version_token') throw new Error(`unexpected rpc ${name}`)
      return { data: mintError ? null : token, error: mintError }
    }),
    from: vi.fn((table) => {
      const op = { table, set: null, filters: [] }
      const chain = {
        update(set) { op.set = set; updates.push(op); return chain },
        eq(col, val) { op.filters.push(['eq', col, val]); return chain },
        neq(col, val) { op.filters.push(['neq', col, val]); return chain },
        then(resolve) { resolve({ error: null }) },
      }
      return chain
    }),
  }
}

describe('rotateReviewLink', () => {
  it('sends the new link, then retires every other live link of the Version', async () => {
    const supabase = fakeSupabase()
    const send = vi.fn(async () => ({ data: { id: 'email-1' }, error: null, blocked: false }))

    const outcome = await rotateReviewLink(supabase, 'version-1', send)

    expect(send).toHaveBeenCalledWith('new-token')
    expect(outcome.error).toBeNull()
    expect(supabase.updates).toEqual([{
      table: 'share_tokens',
      set: { is_active: false },
      filters: [['eq', 'post_version_id', 'version-1'], ['eq', 'is_active', true], ['neq', 'token', 'new-token']],
    }])
  })

  it('keeps the old links working and retires the new one when the send fails', async () => {
    const supabase = fakeSupabase()
    const failure = { message: 'provider down' }
    const send = vi.fn(async () => ({ data: null, error: failure, blocked: false }))

    const outcome = await rotateReviewLink(supabase, 'version-1', send)

    expect(outcome.error).toBe(failure)
    expect(supabase.updates).toEqual([{
      table: 'share_tokens',
      set: { is_active: false },
      filters: [['eq', 'token', 'new-token']],
    }])
  })

  it('keeps the old links when the send was blocked by EMAIL_MODE', async () => {
    const supabase = fakeSupabase()
    const send = vi.fn(async () => ({ data: null, error: null, blocked: true }))

    const outcome = await rotateReviewLink(supabase, 'version-1', send)

    expect(outcome.blocked).toBe(true)
    expect(supabase.updates).toEqual([{
      table: 'share_tokens',
      set: { is_active: false },
      filters: [['eq', 'token', 'new-token']],
    }])
  })

  it('sends nothing and touches no link when a new link cannot be minted', async () => {
    const supabase = fakeSupabase({ mintError: { message: 'mint failed' } })
    const send = vi.fn()

    const outcome = await rotateReviewLink(supabase, 'version-1', send)

    expect(send).not.toHaveBeenCalled()
    expect(outcome.error).toEqual({ message: 'mint failed' })
    expect(supabase.updates).toEqual([])
  })
})
