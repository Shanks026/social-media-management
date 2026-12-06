// Deliverables API (ADR 0007): plain async functions (the unit-test surface,
// callable outside React), read hooks, and a hook per mutation that owns the
// cache invalidation. Components never call useQuery/useMutation or import
// supabase for Deliverables.
import { supabase } from '@/lib/supabase'
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, format } from 'date-fns'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { useApiMutation } from '@/api/mutation'
import { asReadableError } from '@/api/refusal'
import { uploadPostImage } from '@/api/storage'
import { CONTENT_EDITABLE_STATUSES } from '@/lib/domain/deliverableStatus'
import {
  postKeys,
  campaignKeys,
  clientKeys,
  taskKeys,
  reportKeys,
  subscriptionKeys,
} from '@/api/queryKeys'

export { postKeys }

// A Deliverable's status, dates and media show up across the app: its own
// lists and calendar, campaign progress and analytics, client pipelines, the
// tasks that link it and client reports.
export function invalidateDeliverables(queryClient) {
  for (const queryKey of [postKeys.all, campaignKeys.all, clientKeys.all, taskKeys.all, reportKeys.all]) {
    queryClient.invalidateQueries({ queryKey })
  }
}

// Creating, deleting or re-uploading media also moves the storage figure on
// the subscription row.
function invalidateDeliverablesAndStorage(queryClient) {
  invalidateDeliverables(queryClient)
  queryClient.invalidateQueries({ queryKey: subscriptionKeys.all })
}

/**
 * Fetches all posts for a client, joining the current version data.
 */
export async function fetchAllPostsByClient(clientId) {
  const { data, error } = await supabase
    .from('posts')
    .select(
      `
      id,
      client_id,
      campaign_id,
      created_by,
      campaigns ( name ),
      post_versions!fk_current_version (
        id,
        title,
        content,
        media_urls,
        platform,
        status,
        version_number,
        created_at,
        updated_at,
        published_at,
        target_date,
        admin_notes,
        platform_schedules,
        deliverable_type,
        created_by
      )
    `,
    )
    .eq('client_id', clientId)

  if (error) throw error

  return data.map((post) => {
    // Note: post.post_versions will be a single object, not an array,
    // because fk_current_version is a many-to-one relationship.
    const latest = post.post_versions || {}
    return {
      ...latest,
      platforms: latest.platform || [],
      id: post.id,
      version_id: latest.id,
      actual_post_id: post.id,
      client_id: post.client_id,
      display_date: latest.created_at || new Date().toISOString(),
      campaign_id: post.campaign_id,
      campaign_name: post.campaigns?.name,
      created_by: latest.created_by || null,
      // Original deliverable creator (posts.created_by) — authorizes deletion.
      deliverable_creator_id: post.created_by || null,
    }
  })
}

/**
 * All deliverables across every client in the workspace — same per-item shape
 * as fetchAllPostsByClient, plus client identity fields (client_name,
 * client_logo, is_internal) so a cross-client picker can label each row.
 * Used by the task deliverable picker when no client is selected ("General").
 */
