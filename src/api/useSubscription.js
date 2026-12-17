import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { subscriptionKeys } from '@/api/queryKeys'
import { fetchAgencyRow } from '@/api/agency'

export { subscriptionKeys }

// ── TESTING ONLY: set to a number (1–16+) to simulate a trial day.
// Day 1 = first day of trial, Day 15 = grace period. It moves the banners
// only: whether the Workspace is Locked comes from the database (#260), so to
// see the lock screens, change the dates on the local agency_plan row.
// Set to null for production.
const TRIAL_DAY_OVERRIDE = null // e.g. TRIAL_DAY_OVERRIDE = 8

// ── TESTING ONLY: set to a number to simulate days until subscription expiry.
// Positive = days remaining, 0 = expires today, negative = days past expiry.
// Set to null for production.
const SUB_DAY_OVERRIDE = null // e.g. SUB_DAY_OVERRIDE = 2

export function useSubscription() {
  const { workspaceUserId } = useAuth()

  return useQuery({
    queryKey: subscriptionKeys.detail(workspaceUserId),
    enabled: !!workspaceUserId,
    queryFn: async () => {
      if (!workspaceUserId) return null

      // The Workspace's profile, plan and usage, merged into the old row
      // shape (spec #232). A missing plan row reads as PGRST116, the code
      // .single() gave when the old combined row was missing.
      let sub = null
      let subError = null
      try {
        sub = await fetchAgencyRow(workspaceUserId)
        if (!sub) subError = Object.assign(new Error('Workspace not found'), { code: 'PGRST116' })
      } catch (err) {
        subError = err
      }

      if (subError) {
        // PGRST116 = no rows returned by .single() — subscription record missing.
        // This means the account was deleted while the user was logged in.
        if (subError.code === 'PGRST116' || subError.status === 406) {
          await supabase.auth.signOut()
        }
        throw subError
      }

      const { count } = await supabase
        .from('clients')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', workspaceUserId)
        .eq('is_internal', false)

      // Whether the Workspace is Locked is the database's call (ADR 0009, #260):
      // null, 'trial_ended', 'subscription_ended' or 'inactive'.
      const { data: lockReason, error: lockError } = await supabase.rpc('my_workspace_lock_reason')
      if (lockError) throw lockError

      // Internal (agency) client — single source for agency contact details on invoices
      const { data: internalClient } = await supabase
        .from('clients')
        .select('email, website, address')
        .eq('user_id', workspaceUserId)
        .eq('is_internal', true)
        .maybeSingle()

      // Storage Calculation Logic
      const bytesUsed = sub.current_storage_used || 0
      const bytesMax = sub.max_storage_bytes || 0
      const gbThreshold = 1024 * 1024 * 1024 // 1 GB in bytes

      // 1. Calculate Usage Display (MB vs GB)
      let usageVal, usageUnit
      if (bytesUsed < gbThreshold) {
        // If < 1GB, show as MB (e.g. 500.5)
        usageVal = (bytesUsed / (1024 * 1024)).toFixed(1)
        usageUnit = 'MB'
      } else {
        // If >= 1GB, show as GB (e.g. 1.2)
        usageVal = (bytesUsed / gbThreshold).toFixed(1)
        usageUnit = 'GB'
      }

      // 2. Calculate Max Display (Usually GB)
      const maxVal = (bytesMax / gbThreshold).toFixed(0)
      const maxUnit = 'GB'

      // 3. Calculate Remaining (Handle mixed units)
      const bytesRemaining = Math.max(0, bytesMax - bytesUsed)
      let remainingLabel
      if (bytesRemaining < gbThreshold) {
        remainingLabel = `${(bytesRemaining / (1024 * 1024)).toFixed(0)} MB remaining`
      } else {
        remainingLabel = `${(bytesRemaining / gbThreshold).toFixed(1)} GB remaining`
      }

      const brandingAgencySidebar = sub.branding_agency_sidebar ?? false
      const brandingPoweredBy = sub.branding_powered_by ?? true

      // ── Trial state ────────────────────────────────────────────────────────
      const isTrial = sub.plan_name === 'trial'
      let trialPhase = null
      let trialDaysRemaining = null

      if (isTrial && sub.trial_ends_at) {
        let daysUntilExpiry

        if (TRIAL_DAY_OVERRIDE !== null) {
          // Testing: Day 1 = 13 days remaining, Day 14 = 0, Day 15 = -1, Day 16 = -2
          daysUntilExpiry = 14 - TRIAL_DAY_OVERRIDE
        } else {
          const msUntilExpiry = new Date(sub.trial_ends_at) - new Date()
          daysUntilExpiry = Math.floor(msUntilExpiry / (1000 * 60 * 60 * 24))
        }

        trialDaysRemaining = Math.max(daysUntilExpiry, 0)

        if (daysUntilExpiry >= 6)          trialPhase = 'active'
        else if (daysUntilExpiry >= 2)     trialPhase = 'warning'
        else if (daysUntilExpiry >= 0)     trialPhase = 'critical'
        else if (daysUntilExpiry === -1)   trialPhase = 'grace'
        else                               trialPhase = 'expired'
      }

      // ── Subscription expiry state (paid plans only) ───────────────────────
      const isPaidPlan = !isTrial
      let subPhase = null
      let subDaysRemaining = null

      if (isPaidPlan && sub.subscription_ends_at) {
        let daysUntilSubExpiry

        if (SUB_DAY_OVERRIDE !== null) {
          daysUntilSubExpiry = SUB_DAY_OVERRIDE
        } else {
          const msUntil = new Date(sub.subscription_ends_at) - new Date()
          daysUntilSubExpiry = Math.floor(msUntil / (1000 * 60 * 60 * 24))
        }

        subDaysRemaining = Math.max(daysUntilSubExpiry, 0)

        if (daysUntilSubExpiry > 7)          subPhase = 'active'
        else if (daysUntilSubExpiry >= 3)    subPhase = 'warning'
        else if (daysUntilSubExpiry >= 0)    subPhase = 'critical'
        else if (daysUntilSubExpiry >= -3)   subPhase = 'grace'
        else                                 subPhase = 'expired'
      }

      return {
        agency_name: sub.agency_name || 'Tercero',
        logo_url: sub.logo_url,
        logo_horizontal_url: sub.logo_horizontal_url ?? null,
        plan_name: sub.plan_name,
        // Branding flags (new column names)
        branding_agency_sidebar: brandingAgencySidebar,
        branding_powered_by: brandingPoweredBy,
        // Derived whitelabel flags for invoice/document components
        basic_whitelabel_enabled: brandingAgencySidebar && brandingPoweredBy,
        full_whitelabel_enabled: brandingAgencySidebar && !brandingPoweredBy,
        // Feature flags
        finance_recurring_invoices: sub.finance_recurring_invoices ?? false,
        finance_subscriptions: sub.finance_subscriptions ?? false,
        finance_accrual: sub.finance_accrual ?? false,
        calendar_export: sub.calendar_export ?? false,
        documents_collections: sub.documents_collections ?? false,
        reports: sub.reports ?? false,
        campaigns: true,
        chat: sub.chat ?? false,
        custom_fields: sub.custom_fields ?? false,
        // Stored per Workspace and enforced by the database (#254); null = unlimited.
        campaigns_limit: sub.campaigns_limit ?? null,
        proposals_limit: sub.proposals_limit ?? null,
        client_count: count || 0,
        max_clients: sub.max_clients,
        // sub.max_clients is null for unlimited plans (Quantum/Trial) — must
        // short-circuit before the comparison, since `count >= null` coerces
        // null to 0 in JS and would incorrectly evaluate true for any count.
        is_client_limit_reached: sub.max_clients != null && (count || 0) >= sub.max_clients,
        max_team_members: sub.max_team_members ?? null,
        is_trial: isTrial,
        trial_phase: trialPhase,
        trial_days_remaining: trialDaysRemaining,
        trial_ends_at: sub.trial_ends_at ?? null,
        // The lock comes from the database; the phases above only drive banners.
        // A deactivated Workspace goes to its own Plan's expired screen.
        is_locked: !!lockReason,
        lock_reason: lockReason ?? null,
        is_trial_locked: lockReason === 'trial_ended' || (lockReason === 'inactive' && isTrial),
        sub_phase: subPhase,
        sub_days_remaining: subDaysRemaining,
        subscription_ends_at: sub.subscription_ends_at ?? null,
        is_sub_locked: lockReason === 'subscription_ended' || (lockReason === 'inactive' && !isTrial),

        // Workspace deletion grace period
        deletion_scheduled_at: sub.scheduled_for_deletion_at ?? null,
        is_pending_deletion: !!sub.scheduled_for_deletion_at,

        // Onboarding progress — workspace-level, replaces the old per-device
        // localStorage flag.
        onboarding_completed_at: sub.onboarding_completed_at ?? null,
        onboarding_skipped_steps: sub.onboarding_skipped_steps ?? [],

        // Agency contact for invoices — sourced from the agency (internal client) record
        email: internalClient?.email ?? sub.email ?? null,
        mobile_number: sub.mobile_number ?? null,
        // Internal client wins so existing workspaces keep today's values; the
        // agency_profile columns cover workspaces without an internal row.
        agency_address: internalClient?.address ?? sub.address ?? null,
        agency_website: internalClient?.website ?? sub.website ?? null,
        // Invoice settings — signatory only (genuinely invoice-specific)
        signatory_name: sub.signatory_name ?? null,
        signatory_designation: sub.signatory_designation ?? null,
        signature_url: sub.signature_url ?? null,
        // Workspace currency and locale (ADR 0013): NOT NULL columns of
        // agency_profile, so always set here. useWorkspaceMoney() shows
        // INR / en-IN only while this query loads.
        currency: sub.currency ?? null,
        locale: sub.locale ?? null,

        storage_display: {
          usage_value: usageVal,
          usage_unit: usageUnit,
          max_value: maxVal,
          max_unit: maxUnit,
          percent: Math.min(100, (bytesUsed / bytesMax) * 100),
          remaining_label: remainingLabel,
        },
      }
    },
    staleTime: 1000 * 60 * 5,
    retry: (failureCount, error) => {
      // Don't retry if the subscription record doesn't exist or auth is invalid
      if (error?.code === 'PGRST116' || error?.status === 406 || error?.status === 401) return false
      return failureCount < 1
    },
  })
}

/** Refetch the subscription row (the shell re-checks agency setup with it). */
export function useRefreshSubscription() {
  const queryClient = useQueryClient()
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: subscriptionKeys.all }),
    [queryClient],
  )
}
