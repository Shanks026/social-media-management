import { describe, it, expect, vi } from 'vitest'
import { authorizeApprovalEmail } from '../../../supabase/functions/send-approval-email/authorize.ts'

// send-approval-email runs with verify_jwt off. It used to look the Version up
// before checking the caller, so an anonymous request got 404 for an unknown
// id and 401 for a real one: a way to tell which ids exist. The caller is now
// checked first, and a signed-in caller who can't see the Version gets the
// same 404 as for one that doesn't exist.

const pending = { id: 'v1', status: 'PENDING_APPROVAL' }

function deps({ user = { id: 'u1' }, visible = true, isAdmin = true, record = pending } = {}) {
  return {
    getUser: vi.fn(async () => (user ? { user, error: null } : { user: null, error: { message: 'bad jwt' } })),
    callerView: vi.fn(async () => ({ visible, isAdmin })),
    loadVersion: vi.fn(async () => record),
  }
}

const call = (req, d) => authorizeApprovalEmail({ versionId: 'v1', authHeader: 'Bearer user-jwt', isServiceCall: false, ...req }, d)

describe('authorizeApprovalEmail', () => {
  it('needs a Version id', async () => {
    expect(await call({ versionId: undefined }, deps())).toMatchObject({ status: 400 })
  })

  it('refuses an anonymous caller before looking anything up', async () => {
    const d = deps({ record: null })
    expect(await call({ authHeader: '' }, d)).toMatchObject({ status: 401 })
    expect(d.loadVersion).not.toHaveBeenCalled()
    expect(d.callerView).not.toHaveBeenCalled()
  })

  it('refuses a bad JWT before looking anything up', async () => {
    const d = deps({ user: null, record: null })
    expect(await call({}, d)).toMatchObject({ status: 401 })
    expect(d.loadVersion).not.toHaveBeenCalled()
  })

  it('answers 404 alike for a Version the caller can\'t see and one that doesn\'t exist', async () => {
    const hidden = await call({}, deps({ visible: false }))
    const missing = await call({}, deps({ visible: false, record: null }))
    expect(hidden).toEqual({ status: 404, error: 'Post version not found' })
    expect(missing).toEqual(hidden)
  })

  it('lets only an Owner/Admin resend, and only while awaiting approval', async () => {
    expect(await call({}, deps({ isAdmin: false }))).toMatchObject({ status: 403 })
    expect(await call({}, deps({ record: { id: 'v1', status: 'DRAFT' } }))).toMatchObject({ status: 403 })
    expect(await call({}, deps())).toEqual({ record: pending })
  })

  it('trusts the database (service role) for any status, without a user', async () => {
    const d = deps({ record: { id: 'v1', status: 'NEEDS_REVISION' } })
    expect(await call({ isServiceCall: true, authHeader: 'Bearer service' }, d)).toEqual({
      record: { id: 'v1', status: 'NEEDS_REVISION' },
    })
    expect(d.getUser).not.toHaveBeenCalled()
    expect(await call({ isServiceCall: true }, deps({ record: null }))).toMatchObject({ status: 404 })
  })
})