export async function fetchAllDeliverables(userId) {
  const { data, error } = await supabase
    .from('posts')
    .select(
      `
      id,
      client_id,
      campaign_id,
      campaigns!campaign_id ( name ),
      clients!inner ( id, name, logo_url, is_internal, user_id ),
      post_versions!fk_current_version (
        id, title, media_urls, platform, status, target_date, created_at, created_by
      )
    `,
    )
    .eq('clients.user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw error

  return (data ?? [])
    .filter((post) => post.post_versions)
    .map((post) => {
      const latest = post.post_versions || {}
      const c = post.clients || {}
      return {
        ...latest,
        platforms: latest.platform || [],
        id: post.id,
        version_id: latest.id,
        actual_post_id: post.id,
        client_id: post.client_id,
        campaign_id: post.campaign_id,
        campaign_name: post.campaigns?.name,
        created_by: latest.created_by || null,
        client_name: c.name || 'Unknown',
        client_logo: c.logo_url || null,
        is_internal: c.is_internal || false,
      }
    })
}

/**
 * Minimal single-post lookup for small previews (e.g. a task's linked
 * deliverable badge/row) — same shape as fetchAllPostsByClient's per-item
 * result, but scoped to one id instead of a whole client. Lighter than
 * fetchPostDetails, which also joins share_tokens and full client info.
 */
export async function fetchPostSummary(postId) {
  const { data, error } = await supabase
    .from('posts')
    .select(
      `
      id,
      client_id,
      post_versions!fk_current_version ( title, media_urls, platform, status, target_date )
    `,
    )
    .eq('id', postId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null

  const latest = data.post_versions || {}
  return {
    id: data.id,
    client_id: data.client_id,
    title: latest.title,
    media_urls: latest.media_urls,
    platforms: latest.platform || [],
    status: latest.status,
    target_date: latest.target_date,
  }
}

/**
 * HELPER: Extracts the storage path from a public URL
 * Use this to ensure we are sending the correct path to .remove()
 */
const getPathFromUrl = (url) => {
  if (!url) return null
  const bucketSegment = '/public/post-media/'
  if (url.includes(bucketSegment)) {
    return url.split(bucketSegment)[1]
  }
  return null
}

/**
 * Fetches details for a post, joining client branding data.
 */
export async function fetchPostDetails(id) {
  // 1. Try to fetch assuming 'id' is a Parent Post ID
  const { data: parentData } = await supabase
    .from('posts')
    .select(
      `
      id,
      client_id,
      created_by,
      campaign_id,
      custom_fields,
      campaigns!campaign_id ( name ),
      clients ( name, logo_url, email, social_links, industry, is_internal ),
      post_versions!fk_current_version ( * )
    `,
    )
    .eq('id', id)
    .maybeSingle()

  if (parentData?.post_versions) {
    return {
      ...parentData.post_versions,
      platforms: parentData.post_versions.platform || [],
      actual_post_id: parentData.id,
      // Original deliverable creator (posts.created_by) — distinct from the
      // spread version's created_by. Used to gate delete (creator or admin).
      deliverable_creator_id: parentData.created_by,
      // The Deliverable's Custom fields, shared by every Version (#322).
      custom_fields: parentData.custom_fields ?? {},
      clients: parentData.clients,
      campaign: parentData.campaign_id
        ? { id: parentData.campaign_id, name: parentData.campaigns?.name }
        : null,
    }
  }

  // 2. FALLBACK: Try to fetch assuming 'id' is a Version ID
  const { data: versionData, error } = await supabase
    .from('post_versions')
    .select(
      `
      *,
      posts!post_versions_post_id_fkey (
        id,
        client_id,
        created_by,
        campaign_id,
        custom_fields,
        campaigns!campaign_id ( name ),
        clients ( name, logo_url, email, social_links, industry, is_internal )
      )
    `,
    )
    .eq('id', id)
    .maybeSingle()

  if (error) throw error

  if (versionData) {
    return {
      ...versionData,
      platforms: versionData.platform || [],
      actual_post_id: versionData.posts.id,
      deliverable_creator_id: versionData.posts.created_by,
      custom_fields: versionData.posts.custom_fields ?? {},
      clients: versionData.posts.clients,
      campaign: versionData.posts.campaign_id
        ? { id: versionData.posts.campaign_id, name: versionData.posts.campaigns?.name }
        : null,
    }
  }

  throw new Error('Post or Version not found')
}

export async function createDraftPost({
  clientId,
  content, // Coming from form.content
  mediaUrls, // If they are already uploaded
  platforms,
  title,
  target_date,
  adminNotes,
  platformSchedules,
  campaignId,
  deliverableType,
}) {
  // created_by is the signed-in caller, stamped by the database (ADR 0008).
  const { error } = await supabase.rpc('create_post_draft_v3', {
    p_client_id: clientId,
    p_title: title,
    p_content: content, // This maps to "content" in your response
    p_media_urls: mediaUrls || [],
    p_platform: platforms || [],
    p_target_date: target_date ?? null,
    p_admin_notes: adminNotes || null,
    p_platform_schedules: platformSchedules ?? null,
    p_campaign_id: campaignId ?? null,
    p_deliverable_type: deliverableType ?? null,
  })

  if (error) throw error
}

/**
 * Deletes a post AND all its associated media from storage
 */
// api/posts.js

export const deletePost = async (postId) => {
  try {
    // Collect media paths first (needed for cleanup after the row is gone).
    const { data: versions, error: fetchError } = await supabase
      .from('post_versions')
      .select('media_urls')
      .eq('post_id', postId)

    if (fetchError) throw fetchError

    const allUrls = versions.flatMap((v) => v.media_urls || [])
    const uniquePaths = [...new Set(allUrls.map(getPathFromUrl))].filter(
      Boolean,
    )

    // Delete the post row FIRST — this is the RLS authorization gate (only the
    // creator or a workspace admin may delete). Doing this before touching
    // storage means an unauthorized/blocked delete never orphans media.
    const { data: dbData, error: dbError } = await supabase
      .from('posts')
      .delete()
      .eq('id', postId)
      .select()

    if (dbError) throw dbError
    if (!dbData || dbData.length === 0) {
      // RLS filtered the row out — not the creator and not an admin.
      throw new Error('You can only delete deliverables you created.')
    }

    // Row is gone → safe to clean up its media. Storage usage is updated by
    // the storage.objects trigger.
    if (uniquePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from('post-media')
        .remove(uniquePaths)

      if (storageError) {
        console.error('Storage cleanup failed:', storageError)
        // Row already deleted — surface but don't fail the whole op.
      }
    }

    return dbData
  } catch (error) {
    console.error('Detailed Delete Error:', error)
    throw error
  }
}

export async function updatePost(
  versionId,
  { title, content, mediaUrls, platforms, target_date, admin_notes, platformSchedules, campaignId, postId, deliverableType },
) {
  const { data, error } = await supabase
    .from('post_versions')
    .update({
      title,
      content,
      media_urls: mediaUrls,
      platform: platforms,
      target_date: target_date ?? null,
      admin_notes: admin_notes,
      platform_schedules: platformSchedules ?? null,
      deliverable_type: deliverableType ?? null,
    })
    .eq('id', versionId)
    // The same rule the database enforces (prevent_illegal_updates); a Member's
    // narrower set is refused there with its own message.
    .in('status', CONTENT_EDITABLE_STATUSES)
    .select()

  if (error) throw error

  if (data?.length === 0) {
    throw new Error(
      "This deliverable can't be edited once it's with the client. Ask for revisions to create a new version.",
    )
  }

  // Update campaign_id on the posts row when postId is provided
  if (postId !== undefined && campaignId !== undefined) {
    const { error: postError } = await supabase
      .from('posts')
      .update({ campaign_id: campaignId || null })
      .eq('id', postId)
    if (postError) throw postError
  }

  return data
}

// ADR 0004: the status changes only through the database function, which
// checks the caller (Owner/Admin), the move (APPROVED → DELIVERED) and tells
// the Deliverable's creator. An empty note leaves admin_notes as it was.
export async function markPostDelivered(versionId, deliveryNote) {
  const { error } = await supabase.rpc('mark_delivered', {
    p_version_id: versionId,
    p_note: deliveryNote?.trim() || null,
  })
  if (error) throw error
}

/**
 * A new DRAFT Version after the Client asked for revisions. The database
 * archives the current one and stamps the caller as created_by (ADR 0008).
 * @returns the new Version's id
 */
export async function createRevision(versionId, adminNotes) {
  const { data, error } = await supabase.rpc('create_revision_version', {
    p_parent_version_id: versionId,
    p_admin_notes: adminNotes || '',
  })
  if (error) throw error
  return data
}
// api/posts.js

/**
 * Removes a single image from a post version and deletes it from storage.
 */
export async function deleteIndividualMedia(
  versionId,
  urlToDelete,
  currentMediaUrls,
) {
  const path = getPathFromUrl(urlToDelete)
  if (!path) throw new Error('Invalid media path')

  // 1. Update the Database for THIS version first
  const updatedUrls = currentMediaUrls.filter((url) => url !== urlToDelete)
  const { error: dbError } = await supabase
    .from('post_versions')
    .update({ media_urls: updatedUrls })
    .eq('id', versionId)

  if (dbError) throw dbError

  // 2. CHECK: Is any other version of this post (or any other post) still using this URL?
  const { count } = await supabase
    .from('post_versions')
    .select('*', { count: 'exact', head: true })
    .contains('media_urls', [urlToDelete])

  // 3. Only delete from storage if count is 0 (no other version references it)
  if (count === 0) {
    const { error: storageError } = await supabase.storage
      .from('post-media')
      .remove([path])

    if (storageError) console.error('Storage cleanup failed:', storageError)
  }

  return updatedUrls
}

/**
 * Called from DraftPostForm (edit mode) before updatePost.
 * Checks each removed URL — if only the current version references it (count <= 1),
 * deletes from the bucket (the storage.objects trigger updates usage).
 */
export async function cleanupRemovedMedia(urlsToRemove) {
  if (!urlsToRemove.length) return

  const pathsToDelete = []

  for (const url of urlsToRemove) {
    const path = getPathFromUrl(url)
    if (!path) continue

    // At this point the URL is still in the DB for the current version being edited.
    // count === 1 means only this version uses it → safe to delete from bucket.
    const { count } = await supabase
      .from('post_versions')
      .select('*', { count: 'exact', head: true })
      .contains('media_urls', [url])

    if (count <= 1) {
      pathsToDelete.push(path)
    }
  }

  if (pathsToDelete.length > 0) {
    await supabase.storage.from('post-media').remove(pathsToDelete)
  }
}

export async function fetchGlobalCalendar({ currentMonth }) {
  const startDate = startOfWeek(startOfMonth(currentMonth)).toISOString()
  const endDate = endOfWeek(endOfMonth(currentMonth)).toISOString()

  // The function reads the caller's workspace itself (ADR 0008).
  const { data, error } = await supabase.rpc('get_global_calendar', {
    p_start_date: startDate,
    p_end_date: endDate,
  })

  if (error) throw error
  const rows = data || []
  if (!rows.length) return rows

  // get_global_calendar doesn't return platform_schedules, which
  // displayStatus needs to show (and filter) partially published
  // deliverables (B9). Fetch them for the month's versions and merge.
  const { data: schedules, error: schedError } = await supabase
    .from('post_versions')
    .select('id, platform_schedules')
    .in('id', rows.map((r) => r.version_id))
  if (schedError) throw schedError

  const byId = new Map((schedules || []).map((s) => [s.id, s.platform_schedules]))
  return rows.map((r) => ({ ...r, platform_schedules: byId.get(r.version_id) ?? null }))
}

/**
 * Deliverables for the calendar grid around `currentMonth`, in the caller's
 * workspace (get_global_calendar resolves it). workspaceUserId only scopes the
 * cache (ADR 0007).
 */
export function useGlobalCalendar({ currentMonth, clientId = null, view } = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: postKeys.calendar(workspaceUserId, {
      clientId,
      view,
      month: format(currentMonth, 'yyyy-MM-dd'),
    }),
    queryFn: () =>
      fetchGlobalCalendar({ currentMonth }),
    enabled: !!workspaceUserId,
  })
}

