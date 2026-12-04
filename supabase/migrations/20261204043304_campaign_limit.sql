-- #254 (ADR 0009): the Campaign limit is a Plan limit like the others.
-- agency_plan.campaigns_limit (NULL = unlimited) replaces the limit the app
-- hardcoded (8 on Ignite) and the unused campaigns flag. A BEFORE trigger on
-- campaigns refuses a new Campaign, or one restored from ARCHIVED, with
-- plan_limit:campaigns when the Campaigns that aren't ARCHIVED have reached it.
-- A Workspace over its limit keeps everything it has.

ALTER TABLE public.agency_plan ADD COLUMN campaigns_limit integer;
UPDATE public.agency_plan SET campaigns_limit = 8 WHERE plan_name = 'ignite';
ALTER TABLE public.agency_plan DROP COLUMN campaigns;

CREATE OR REPLACE FUNCTION public.check_campaign_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
  v_in_use integer;
BEGIN
  -- Only a Campaign coming into use is counted: a new one that isn't
  -- ARCHIVED, or one leaving ARCHIVED.
  IF NEW.status = 'ARCHIVED'
     OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'ARCHIVED') THEN
    RETURN NEW;
  END IF;

  SELECT campaigns_limit INTO v_limit FROM public.agency_plan WHERE user_id = NEW.user_id;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO v_in_use
  FROM public.campaigns
  WHERE user_id = NEW.user_id AND status IS DISTINCT FROM 'ARCHIVED' AND id <> NEW.id;

  IF v_in_use >= v_limit THEN
    PERFORM public.refuse('plan_limit:campaigns',
      format('This Plan''s limit is %s Campaigns in use.', v_limit));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER enforce_campaign_limit
  BEFORE INSERT OR UPDATE OF status ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.check_campaign_limit();

CREATE OR REPLACE FUNCTION public.handle_new_user_subscription()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF (NEW.raw_user_meta_data->>'invite_token') IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- One row per table for the new Workspace (spec #232); the profile and
  -- usage start from their defaults.
  INSERT INTO public.agency_plan (
    user_id, plan_name, trial_ends_at, max_clients, max_storage_bytes,
    max_team_members, branding_agency_sidebar, branding_powered_by,
    finance_recurring_invoices, finance_subscriptions, finance_accrual,
    calendar_export, documents_collections, reports, chat,
    proposals_limit, extra_client_price_inr, extra_seat_price_inr, billing_cycle
  )
  VALUES (
    NEW.id, 'trial', NOW() + INTERVAL '14 days', NULL, 214748364800,
    NULL, TRUE, FALSE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE,
    NULL, NULL, NULL, 'monthly'
  );
  INSERT INTO public.agency_profile (user_id) VALUES (NEW.id);
  INSERT INTO public.agency_usage (user_id) VALUES (NEW.id);

  INSERT INTO public.agency_members (agency_user_id, member_user_id, system_role, permissions)
  VALUES (NEW.id, NEW.id, 'owner', '{"documents":"manage"}'::jsonb)
  ON CONFLICT (agency_user_id, member_user_id) DO NOTHING;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION admin.admin_update_subscription(target_user_id uuid, patch jsonb)
 RETURNS agency_plan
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
    'documents_collections', 'campaigns_limit', 'reports', 'chat'];
  v_patch jsonb;
  v_bad text;
  v_existing public.agency_plan;
  r public.agency_plan;
begin
  if not public.is_superadmin() then
    raise exception 'Only a superadmin can update subscriptions';
  end if;

  v_patch := coalesce(patch, '{}'::jsonb)
             - 'user_id' - 'created_at' - 'updated_at' - 'scheduled_for_deletion_at'
             - 'campaigns';  -- #254: the old flag; the portal may still send it

  -- #254: a new tier brings its Campaign limit unless the patch sets one.
  IF v_patch ? 'plan_name' AND NOT v_patch ? 'campaigns_limit' THEN
    v_patch := v_patch || jsonb_build_object('campaigns_limit',
      CASE v_patch->>'plan_name' WHEN 'ignite' THEN to_jsonb(8) ELSE 'null'::jsonb END);
  END IF;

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
    campaigns_limit            = r.campaigns_limit,
    reports                    = r.reports,
    chat                       = r.chat,
    updated_at                 = now()
  where user_id = target_user_id
  returning * into r;

  return r;
end;
$function$
;

