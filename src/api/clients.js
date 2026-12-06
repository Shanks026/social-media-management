// Clients API (ADR 0007): plain async functions, read hooks, and a hook per
// mutation that owns the cache invalidation.
import { supabase } from '@/lib/supabase'
import { asReadableError } from '@/api/refusal'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { resolveWorkspace } from '@/lib/workspace'
import { getUrgencyStatus } from '@/lib/client-helpers'
import { isNeedsAttention } from '@/lib/domain/clientStatus'
import { useApiMutation } from '@/api/mutation'
import { clientKeys, subscriptionKeys, postKeys, campaignKeys } from '@/api/queryKeys'

export { clientKeys }

export function useClients() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: clientKeys.options(workspaceUserId),
    queryFn: async () => {
      if (!workspaceUserId) return { internalAccount: null, realClients: [] }

      const { data, error } = await supabase
        .from('clients')
        .select('id, name, logo_url, is_internal, email, address, industry, status')
        .eq('user_id', workspaceUserId)

      if (error) throw error

      return {
        internalAccount: data?.find((c) => c.is_internal) || null,
        realClients: data?.filter((c) => !c.is_internal) || [],
      }
    },
    enabled: !!workspaceUserId,
  })
}

/**
 * HELPER: Extracts the storage path from a public URL
 */
const getPathFromUrl = (url) => {
  if (!url) return null
  // Pattern: .../public/post-media/FOLDER/FILE
  const bucketSegment = '/public/post-media/'
  return url.includes(bucketSegment) ? url.split(bucketSegment)[1] : null
}

/**
 * Returns clients whose next_post_at is overdue or urgent (< 24h).
 * Shares the same query cache as useClientPipeline (ClientHealthGrid).
 */
export function useUrgentClients() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: clientKeys.pipeline(workspaceUserId),
    queryFn: () => fetchClients(),
    enabled: !!workspaceUserId,
    staleTime: 30000,
    select: (data) =>
      (data?.clients ?? [])
        .filter((c) => !c.is_internal)
        .filter((c) => {
          const urgency = getUrgencyStatus(c.pipeline?.next_post_at)
          return isNeedsAttention(urgency?.key)
        })
        .map((c) => ({ id: c.id, name: c.name, logo_url: c.logo_url, next_post_at: c.pipeline.next_post_at })),
  })
}

/**
 * Fetch all clients with pipeline analytics
 */
export async function fetchClients(filters = {}) {
  const {
    search = '',
    industry = 'all',
    tier = 'all',
    urgency = 'all',
    status = 'ACTIVE',
  } = filters

  // The function reads the caller's workspace itself (ADR 0008).
  const { data, error } = await supabase.rpc('get_clients_with_pipeline', {
    p_search: search,
    p_industry: industry,
    p_tier: tier,
    p_urgency: urgency,
    p_status: status,
  })

  if (error) throw error

  const clientIds = (data.clients || []).map((c) => c.id)

  // Total (all-time, all-status) counts — separate from the RPC's status-scoped
  // pipeline breakdown above. Fetched as flat client_id lists and reduced here
  // rather than via a DB function change, since these are cheap, additive counts.
  const [postsRows, campaignsRows, tasksRows] = clientIds.length
    ? await Promise.all([
        supabase.from('posts').select('client_id').in('client_id', clientIds),
        supabase.from('campaigns').select('client_id').in('client_id', clientIds),
        supabase.from('tasks').select('client_id').in('client_id', clientIds),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }]

  if (postsRows.error) throw postsRows.error
  if (campaignsRows.error) throw campaignsRows.error
  if (tasksRows.error) throw tasksRows.error

  const countByClientId = (rows) => {
    const counts = {}
    for (const row of rows) {
      counts[row.client_id] = (counts[row.client_id] ?? 0) + 1
    }
    return counts
  }

  const totalDeliverables = countByClientId(postsRows.data)
  const totalCampaigns = countByClientId(campaignsRows.data)
  const totalTasks = countByClientId(tasksRows.data)

  const clients = (data.clients || []).map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    client_type: c.client_type ?? null,
    logo_url: c.logo_url,
    tier: c.tier,
    industry: c.industry,
    is_internal: c.is_internal,
    platforms: c.platforms || [],
    // Custom field values, for the table's optional columns (#323).
    custom_fields: c.custom_fields ?? {},
    active_campaigns: Number(c.active_campaigns ?? 0),
    avg_monthly_retainer: Number(c.avg_monthly_retainer ?? 0),
    profit_margin: c.profit_margin != null ? Number(c.profit_margin) : null,
    created_at: c.created_at,
    total_deliverables: totalDeliverables[c.id] ?? 0,
    total_campaigns: totalCampaigns[c.id] ?? 0,
    total_tasks: totalTasks[c.id] ?? 0,
    pipeline: {
      drafts: Number(c.drafts),
      pending: Number(c.pending),
      revisions: Number(c.revisions),
      approved: Number(c.approved),
      scheduled: Number(c.scheduled),
      next_post_at: c.next_scheduled,
    },
  }))

  return {
    clients,
    counts: data.counts || { all: 0, urgent: 0, upcoming: 0, idle: 0 },
  }
}