// ── Phase 5: Internal approval workflow ──────────────────────────────────────

export async function submitForInternalApproval(versionId) {
  const { error } = await supabase.rpc('submit_for_internal_approval', {
    p_post_version_id: versionId,
  })
  if (error) throw error
}

export async function approveInternally(versionId) {
  const { error } = await supabase.rpc('approve_internally', {
    p_post_version_id: versionId,
  })
  if (error) throw error
}

export async function requestInternalChanges(versionId, notes) {
  const { error } = await supabase.rpc('request_internal_changes', {
    p_post_version_id: versionId,
    p_notes: notes || null,
  })
  if (error) throw error
}

// ── Client approval ─────────────────────────────────────────────────────────

/**
 * Moves a version to PENDING_APPROVAL. The database queues the client's
 * approval email in the same step (#175), so a failed status change can't send
 * one (B10), and a failed send reaches the Owner/Admins as an `email_failed`
 * notification.
 */
export async function sendPostForClientApproval(version) {
  const { error } = await supabase.rpc('send_post_for_approval', {
    p_post_version_id: version.id,
  })
  if (error) throw error
}

/**
 * Emails the client a fresh review link. The edge function deactivates the
 * Version's old links and mints the new one; review links are never written
 * from the browser. Not a status change, so it stays a direct edge-function call.
 */
