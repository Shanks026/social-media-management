// Who may call send-approval-email, decided before the Version is revealed.
// The function runs with verify_jwt off, so the caller is checked first: an
// anonymous request never learns whether a Version id exists, and a signed-in
// caller who can't see the Version (another Workspace) gets the same 404 as
// for one that doesn't exist. Callers:
//   - the database (service-role bearer, queued by deliverable_event or the
//     review decision): any status;
//   - Resend Link in the app (a user JWT): only an Owner/Admin of the
//     Version's Workspace, and only while it is PENDING_APPROVAL.

// deno-lint-ignore no-explicit-any
type Version = { status: string } & Record<string, any>

export type AuthorizeDeps<V extends Version> = {
  // deno-lint-ignore no-explicit-any
  getUser: () => Promise<{ user: unknown; error: any }>
  /** As the caller: RLS decides visibility; is_workspace_admin() their role. */
  callerView: () => Promise<{ visible: boolean; isAdmin: boolean }>
  /** With the service role: the Version's full row, or null. */
  loadVersion: () => Promise<V | null>
}

export async function authorizeApprovalEmail<V extends Version>(
  { versionId, authHeader, isServiceCall }: { versionId?: string; authHeader: string; isServiceCall: boolean },
  { getUser, callerView, loadVersion }: AuthorizeDeps<V>,
): Promise<{ status: number; error: string } | { record: V }> {
  if (!versionId) return { status: 400, error: 'Missing record.id' }

  const notFound = { status: 404, error: 'Post version not found' }

  if (isServiceCall) {
    const record = await loadVersion()
    return record ? { record } : notFound
  }

  if (!authHeader) return { status: 401, error: 'Missing Authorization header' }
  const { user, error } = await getUser()
  if (error || !user) return { status: 401, error: 'Invalid JWT' }

  const { visible, isAdmin } = await callerView()
  if (!visible) return notFound

  const record = await loadVersion()
  if (!record) return notFound

  if (!isAdmin || record.status !== 'PENDING_APPROVAL') {
    return {
      status: 403,
      error: 'Only an Owner or Admin can resend the approval link of a deliverable awaiting approval',
    }
  }
  return { record }
}
