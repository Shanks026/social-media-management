import { supabase } from '@/lib/supabase'

/**
 * Resolves the workspace scope for the current session.
 * - Admins (agency owners): workspaceUserId === their own UID
 * - Members (invited teammates): workspaceUserId === the agency owner's UID
 *
 * Use this in plain async mutation functions instead of supabase.auth.getUser()
 * when you need the user_id to scope DB writes correctly.
 */
export async function resolveWorkspace() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) throw new Error('Not authenticated')

  // Every membership row, active or not, so "removed" (inactive rows only)
  // can be told apart from "no row at all" (an Owner). AuthContext's
  // resolver reads them the same way.
  const { data: rows, error } = await supabase
    .from('agency_members')
    .select('agency_user_id, is_active')
    .eq('member_user_id', user.id)

  // A failed lookup (network blip, token mid-refresh) must not read as "no
  // membership row": that would resolve an invited member to their own uid
  // and scope their reads and writes to the wrong workspace (B17). Fail the
  // caller instead; AuthContext's resolver makes the same choice.
  if (error) {
    throw new Error("Couldn't confirm your workspace. Check your connection and try again.", {
      cause: error,
    })
  }

  const active = rows?.find((r) => r.is_active)
  if (active) return { user, workspaceUserId: active.agency_user_id }

  // Inactive rows only: the member was removed and belongs nowhere else.
  // Falling through to their own uid would drop them into a dormant personal
  // scope (E3 follow-up, #110 note).
  if (rows?.length > 0) {
    throw new Error('You were removed from this workspace.')
  }

  // No row at all: an Owner whose own row isn't visible (first-signup race).
  return { user, workspaceUserId: user.id }
}