export async function resendApprovalLink(version) {
  if (!version?.clients?.email) throw new Error('This client has no email address.')

  const { error: sendError } = await supabase.functions.invoke('send-approval-email', {
    body: { record: { id: version.id, status: 'PENDING_APPROVAL' } },
  })
  // Plain words, not supabase-js's "Edge Function returned a non-2xx status code" (B5).
  if (sendError) {
    throw new Error("The approval email couldn't be sent. Please try again in a moment.", { cause: sendError })
  }
}

export function usePendingApprovals() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: postKeys.pendingApprovals(workspaceUserId),
    enabled: !!workspaceUserId,
    queryFn: async () => {
      // The workspace predicate is explicit, not just implied by RLS. RLS stays
      // authoritative, but this query previously filtered on status alone — so a
      // single over-permissive policy was enough to surface other workspaces'
      // deliverables here (which is exactly what happened).
      const { data, error } = await supabase
        .from('post_versions')
        .select(`
          id,
          title,
          content,
          media_urls,
          platform,
          target_date,
          admin_notes,
          updated_at,
          submitted_by,
          deliverable_type,
          workspace:clients!post_versions_client_id_fkey!inner ( user_id ),
          posts!post_versions_post_id_fkey (
            id,
            client_id,
            clients ( id, name, logo_url, is_internal )
          )
        `)
        .eq('status', 'SUBMITTED')
        .eq('workspace.user_id', workspaceUserId)
        .order('updated_at', { ascending: true })

      if (error) throw error

      return (data || []).map((v) => {
        const mapped = {
          ...v,
          actual_post_id: v.posts?.id,
          client_id: v.posts?.client_id,
          client: v.posts?.clients,
          platforms: v.platform || [],
        }
        // `workspace` exists only to drive the join filter — keep it out of the
        // shape consumers see.
        delete mapped.workspace
        return mapped
      })
    },
  })
}

