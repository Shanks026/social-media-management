-- #237 (spec #232, E6): the Superadmin's tools read and write the three agency
-- tables instead of the agency_subscriptions compatibility view, so #238 can
-- drop the view.
--
-- Arguments, SECURITY DEFINER, the pinned search_path, each function's
-- superadmin check and the grants stay as they were. Two behaviours change:
--   * admin_update_subscription writes the Agency plan only. A patch naming a
--     profile or usage field (or an unknown one) is refused with
--     invalid_parameter_value, so a Superadmin edit can't overwrite what the
--     agency owns. The protected plan fields (user_id, created_at, updated_at,
--     scheduled_for_deletion_at) are still dropped from the patch silently.
--     It returns the agency_plan row (the portal reads only the error), and
--     now also applies extra_seat_price_inr, which the old column list missed.
--   * admin_get_client_detail returns the same 44 keys the view had, built
--     from profile, plan and usage.

-- ── Client list ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin.admin_get_clients()
 RETURNS TABLE(user_id uuid, agency_name text, email text, auth_email text, auth_full_name text, plan_name text, is_active boolean, trial_ends_at timestamp with time zone, subscription_ends_at timestamp with time zone, current_storage_used bigint, max_storage_bytes bigint, created_at timestamp with time zone, logo_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    pl.user_id,
    pr.agency_name,
    pr.email,
    au.email::text                        AS auth_email,
    au.raw_user_meta_data->>'full_name'   AS auth_full_name,
    pl.plan_name,
    pl.is_active,
    pl.trial_ends_at,
    pl.subscription_ends_at,
    us.current_storage_used,
    pl.max_storage_bytes,
    pl.created_at,
    pr.logo_url
  FROM agency_plan pl
  JOIN agency_profile pr ON pr.user_id = pl.user_id
  JOIN agency_usage us   ON us.user_id = pl.user_id
  JOIN auth.users au     ON au.id = pl.user_id;
END;
$function$;

-- ── Client detail: the old 44-key row ───────────────────────────────────────
CREATE OR REPLACE FUNCTION admin.admin_get_client_detail(target_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not is_superadmin() then
    raise exception 'Access denied';
  end if;

  return (
    select to_jsonb(pr) || to_jsonb(us) || to_jsonb(pl)
           || jsonb_build_object('updated_at', greatest(pr.updated_at, pl.updated_at, us.updated_at))
      from agency_plan pl
      join agency_profile pr on pr.user_id = pl.user_id
      join agency_usage us   on us.user_id = pl.user_id
     where pl.user_id = target_user_id
  );
end;
$function$;

-- ── Onboarding: profile completeness from the profile ───────────────────────
CREATE OR REPLACE FUNCTION admin.admin_get_client_onboarding(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not exists (
    select 1 from agency_members
    where member_user_id = auth.uid()
      and system_role = 'superadmin'
  ) then
    raise exception 'Access denied';
  end if;

  return (
    select jsonb_build_object(
      'profile_complete',
        coalesce(
          (select agency_name is not null and logo_url is not null
           from agency_profile where user_id = p_user_id),
          false
        ),
      'first_client_added',
        exists (select 1 from clients where user_id = p_user_id),
      'first_prospect_added',
        exists (select 1 from prospects where user_id = p_user_id),
      'first_team_member_added',
        exists (
          select 1 from agency_members
          where agency_user_id = p_user_id
            and member_user_id != p_user_id
        ),
      'first_proposal_created',
        exists (select 1 from proposals where agency_user_id = p_user_id),
      'first_post_created',
        exists (
          select 1 from posts p
          join clients c on c.id = p.client_id
          where c.user_id = p_user_id
        )
    )
  );
end;
$function$;

-- ── Plan edits: the Agency plan only ────────────────────────────────────────
-- The return type changes (the view's row → agency_plan), which needs a drop.
DROP FUNCTION admin.admin_update_subscription(uuid, jsonb);

CREATE FUNCTION admin.admin_update_subscription(target_user_id uuid, patch jsonb)
 RETURNS public.agency_plan
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_writable constant text[] := array[
    'plan_name', 'is_active', 'billing_cycle', 'trial_ends_at', 'subscription_ends_at',
    'max_clients', 'max_storage_bytes', 'max_team_members', 'proposals_limit',
    'extra_client_price_inr', 'extra_seat_price_inr',
    'branding_agency_sidebar', 'branding_powered_by', 'finance_subscriptions',
    'finance_recurring_invoices', 'finance_accrual', 'calendar_export',
    'documents_collections', 'campaigns', 'reports', 'chat'];
  v_patch jsonb;
  v_bad text;
  v_existing public.agency_plan;
  r public.agency_plan;
begin
  if not public.is_superadmin() then
    raise exception 'Only a superadmin can update subscriptions';
  end if;

  v_patch := coalesce(patch, '{}'::jsonb)
             - 'user_id' - 'created_at' - 'updated_at' - 'scheduled_for_deletion_at';

  select string_agg(k, ', ') into v_bad
    from jsonb_object_keys(v_patch) k
   where k <> all (v_writable);
  if v_bad is not null then
    raise exception 'Not an Agency plan field: %', v_bad
      using errcode = 'invalid_parameter_value',
            hint = 'admin_update_subscription changes the plan only; the agency edits its own profile.';
  end if;

  select * into v_existing from public.agency_plan where user_id = target_user_id;
  if not found then
    raise exception 'Workspace not found';
  end if;

  r := jsonb_populate_record(v_existing, v_patch);

  update public.agency_plan set
    plan_name                  = r.plan_name,
    is_active                  = r.is_active,
    billing_cycle              = r.billing_cycle,
    trial_ends_at              = r.trial_ends_at,
    subscription_ends_at       = r.subscription_ends_at,
    max_clients                = r.max_clients,
    max_storage_bytes          = r.max_storage_bytes,
    max_team_members           = r.max_team_members,
    proposals_limit            = r.proposals_limit,
    extra_client_price_inr     = r.extra_client_price_inr,
    extra_seat_price_inr       = r.extra_seat_price_inr,
    branding_agency_sidebar    = r.branding_agency_sidebar,
    branding_powered_by        = r.branding_powered_by,
    finance_subscriptions      = r.finance_subscriptions,
    finance_recurring_invoices = r.finance_recurring_invoices,
    finance_accrual            = r.finance_accrual,
    calendar_export            = r.calendar_export,
    documents_collections      = r.documents_collections,
    campaigns                  = r.campaigns,
    reports                    = r.reports,
    chat                       = r.chat,
    updated_at                 = now()
  where user_id = target_user_id
  returning * into r;

  return r;
end;
$function$;

REVOKE ALL ON FUNCTION admin.admin_update_subscription(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin.admin_update_subscription(uuid, jsonb) TO authenticated, service_role;

-- ── Deletion schedule: on the plan ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin.admin_schedule_workspace_deletion(target_user_id uuid, days integer DEFAULT 14)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_when timestamptz;
begin
  if not public.is_superadmin() then
    raise exception 'Only a superadmin can schedule workspace deletion';
  end if;
  if days is null or days < 1 then
    raise exception 'days must be a positive integer';
  end if;
  if not exists (select 1 from agency_plan where user_id = target_user_id) then
    raise exception 'Workspace not found';
  end if;
  v_when := now() + make_interval(days => days);
  update agency_plan
     set scheduled_for_deletion_at = v_when, updated_at = now()
   where user_id = target_user_id;
  return v_when;
end;
$function$;

CREATE OR REPLACE FUNCTION admin.admin_cancel_workspace_deletion(target_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not public.is_superadmin() then
    raise exception 'Only a superadmin can cancel workspace deletion';
  end if;
  update agency_plan
     set scheduled_for_deletion_at = null, updated_at = now()
   where user_id = target_user_id;
end;
$function$;