/**
 * Create a client
 */
export async function createClient(payload) {
  const { workspaceUserId } = await resolveWorkspace()

  const { data, error } = await supabase
    .from('clients')
    .insert({
      ...payload,
      user_id: workspaceUserId,
    })
    .select()
    .single()

  if (error) throw error

  // Trigger welcome email
  try {
    const { error: fnError } = await supabase.functions.invoke('send-client-welcome', {
      body: { record: data },
    })
    if (fnError) console.error('[send-client-welcome] failed:', fnError)
  } catch (err) {
    console.error('[send-client-welcome] error:', err)
  }

  return data
}

/**
 * Update a client
 */
export const updateClient = async (id, data) => {
  const { data: result, error } = await supabase
    .from('clients')
    .update(data) // 'data' must be a plain object { name: '...', ... }
    .eq('id', id)
    .select()
    .single()

  if (error) throw error
  return result
}
/**
 * Update a client's status (ACTIVE, PAUSED, ARCHIVED)
 */
export async function updateClientStatus(clientId, status) {
  const { error } = await supabase
    .from('clients')
    .update({ status })
    .eq('id', clientId)
  if (error) throw error
}

/**
 * Delete a client and all associated data and storage files.
 * DB cascade handles: posts, post_versions, campaigns, meetings, notes,
 *   invoices, recurring_invoices, client_documents, document_collections,
 *   proposals.
 * Transactions/expenses keep their rows but client_id is set to NULL.
 * This function additionally cleans up storage files before deletion.
 */
