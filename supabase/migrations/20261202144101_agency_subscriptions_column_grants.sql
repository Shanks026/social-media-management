-- Billing hotfix (E6, decided with Chris 2026-12-02).
--
-- agency_subscriptions had one policy for ALL commands (user_id =
-- get_my_agency_user_id()) and full table grants, so any signed-in Member of a
-- workspace, even view-only, could set its Plan to Quantum, raise its limits,
-- flip feature flags, push its trial or subscription end years out, zero its
-- storage counter, or delete the row.
--
-- Signed-in users now write only the agency's own profile: the columns the app
-- edits from the browser (onboarding, settings logo, signatory, the branding sync
-- from the internal client, and the next invoice number). Everything Tercero
-- controls (plan, limits, flags, prices, dates, usage, is_active) changes only
-- through SECURITY DEFINER functions, edge functions (service role) or the
-- Admin portal's admin.* functions. The E6 split into agency_profile /
-- agency_plan / agency_usage will carry the same rule into separate tables.
--
-- Row-level security is unchanged: the policy still scopes every row to the
-- caller's workspace, and the signatory trigger still limits those columns to
-- the Owner.

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.agency_subscriptions FROM anon, authenticated;

-- No INSERT: every workspace's row is created at signup by
-- handle_new_user_subscription() (SECURITY DEFINER), and onboarding saves with
-- a plain update.
GRANT UPDATE (
  agency_name, logo_url, logo_horizontal_url, industry, email, mobile_number,
  description, address, website, platforms, social_links,
  signatory_name, signatory_designation, signature_url,
  onboarding_completed_at, onboarding_skipped_steps,
  next_invoice_number,
  updated_at
) ON public.agency_subscriptions TO authenticated;
