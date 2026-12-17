import { supabase } from '@/lib/supabase'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { displayStatus } from '@/lib/domain/deliverableStatus'
import { postKeys } from '@/api/queryKeys'

/**
 * Builds a Supabase query for global posts with dynamic filters.
 */
function buildPostsQuery(userId, filters = {}) {
  const { search, status, clientId, platform, dateRange, campaignId, deliverableType } = filters

  let query = supabase
    .from('posts')
    .select(
      `
      id,
      client_id,
      campaign_id,
      created_by,
      custom_fields,
      campaigns!campaign_id ( id, name ),
      clients!inner (
        id,
        name,
        logo_url,
        is_internal
      ),
      post_versions!fk_current_version (
        id,
        title,
        content,
        media_urls,
        platform,
        status,
        version_number,
        target_date,
        created_at,
        updated_at,
        published_at,
        platform_schedules,
        deliverable_type,
        created_by
      )
    `,
    )
    .eq('clients.user_id', userId)

  // --- Client Context Logic ---
  if (clientId === 'INTERNAL') {
    query = query.eq('clients.is_internal', true)
  } else if (clientId === 'CLIENTS') {
    query = query.eq('clients.is_internal', false)
  } else if (clientId && clientId !== 'all') {
    query = query.eq('client_id', clientId)
  }

  // --- Status filter (applied on post_versions) ---
  // PARTIALLY_PUBLISHED is UI-only — these are SCHEDULED rows filtered client-side
  if (status && status !== 'ALL') {
    query = query.eq(
      'post_versions.status',
      status === 'PARTIALLY_PUBLISHED' ? 'SCHEDULED' : status,
    )
  }

  // --- Platform filter (platform is text[], use contains) ---
  if (platform && platform !== 'all') {
    query = query.contains('post_versions.platform', [platform])
  }

  // --- Search (ilike on content) ---
  if (search) {
    query = query.ilike('post_versions.content', `%${search}%`)
  }

  // --- Date range ---
  if (dateRange?.from) {
    query = query.gte('post_versions.target_date', dateRange.from.toISOString())
  }
  if (dateRange?.to) {
    query = query.lte('post_versions.target_date', dateRange.to.toISOString())
  }

  // --- Campaign filter ---
  if (campaignId && campaignId !== 'all') {
    query = query.eq('campaign_id', campaignId)
  }

  // --- Deliverable type (a Key of the workspace's Vocabulary) ---
  if (deliverableType) {
    query = query.eq('post_versions.deliverable_type', deliverableType)
  }

  // Newest Deliverable first. Rows created in one transaction (seed data, a
  // bulk import) share created_at, and Postgres returns ties in no fixed
  // order, so an edit could move a card to the end; the id breaks the tie.
  return query.order('created_at', { ascending: false }).order('id', { ascending: false })
}

/**
 * Normalize raw Supabase response into a flat array of posts.
 */
function normalizePosts(data) {
  if (!data) return []
  return data
    .filter((row) => row.post_versions) // skip posts with no current version
    .map((row) => {
      const v = row.post_versions
      const c = row.clients
      return {
        id: row.id,
        actual_post_id: row.id,
        client_id: row.client_id,
        version_id: v.id,
        title: v.title,
        content: v.content,
        media_urls: v.media_urls || [],
        platforms: v.platform || [],
        status: v.status,
        version_number: v.version_number,
        target_date: v.target_date,
        created_at: v.created_at,
        updated_at: v.updated_at,
        platform_schedules: v.platform_schedules,
        deliverable_type: v.deliverable_type || null,
        // Client info
        client_name: c?.name || 'Unknown',
        client_logo: c?.logo_url,
        is_internal: c?.is_internal || false,
        // Campaign info
        campaign_id: row.campaign_id || null,
        campaign_name: row.campaigns?.name || null,
        created_by: v.created_by || null,
        // Original deliverable creator (posts.created_by) — authorizes deletion.
        deliverable_creator_id: row.created_by || null,
        // The Deliverable's Custom fields, for the table's optional columns (#324).
        custom_fields: row.custom_fields ?? {},
      }
    })
}

/**
 * Hook: Fetch all posts across every client with dynamic filters.
 *
 * @param {Object} filters - { search, status, clientId, platform, dateRange, campaignId, deliverableType }
 */
export function useGlobalPosts(filters = {}) {
  const { workspaceUserId } = useAuth()

  return useQuery({
    queryKey: postKeys.global(workspaceUserId, filters),
    queryFn: async () => {
      const { data, error } = await buildPostsQuery(workspaceUserId, filters)
      if (error) throw error
      let posts = normalizePosts(data)
      if (filters.status === 'PARTIALLY_PUBLISHED') {
        posts = posts.filter((p) => displayStatus(p) === 'PARTIALLY_PUBLISHED')
      }
      if (filters.status === 'SCHEDULED') {
        posts = posts.filter((p) => displayStatus(p) === 'SCHEDULED')
      }
      return posts
    },
    enabled: !!workspaceUserId,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
}

/**
 * Hook: status counts for a Deliverable list's tabs, by display status (so
 * PARTIALLY_PUBLISHED is counted apart from SCHEDULED), plus `all`.
 * `clientId` scopes them to one client; without it they cover the workspace.
 */
export function usePostCounts({ clientId = null } = {}) {
  const { workspaceUserId } = useAuth()

  return useQuery({
    queryKey: postKeys.globalCounts(workspaceUserId, clientId),
    queryFn: async () => {
      let query = supabase
        .from('posts')
        .select(
          `
          id,
          clients!inner ( is_internal ),
          post_versions!fk_current_version ( status, platform_schedules )
        `,
        )
        .eq('clients.user_id', workspaceUserId)
      if (clientId) query = query.eq('client_id', clientId)
      const { data, error } = await query

      if (error) throw error

      const counts = {
        all: 0,
        DRAFT: 0,
        SUBMITTED: 0,
        CHANGES_REQUESTED: 0,
        READY: 0,
        PENDING_APPROVAL: 0,
        APPROVED: 0,
        SCHEDULED: 0,
        NEEDS_REVISION: 0,
        PARTIALLY_PUBLISHED: 0,
        DELIVERED: 0,
        PUBLISHED: 0,
        ARCHIVED: 0,
      }
      for (const row of data || []) {
        if (!row.post_versions) continue
        counts.all++
        const derived = displayStatus(row.post_versions)
        if (derived in counts) counts[derived]++
      }
      return counts
    },
    enabled: !!workspaceUserId,
    staleTime: 1000 * 30,
  })
}