export async function deleteClient(clientId) {
  try {
    // 1. Fetch the client logo URL
    const { data: client, error: clientError } = await supabase
      .from('clients')
      .select('logo_url')
      .eq('id', clientId)
      .single()

    if (clientError) throw clientError

    // 2. Fetch all post-media URLs from every post version for this client
    const { data: versions, error: fetchError } = await supabase
      .from('post_versions')
      .select('media_urls, posts!post_versions_post_id_fkey!inner(client_id)')
      .eq('posts.client_id', clientId)

    if (fetchError) throw fetchError

    // 3. Fetch all document storage paths for this client
    const { data: docs, error: docsError } = await supabase
      .from('client_documents')
      .select('storage_path')
      .eq('client_id', clientId)

    if (docsError) throw docsError

    // 4. Build post-media storage paths
    const postMediaUrls = versions?.flatMap((v) => v.media_urls || []) || []
    if (client.logo_url) postMediaUrls.push(client.logo_url)

    const postMediaPaths = [...new Set(postMediaUrls.map(getPathFromUrl))].filter(Boolean)

    // 5. Build document storage paths
    const documentPaths = (docs || []).map((d) => d.storage_path).filter(Boolean)

    // 6. Delete post-media files
    if (postMediaPaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from('post-media')
        .remove(postMediaPaths)

      if (storageError) {
        console.error('post-media cleanup failed during client deletion:', storageError)
      }
    }

    // 7. Delete document files
    if (documentPaths.length > 0) {
      const { error: docStorageError } = await supabase.storage
        .from('client-documents')
        .remove(documentPaths)

      if (docStorageError) {
        console.error('client-documents cleanup failed during client deletion:', docStorageError)
      }
    }

    // 7b. Delete proposal files (proposal-files bucket) for this client's proposals
    const { data: proposals } = await supabase
      .from('proposals')
      .select('file_url')
      .eq('client_id', clientId)
      .not('file_url', 'is', null)

    const proposalPaths = [
      ...new Set(
        (proposals || [])
          .map((p) => {
            const seg = '/public/proposal-files/'
            return p.file_url?.includes(seg) ? p.file_url.split(seg)[1] : null
          })
          .filter(Boolean),
      ),
    ]

    if (proposalPaths.length > 0) {
      const { error: propStorageError } = await supabase.storage
        .from('proposal-files')
        .remove(proposalPaths)

      if (propStorageError) {
        console.error('proposal-files cleanup failed during client deletion:', propStorageError)
      }
    }

    // 8. Delete the client row — DB cascade handles all child records
    const { error: dbError } = await supabase
      .from('clients')
      .delete()
      .eq('id', clientId)

    if (dbError) throw dbError
  } catch (error) {
    console.error('Full Client Delete Error:', error)
    throw error
  }
}

/**
 * Fetch single client by ID, including computed financial metrics
 */
export async function fetchClientById(id) {
  const [
    { data, error },
    { data: txData, error: txError },
    { count: totalDeliverables, error: postsError },
    { count: totalCampaigns, error: campaignsError },
    { count: totalTasks, error: tasksError },
  ] = await Promise.all([
    supabase.from('clients').select('*').eq('id', id).single(),
    supabase
      .from('transactions')
      .select('type, status, category, amount')
      .eq('client_id', id)
      .eq('status', 'PAID'),
    supabase.from('posts').select('id', { count: 'exact', head: true }).eq('client_id', id),
    supabase.from('campaigns').select('id', { count: 'exact', head: true }).eq('client_id', id),
    supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('client_id', id),
  ])

  if (error) throw error
  if (txError) throw txError
  if (postsError) throw postsError
  if (campaignsError) throw campaignsError
  if (tasksError) throw tasksError

  const paidIncome = (txData || [])
    .filter((t) => t.type === 'INCOME')
    .reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)

  const paidExpenses = (txData || [])
    .filter((t) => t.type === 'EXPENSE')
    .reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)

  const retainerIncome = (txData || [])
    .filter((t) => t.type === 'INCOME' && t.category?.toLowerCase().includes('retainer'))
    .reduce((sum, t) => sum + (parseFloat(t.amount) || 0), 0)

  const monthsActive = Math.max(
    (Date.now() - new Date(data.created_at).getTime()) / (30.44 * 24 * 60 * 60 * 1000),
    1,
  )

  const avg_monthly_retainer = Math.round((retainerIncome / monthsActive) * 100) / 100
  const profit_margin =
    paidIncome > 0
      ? Math.round(((paidIncome - paidExpenses) / paidIncome) * 1000) / 10
      : null

  return {
    ...data,
    avg_monthly_retainer,
    profit_margin,
    total_deliverables: totalDeliverables ?? 0,
    total_campaigns: totalCampaigns ?? 0,
    total_tasks: totalTasks ?? 0,
  }
}

export async function fetchInternalClient() {
  const { workspaceUserId } = await resolveWorkspace()

  const { data, error } = await supabase
    .from('clients')
    .select('*')
    .eq('user_id', workspaceUserId)
    .eq('is_internal', true)
    .maybeSingle()

  if (error) throw error
  return data
}

// ─── Read hooks ───────────────────────────────────────────────────────────────