export function usePendingApprovalsCount() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: postKeys.pendingApprovalsCount(workspaceUserId),
    enabled: !!workspaceUserId,
    refetchInterval: 60_000,
    queryFn: async () => {
      // Same explicit workspace predicate as usePendingApprovals — the sidebar
      // badge must not count other workspaces' submissions.
      const { count, error } = await supabase
        .from('post_versions')
        .select('id, workspace:clients!post_versions_client_id_fkey!inner(user_id)', {
          count: 'exact',
          head: true,
        })
        .eq('status', 'SUBMITTED')
        .eq('workspace.user_id', workspaceUserId)

      if (error) throw error
      return count ?? 0
    },
  })
}

export function useApprovalLog({ action = null, page = 0, pageSize = 25 } = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: postKeys.approvalLog(workspaceUserId, action, page),
    enabled: !!workspaceUserId,
    queryFn: async () => {
      const [{ data, error }, { data: countData, error: countError }] = await Promise.all([
        supabase.rpc('get_approval_log', {
          p_action: action ?? null,
          p_limit: pageSize,
          p_offset: page * pageSize,
        }),
        supabase.rpc('get_approval_log_count', { p_action: action ?? null }),
      ])
      if (error) throw error
      if (countError) throw countError
      return { events: data ?? [], total: Number(countData ?? 0) }
    },
  })
}

export function useApprovalLogCount(action) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: postKeys.approvalLogCount(workspaceUserId, action),
    enabled: !!workspaceUserId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_approval_log_count', {
        p_action: action ?? null,
      })
      if (error) throw error
      return Number(data ?? 0)
    },
  })
}

