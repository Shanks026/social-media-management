import { describe, it, expect, vi, beforeEach } from 'vitest'

// Regression tests for resolveWorkspace():
// - B17: it ignored an error from the agency_members lookup, so an invited
//   member hit by a network blip silently resolved to their OWN uid, and their
//   reads and writes went to the wrong workspace scope.
// - E3 follow-up (#110 note): a removed member (inactive rows only) also fell
//   through to their own uid. It now refuses, as AuthContext already does.

let lookup
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'member-uid' } }, error: null }) },
    from: () => ({
      select: () => ({
        eq: async () => lookup,
      }),
    }),
  },
}))

import { resolveWorkspace } from '@/lib/workspace'

describe('resolveWorkspace', () => {
  beforeEach(() => {
    lookup = { data: [], error: null }
  })

  it('throws when the membership lookup fails, instead of using the caller’s own id', async () => {
    lookup = { data: null, error: { message: 'Failed to fetch' } }
    await expect(resolveWorkspace()).rejects.toThrow(/workspace/i)
  })

  it('resolves an invited member to the owner’s workspace', async () => {
    lookup = { data: [{ agency_user_id: 'owner-uid', is_active: true }], error: null }
    await expect(resolveWorkspace()).resolves.toMatchObject({ workspaceUserId: 'owner-uid' })
  })

  it('uses the active membership when older ones are inactive', async () => {
    lookup = {
      data: [
        { agency_user_id: 'old-owner-uid', is_active: false },
        { agency_user_id: 'owner-uid', is_active: true },
      ],
      error: null,
    }
    await expect(resolveWorkspace()).resolves.toMatchObject({ workspaceUserId: 'owner-uid' })
  })

  it('refuses a removed member instead of using their own id', async () => {
    lookup = { data: [{ agency_user_id: 'owner-uid', is_active: false }], error: null }
    await expect(resolveWorkspace()).rejects.toThrow(/removed/i)
  })

  it('treats no membership row as an owner of their own workspace', async () => {
    lookup = { data: [], error: null }
    await expect(resolveWorkspace()).resolves.toMatchObject({ workspaceUserId: 'member-uid' })
  })
})
