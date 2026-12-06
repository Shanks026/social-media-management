-- #319 (spec #317, ADR 0014): Custom field definitions and the custom_fields
-- Plan flag.
--
-- Each workspace defines its own fields per record type (client, prospect,
-- deliverable): a Key that never changes, a Label, one of nine types, an
-- optional description, a position and an archived flag. Values arrive with
-- #320 (a custom_fields jsonb on each record); select options with #321.
--
-- Rules, all in the database (ADR 0009):
--   * every workspace user reads its workspace's fields; only an Owner or
--     Admin writes them (refuse_writes_unless_admin: not_allowed), never while
--     Locked (refuse_when_locked: plan_locked), and only on a Plan with the
--     custom_fields flag (refuse_without_plan_feature: plan_feature:custom_fields);
--   * Key, record type, type and workspace never change (not_allowed);
--   * a field inserted without a Key gets one from its Label, de-duplicated
--     per workspace and record type, and goes to the end of its record type;
--   * reorder_custom_fields(ids) reorders one record type's fields in one
--     statement, within the positions they hold.
--
-- The flag is on for Velocity, Quantum and Trial: signup sets it, existing
-- workspaces are backfilled from their Plan, and the Superadmin's plan change
-- (admin.admin_update_subscription) brings the new Plan's value unless the
-- patch sets one, as it does for the Campaign limit (#254).

-- ── The Plan flag ─────────────────────────────────────────────────────────

ALTER TABLE public.agency_plan ADD COLUMN custom_fields boolean NOT NULL DEFAULT false;

UPDATE public.agency_plan SET custom_fields = (plan_name IN ('velocity', 'quantum', 'trial'));

-- ── The table ─────────────────────────────────────────────────────────────

CREATE TABLE public.custom_field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  record_type text NOT NULL
    CONSTRAINT custom_field_definitions_record_type_check CHECK (record_type = ANY (ARRAY['client', 'prospect', 'deliverable'])),
  key text NOT NULL
    CONSTRAINT custom_field_definitions_key_check CHECK (key ~ '^[a-z0-9]+(_[a-z0-9]+)*$' AND length(key) <= 64),
  label text NOT NULL
    CONSTRAINT custom_field_definitions_label_check CHECK (btrim(label) <> '' AND length(label) <= 80),
  type text NOT NULL
    CONSTRAINT custom_field_definitions_type_check CHECK (type = ANY (ARRAY[
      'text', 'long_text', 'number', 'money', 'date', 'checkbox', 'url', 'single_select', 'multi_select'])),
  description text
    CONSTRAINT custom_field_definitions_description_check CHECK (length(description) <= 500),
  position integer NOT NULL,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_field_definitions_workspace_key UNIQUE (user_id, record_type, key)
);

COMMENT ON TABLE public.custom_field_definitions IS
  'Each workspace''s Custom fields per record type (ADR 0014, spec #317). Records store values by Key; Owner/Admin define.';

ALTER TABLE public.custom_field_definitions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.custom_field_definitions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_field_definitions TO authenticated;

CREATE POLICY "Workspace reads its custom fields" ON public.custom_field_definitions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.get_my_agency_user_id()));

CREATE POLICY "Owner and Admin add custom fields" ON public.custom_field_definitions
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()));

CREATE POLICY "Owner and Admin edit custom fields" ON public.custom_field_definitions
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()))
  WITH CHECK (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()));

CREATE POLICY "Owner and Admin delete custom fields" ON public.custom_field_definitions
  FOR DELETE TO authenticated
  USING (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()));

-- Statement triggers fire before row triggers, and same-timing triggers in
-- name order: the lock, then the Role check, then the row rules, then the Plan.
CREATE TRIGGER refuse_when_locked
  BEFORE INSERT OR UPDATE OR DELETE ON public.custom_field_definitions
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_when_locked();

CREATE TRIGGER refuse_writes_unless_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.custom_field_definitions
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('admin');

-- ── Defaults on insert; what never changes on update ──────────────────────

CREATE FUNCTION public.custom_field_defaults()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_base text;
  v_key text;
  v_n int := 1;