export async function deleteApprovalEvents(ids) {
  const { error } = await supabase.rpc('delete_approval_events', { p_ids: ids })
  if (error) throw error
}

export function useMySubmissions({ status = null, page = 0, pageSize = 25 } = {}) {
  const { user } = useAuth()
  return useQuery({
    queryKey: postKeys.mySubmissions(user?.id, status, page),
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_submissions', {
        p_status: status ?? null,
        p_page: page,
        p_page_size: pageSize,
      })
      if (error) throw error
      return data ?? []
    },
  })
}

export function useMySubmissionsCount(status = null) {
  const { user } = useAuth()
  return useQuery({
    queryKey: postKeys.mySubmissionsCount(user?.id, status),
    enabled: !!user?.id,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_submissions_count', {
        p_status: status ?? null,
      })
      if (error) throw error
      return Number(data ?? 0)
    },
  })
}

// ─── Public review (unauthenticated, token from the URL) ───────────────────────

/**
 * Fetches the deliverable + agency branding for /review/:token via SECURITY
 * DEFINER RPCs, so it works with or without a session.
 *
 * Returns `null` ONLY when the RPC succeeded and matched no live token — i.e. the
 * link really is invalid or expired. A transient failure throws instead, so the
 * page can retry and show a "try again" state rather than telling a client their
 * link expired. Previously any error was swallowed into the same null, which is
 * why a stale JWT being refreshed on first load rendered "Link Expired" and a
 * reload then worked.
 */
export function usePostReview(token) {
  return useQuery({
    queryKey: postKeys.review(token),
    enabled: !!token,
    staleTime: 0,
    retry: 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_post_by_token', {
        p_token: token,
      })
      if (error) throw error
      const post = data?.[0] ?? null
      if (!post) return { post: null, branding: null }

      // Branding is best-effort — never fail the whole page over it.
      let branding = null
      try {
        const { data: b } = await supabase.rpc('get_agency_branding_by_token', {
          p_token: token,
        })
        branding = b?.[0] ?? null
      } catch (err) {
        console.error('Branding lookup failed:', err)
      }

      return { post, branding }
    },
  })
}

// ─── Reads (hooks) ────────────────────────────────────────────────────────────

/** Every Deliverable of one client, current version each (client tabs, lists). */
export function usePostsByClient(clientId, options = {}) {
  return useQuery({
    ...options,
    queryKey: postKeys.byClient(clientId),
    queryFn: () => fetchAllPostsByClient(clientId),
    enabled: !!clientId && (options.enabled ?? true),
  })
}

/** Every Deliverable in the workspace, labelled by client (the task picker). */
export function useAllDeliverables(options = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    ...options,
    queryKey: postKeys.picker(workspaceUserId),
    queryFn: () => fetchAllDeliverables(workspaceUserId),
    enabled: !!workspaceUserId && (options.enabled ?? true),
  })
}

/**
 * Deliverables a task can link: one client's when a client is chosen, else
 * every client's, labelled by client ("General" tasks).
 */
export function useDeliverableOptions(clientId, { enabled = true } = {}) {
  const byClient = usePostsByClient(clientId, { enabled: enabled && !!clientId })
  const all = useAllDeliverables({ enabled: enabled && !clientId })
  return clientId ? byClient : all
}

/** One version with its post and client, by version (or post) id. */
export function usePostDetails(versionId) {
  return useQuery({
    queryKey: postKeys.detail(versionId),
    queryFn: () => fetchPostDetails(versionId),
    enabled: !!versionId,
    retry: false,
  })
}

export async function fetchPostVersions(postId) {
  const { data, error } = await supabase
    .from('post_versions')
    .select('id, version_number, status, created_at, created_by, client_notes')
    .eq('post_id', postId)
    .order('version_number', { ascending: false })
  if (error) throw error
  return data
}

/** A post's version history, newest first. */
export function usePostVersions(postId) {
  return useQuery({
    queryKey: postKeys.versions(postId),
    queryFn: () => fetchPostVersions(postId),
    enabled: !!postId,
  })
}