/** The Clients page: clients with pipeline analytics, filtered server-side. */
export function useClientsWithPipeline(filters = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: clientKeys.list(workspaceUserId, filters),
    queryFn: () => fetchClients(filters),
    enabled: !!workspaceUserId,
  })
}

/** The dashboard's unfiltered (active) pipeline. */
export function useClientPipeline() {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: clientKeys.pipeline(workspaceUserId),
    queryFn: () => fetchClients(),
    enabled: !!workspaceUserId,
    staleTime: 30000,
  })
}

/** One client with its computed financial metrics and totals. */
export function useClientById(clientId, { enabled = true } = {}) {
  return useQuery({
    queryKey: clientKeys.detail(clientId),
    queryFn: () => fetchClientById(clientId),
    enabled: !!clientId && enabled,
  })
}

/** The workspace's internal (agency) account, or null. */
export function useInternalClient({ enabled = true } = {}) {
  const { workspaceUserId } = useAuth()
  return useQuery({
    queryKey: clientKeys.internal(workspaceUserId),
    queryFn: fetchInternalClient,
    enabled: !!workspaceUserId && enabled,
  })
}

// ─── Mutations ────────────────────────────────────────────────────────────────

/**
 * Keep the agency's own branding (sidebar name and logo, settings page) in
 * step with its internal account. Best effort: logged, never thrown, since the
 * client save itself has already succeeded.
 */
async function syncAgencyBranding(internalClient) {
  const { workspaceUserId } = await resolveWorkspace()
  const { error } = await supabase
    .from('agency_profile')
    .update({
      agency_name: internalClient.name,
      logo_url: internalClient.logo_url ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', workspaceUserId)
  if (error) console.error('Failed to sync agency branding:', error)
}

/**
 * Create a client, or update one when `clientId` is given. `submit`, when
 * passed, replaces the default create/update (CreateClientPage's customSubmit
 * prop). Saving the internal account also syncs the agency branding.
 */
export async function saveClient({ clientId, values, submit }) {
  let saved
  if (submit) saved = await submit(values)
  else if (clientId) saved = await updateClient(clientId, values)
  else saved = await createClient(values)

  if (saved?.is_internal) await syncAgencyBranding(saved)
  return saved
}

// A client change shows in every client view, the plan's client count, and
// the agency branding when it is the internal account.
const invalidateClients = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: clientKeys.all })
  queryClient.invalidateQueries({ queryKey: subscriptionKeys.all })
}

export function useSaveClient(options) {
  return useApiMutation(saveClient, invalidateClients, options)
}

export function useUpdateClientStatus(options) {
  return useApiMutation(
    ({ clientId, status }) => updateClientStatus(clientId, status),
    invalidateClients,
    options,
  )
}

// Deleting a client cascades to its deliverables and campaigns.
export function useDeleteClient(options) {
  return useApiMutation(
    deleteClient,
    (queryClient) => {
      invalidateClients(queryClient)
      queryClient.invalidateQueries({ queryKey: postKeys.all })
      queryClient.invalidateQueries({ queryKey: campaignKeys.all })
    },
    options,
  )
}

// ─── Logo storage ─────────────────────────────────────────────────────────────

/** Upload a client logo to post-media/branding; returns its public URL. */
export async function uploadClientLogo(file) {
  const fileExt = file.name.split('.').pop()
  const filePath = `branding/${Date.now()}.${fileExt}`
  const { error } = await supabase.storage.from('post-media').upload(filePath, file)
  if (error) throw asReadableError(error)
  return supabase.storage.from('post-media').getPublicUrl(filePath).data.publicUrl
}

/** Remove a logo by its public URL. Best effort: a missing file is fine. */
export async function removeClientLogo(publicUrl) {
  const marker = '/post-media/'
  const idx = publicUrl?.indexOf(marker) ?? -1
  if (idx === -1) return
  const { error } = await supabase.storage
    .from('post-media')
    .remove([publicUrl.slice(idx + marker.length)])
  if (error) console.error('Logo cleanup failed:', error)
}