BEGIN
  IF NEW.record_type IS NULL OR NEW.record_type <> ALL (ARRAY['client', 'prospect', 'deliverable']) THEN
    PERFORM public.refuse('not_allowed', 'Custom fields are for Clients, Prospects and Deliverables.');
  END IF;

  IF NEW.key IS NULL THEN
    v_base := left(public.vocabulary_key_from_label(NEW.label), 60);
    v_key := v_base;
    WHILE EXISTS (SELECT 1 FROM public.custom_field_definitions f
                  WHERE f.user_id = NEW.user_id AND f.record_type = NEW.record_type AND f.key = v_key) LOOP
      v_n := v_n + 1;
      v_key := v_base || '_' || v_n;
    END LOOP;
    NEW.key := v_key;
  END IF;

  IF NEW.position IS NULL THEN
    SELECT coalesce(max(f.position) + 1, 0) INTO NEW.position
    FROM public.custom_field_definitions f
    WHERE f.user_id = NEW.user_id AND f.record_type = NEW.record_type;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER custom_field_defaults
  BEFORE INSERT ON public.custom_field_definitions
  FOR EACH ROW EXECUTE FUNCTION public.custom_field_defaults();

CREATE FUNCTION public.custom_field_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.record_type IS DISTINCT FROM OLD.record_type
     OR NEW.key IS DISTINCT FROM OLD.key
     OR NEW.type IS DISTINCT FROM OLD.type THEN
    PERFORM public.refuse('not_allowed', 'A field''s Key, record type and type never change. Add a new field instead.');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

CREATE TRIGGER custom_field_rules
  BEFORE UPDATE ON public.custom_field_definitions
  FOR EACH ROW EXECUTE FUNCTION public.custom_field_rules();

CREATE TRIGGER require_custom_fields
  BEFORE INSERT OR UPDATE ON public.custom_field_definitions
  FOR EACH ROW EXECUTE FUNCTION public.refuse_without_plan_feature('custom_fields');

-- ── Reorder in one statement ──────────────────────────────────────────────
-- INVOKER: RLS, the Role check, the lock and the Plan flag apply.
CREATE FUNCTION public.reorder_custom_fields(p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF coalesce(cardinality(p_ids), 0) = 0 THEN
    RETURN;
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_ids) x) <> cardinality(p_ids)
     OR (SELECT count(*) FROM public.custom_field_definitions f WHERE f.id = ANY (p_ids)) <> cardinality(p_ids)
     OR (SELECT count(DISTINCT (f.user_id, f.record_type)) FROM public.custom_field_definitions f WHERE f.id = ANY (p_ids)) <> 1 THEN
    PERFORM public.refuse('not_allowed', 'Reorder fields of one record type of your workspace.');
  END IF;

  WITH slots AS (
    SELECT f.position, row_number() OVER (ORDER BY f.position, f.id) AS n
    FROM public.custom_field_definitions f WHERE f.id = ANY (p_ids)
  ), wanted AS (
    SELECT t.id, t.n FROM unnest(p_ids) WITH ORDINALITY AS t(id, n)
  )
  UPDATE public.custom_field_definitions f
  SET position = slots.position
  FROM wanted JOIN slots ON slots.n = wanted.n
  WHERE f.id = wanted.id AND f.position IS DISTINCT FROM slots.position;
END;
$function$;

REVOKE ALL ON FUNCTION public.reorder_custom_fields(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_custom_fields(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.reorder_custom_fields(uuid[]) IS
  'Puts one record type''s Custom fields in the given order within the positions they hold, in one statement. #319.';

-- ── Signup: a Trial has the flag ──────────────────────────────────────────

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
    calendar_export, documents_collections, reports, chat, custom_fields,
    proposals_limit, extra_client_price_inr, extra_seat_price_inr, billing_cycle
  )
  VALUES (
    NEW.id, 'trial', NOW() + INTERVAL '14 days', NULL, 214748364800,
    NULL, TRUE, FALSE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE,
    NULL, NULL, NULL, 'monthly'
  );
  INSERT INTO public.agency_profile (user_id) VALUES (NEW.id);
  INSERT INTO public.agency_usage (user_id) VALUES (NEW.id);

  INSERT INTO public.agency_members (agency_user_id, member_user_id, system_role, permissions)
  VALUES (NEW.id, NEW.id, 'owner', '{"documents":"manage"}'::jsonb)
  ON CONFLICT (agency_user_id, member_user_id) DO NOTHING;

  -- The default Vocabularies (#303, ADR 0014).
  PERFORM public.seed_default_vocabularies(NEW.id);

  RETURN NEW;
END;
$function$;

-- ── The Superadmin's plan change learns the flag ──────────────────────────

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
    'documents_collections', 'campaigns_limit', 'reports', 'chat', 'custom_fields'];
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

  -- #319: a new tier brings its Custom fields flag unless the patch sets one.
  IF v_patch ? 'plan_name' AND NOT v_patch ? 'custom_fields' THEN
    v_patch := v_patch || jsonb_build_object('custom_fields',
      v_patch->>'plan_name' IN ('velocity', 'quantum', 'trial'));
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
    custom_fields              = r.custom_fields,
    updated_at                 = now()
  where user_id = target_user_id
  returning * into r;

  return r;
end;
$function$;