/** The statuses the week timeline shows: committed work with a date. */
export const WEEK_STATUSES = ['SCHEDULED', 'APPROVED']

/**
 * The SCHEDULED or APPROVED Deliverables (by their current Version) dated
 * between `from` and `to`, for one Client or, with no `clientId`, the whole
 * workspace. The database applies the window, so the dashboard doesn't load
 * every Deliverable to show seven days (#198).
 */
export async function fetchWeekPosts({ clientId = null, workspaceUserId, from, to }) {
  let query = supabase
    .from('posts')
    .select(`
      id,
      client_id,
      post_versions!fk_current_version!inner ( id, title, status, platform, target_date ),
      clients!inner ( id, name, logo_url, is_internal, user_id )
    `)
    .in('post_versions.status', WEEK_STATUSES)
    .gte('post_versions.target_date', from.toISOString())
    .lte('post_versions.target_date', to.toISOString())
  query = clientId
    ? query.eq('client_id', clientId)
    : query.eq('clients.user_id', workspaceUserId)

  const { data, error } = await query
  if (error) throw error

  return (data || []).map((p) => ({
    ...p.post_versions,
    id: p.id,
    version_id: p.post_versions.id,
    client_id: p.client_id,
    client_name: p.clients?.name,
    client_logo: p.clients?.logo_url,
    is_internal: p.clients?.is_internal,
    platforms: p.post_versions.platform || [],
  }))
}

/** {@link fetchWeekPosts} as a hook; `clientId` omitted means the workspace. */
export function useWeekPosts({ clientId = null, from, to }, options = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    ...options,
    queryKey: postKeys.week(workspaceUserId, { clientId, from: from.toISOString() }),
    queryFn: () => fetchWeekPosts({ clientId, workspaceUserId, from, to }),
    enabled: !!workspaceUserId && (options.enabled ?? true),
  })
}

/** How many Deliverables the workspace has made (the trial-expired page). */
export function useWorkspacePostCount() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: postKeys.trialCount(workspaceUserId),
    enabled: !!workspaceUserId,
    staleTime: Infinity,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('posts')
        .select('id, clients!inner(user_id)', { count: 'exact', head: true })
        .eq('clients.user_id', workspaceUserId)
      if (error) throw error
      return count || 0
    },
  })
}

// ─── Mutations ────────────────────────────────────────────────────────────────

/**
 * Create a draft Deliverable, or update an editable version. Media removed in
 * the form is cleaned up first (only when no other version uses it), new files
 * are uploaded, and the kept and new URLs are saved together.
 *
 * @param {object} args
 * @param {string|null} args.versionId     set when editing
 * @param {string} [args.postId]           the parent post, when editing (moves campaign)
 * @param {string} args.clientId
 * @param {string[]} [args.removedMediaUrls]
 * @param {string[]} [args.keptMediaUrls]  already-uploaded URLs to keep
 * @param {File[]} [args.newFiles]
 * @param {object} args.fields             title, content, platforms, target_date,
 *   adminNotes, platformSchedules, campaignId, deliverableType
 */
export async function saveDeliverable({
  versionId = null,
  postId,
  clientId,
  removedMediaUrls = [],
  keptMediaUrls = [],
  newFiles = [],
  fields,
}) {
  if (versionId) await cleanupRemovedMedia(removedMediaUrls)

  const newMediaUrls = await Promise.all(
    newFiles.map((file) => uploadPostImage({ file, clientId })),
  )
  const payload = { ...fields, clientId, mediaUrls: [...keptMediaUrls, ...newMediaUrls] }

  if (versionId) return updatePost(versionId, { ...payload, postId })
  return createDraftPost(payload)
}

export function useSaveDeliverable(options) {
  return useApiMutation(saveDeliverable, invalidateDeliverablesAndStorage, options)
}

export function useCreateRevision(options) {
  return useApiMutation(
    ({ versionId, adminNotes }) => createRevision(versionId, adminNotes),
    invalidateDeliverables,
    options,
  )
}

export function useDeletePost(options) {
  return useApiMutation(
    (postId) => {
      if (!postId) throw new Error('Post ID missing')
      return deletePost(postId)
    },
    invalidateDeliverablesAndStorage,
    options,
  )
}

export function useMarkPostDelivered(options) {
  return useApiMutation(
    ({ versionId, deliveryNote }) => markPostDelivered(versionId, deliveryNote),
    invalidateDeliverables,
    options,
  )
}

/** Owner/Admin: approve a non-social deliverable without Client approval. */
export async function approveDeliverable(versionId) {
  const { error } = await supabase.rpc('approve_deliverable', { p_version_id: versionId })
  if (error) throw error
}

export function useApproveDeliverable(options) {
  return useApiMutation(approveDeliverable, invalidateDeliverables, options)
}

/**
 * Owner/Admin: schedule a Social deliverable without Client approval. The
 * database decides whether it needs `targetDate`: a per-platform deliverable
 * already carries its dates, and a single-date one without a date is refused.
 */
export async function scheduleDeliverable({ versionId, targetDate }) {
  const { error } = await supabase.rpc('schedule_deliverable', {
    p_version_id: versionId,
    p_target_date: targetDate ? targetDate.toISOString() : null,
  })
  if (error) throw error
}

export function useScheduleDeliverable(options) {
  return useApiMutation(scheduleDeliverable, invalidateDeliverables, options)
}

/**
 * Mark one platform of a per-platform deliverable published; the last one
 * marks the whole deliverable PUBLISHED. The database emails the client either
 * way, and tells the Owner/Admins (`email_failed`) if that email fails.
 *
 * @returns {{ versionId, platform, allPublished }}
 */
export async function markPlatformPublished({ versionId, platform }) {
  const { data, error } = await supabase.rpc('mark_platform_published', {
    p_version_id: versionId,
    p_platform: platform,
  })
  if (error) throw error
  return { versionId, platform, allPublished: data === true }
}

export function useMarkPlatformPublished(options) {
  return useApiMutation(markPlatformPublished, invalidateDeliverables, options)
}

/** Mark a deliverable PUBLISHED; the database emails the client. */
export async function markPublished(versionId) {
  const { error } = await supabase.rpc('mark_published', { p_version_id: versionId })
  if (error) throw error
}

export function useMarkPublished(options) {
  return useApiMutation(markPublished, invalidateDeliverables, options)
}

export function useSendPostForClientApproval(options) {
  return useApiMutation(sendPostForClientApproval, invalidateDeliverables, options)
}

export function useResendApprovalLink(options) {
  return useApiMutation(resendApprovalLink, invalidateDeliverables, options)
}

export function useSubmitForInternalApproval(options) {
  return useApiMutation(submitForInternalApproval, invalidateDeliverables, options)
}

export function useApproveInternally(options) {
  return useApiMutation(approveInternally, invalidateDeliverables, options)
}

export function useRequestInternalChanges(options) {
  return useApiMutation(
    ({ versionId, notes }) => requestInternalChanges(versionId, notes),
    invalidateDeliverables,
    options,
  )
}

export function useDeletePostMedia(options) {
  return useApiMutation(
    ({ versionId, url, mediaUrls }) => deleteIndividualMedia(versionId, url, mediaUrls),
    invalidateDeliverablesAndStorage,
    options,
  )
}

/** Remove entries from the approval log (approvals page, my submissions). */
export function useDeleteApprovalEvents(options) {
  return useApiMutation(deleteApprovalEvents, (queryClient) =>
    queryClient.invalidateQueries({ queryKey: postKeys.all }), options)
}

/**
 * The client's decision from a public review link (no auth): `APPROVE` or
 * `REQUEST_REVISIONS` (with feedback). The database picks the status and
 * returns it: SCHEDULED (Social), APPROVED (non-social) or NEEDS_REVISION.
 */
export async function respondToPostReview({ token, decision, feedback }) {
  const { data, error } = await supabase.rpc('submit_review_decision', {
    p_token: token,
    p_decision: decision,
    p_feedback: feedback,
  })
  if (error) throw asReadableError(error)
  return data
}
