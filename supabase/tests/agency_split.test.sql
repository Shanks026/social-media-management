-- #232 (E6): a Workspace's data lives in three tables, each with one write
-- rule: agency_profile (the agency edits it), agency_plan (only Tercero
-- changes it: DEFINER functions, edge functions, the Admin portal) and
-- agency_usage (counters). While readers move over (#234–#237), the old name
-- agency_subscriptions is a compatibility view whose writes land in the table
-- that owns each column.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/agency_split.test.sql

\set ON_ERROR_STOP 1
BEGIN;

CREATE TEMP TABLE cols (tbl text, col text);
GRANT SELECT ON cols TO authenticated;
INSERT INTO cols (tbl, col) SELECT 'agency_profile', unnest(ARRAY[
  'agency_name', 'logo_url', 'logo_horizontal_url', 'primary_color', 'social_links', 'industry',
  'platforms', 'email', 'mobile_number', 'description', 'address', 'website',
  'signatory_name', 'signatory_designation', 'signature_url',
  'onboarding_completed_at', 'onboarding_skipped_steps']);
INSERT INTO cols (tbl, col) SELECT 'agency_plan', unnest(ARRAY[
  'plan_name', 'is_active', 'billing_cycle', 'trial_ends_at', 'subscription_ends_at',
  'scheduled_for_deletion_at', 'max_clients', 'max_storage_bytes', 'max_team_members',
  'proposals_limit', 'extra_client_price_inr', 'extra_seat_price_inr',
  'branding_agency_sidebar', 'branding_powered_by', 'finance_subscriptions',
  'finance_recurring_invoices', 'finance_accrual', 'calendar_export', 'documents_collections',
  'campaigns', 'reports', 'chat']);
INSERT INTO cols (tbl, col) SELECT 'agency_usage', unnest(ARRAY['current_storage_used', 'next_invoice_number']);

-- ── Shape and data ─────────────────────────────────────────────────────────
DO $$
DECLARE r record; n_view bigint; n bigint;
BEGIN
  FOR r IN SELECT tbl, col FROM cols LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = r.col) THEN
      RAISE EXCEPTION 'FAIL: %.% does not exist', r.tbl, r.col;
    END IF;
  END LOOP;

  IF (SELECT relkind FROM pg_class WHERE oid = 'public.agency_subscriptions'::regclass) <> 'v' THEN
    RAISE EXCEPTION 'FAIL: agency_subscriptions is not the compatibility view';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'agency_subscriptions') <> 44 THEN
    RAISE EXCEPTION 'FAIL: the compatibility view does not have the 44 old columns';
  END IF;

  SELECT count(*) INTO n_view FROM public.agency_subscriptions;
  FOR r IN SELECT unnest(ARRAY['agency_profile', 'agency_plan', 'agency_usage']) t LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', r.t) INTO n;
    IF n <> n_view OR n = 0 THEN
      RAISE EXCEPTION 'FAIL: % has % rows, the view %', r.t, n, n_view;
    END IF;
  END LOOP;
END $$;

-- ── Fixtures (as postgres) ─────────────────────────────────────────────────
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+outsider@resend.dev');

DO $$
BEGIN
  -- A new auth user gets all three rows, with the old defaults.
  IF (SELECT count(*) FROM public.agency_profile WHERE user_id = '99999999-9999-4999-8999-999999999999') <> 1
     OR (SELECT count(*) FROM public.agency_plan WHERE user_id = '99999999-9999-4999-8999-999999999999') <> 1
     OR (SELECT count(*) FROM public.agency_usage WHERE user_id = '99999999-9999-4999-8999-999999999999') <> 1 THEN
    RAISE EXCEPTION 'FAIL: signup did not create all three rows';
  END IF;
  IF (SELECT plan_name FROM public.agency_plan WHERE user_id = '99999999-9999-4999-8999-999999999999') <> 'trial'
     OR (SELECT next_invoice_number FROM public.agency_usage WHERE user_id = '99999999-9999-4999-8999-999999999999') <> 1
     OR (SELECT primary_color FROM public.agency_profile WHERE user_id = '99999999-9999-4999-8999-999999999999') <> '#6366f1' THEN
    RAISE EXCEPTION 'FAIL: signup rows lost their defaults';
  END IF;
END $$;

-- A storage upload by the Owner increments agency_usage.
DO $$
DECLARE before bigint;
BEGIN
  SELECT current_storage_used INTO before FROM public.agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111';
  INSERT INTO storage.objects (bucket_id, name, owner, metadata)
  VALUES ('client-documents', 'split-test/file.pdf', '11111111-1111-4111-8111-111111111111', '{"size": 1234}');
  IF (SELECT current_storage_used FROM public.agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111') <> coalesce(before, 0) + 1234 THEN
    RAISE EXCEPTION 'FAIL: a storage upload did not increment agency_usage';
  END IF;
END $$;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN true;
END $$;

-- ── Write rules, for an Owner and a Member ─────────────────────────────────
CREATE FUNCTION pg_temp.assert_write_rules(p_who text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  w constant text := quote_literal('11111111-1111-4111-8111-111111111111');
  r record; n int;
BEGIN
  -- Profile columns other than the signatory (Owner-only by trigger) and usage's
  -- next_invoice_number are writable.
  UPDATE public.agency_profile
  SET agency_name = 'Northwind Social', logo_url = logo_url, logo_horizontal_url = logo_horizontal_url,
      primary_color = primary_color, social_links = social_links, industry = industry, platforms = platforms,
      email = email, mobile_number = mobile_number, description = description, address = address,
      website = website, onboarding_completed_at = onboarding_completed_at,
      onboarding_skipped_steps = onboarding_skipped_steps, updated_at = now()
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % could not update the agency profile', p_who; END IF;

  UPDATE public.agency_usage SET next_invoice_number = next_invoice_number
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % could not update next_invoice_number', p_who; END IF;

  -- Every plan column is refused, and the usage counter.
  FOR r IN SELECT col FROM cols WHERE tbl = 'agency_plan' LOOP
    IF NOT pg_temp.refused(format('UPDATE public.agency_plan SET %I = %I WHERE user_id = %s', r.col, r.col, w)) THEN
      RAISE EXCEPTION 'FAIL: % could update agency_plan.%', p_who, r.col;
    END IF;
  END LOOP;
  IF NOT pg_temp.refused(format('UPDATE public.agency_usage SET current_storage_used = 0 WHERE user_id = %s', w)) THEN
    RAISE EXCEPTION 'FAIL: % could reset the storage counter', p_who;
  END IF;

  -- No INSERT or DELETE on any of the three.
  FOR r IN SELECT unnest(ARRAY['agency_profile', 'agency_plan', 'agency_usage']) t LOOP
    IF NOT pg_temp.refused(format('DELETE FROM public.%I WHERE user_id = %s', r.t, w)) THEN
      RAISE EXCEPTION 'FAIL: % could delete from %', p_who, r.t;
    END IF;
    IF NOT pg_temp.refused(format('INSERT INTO public.%I (user_id) VALUES (%s)', r.t, w)) THEN
      RAISE EXCEPTION 'FAIL: % could insert into %', p_who, r.t;
    END IF;
  END LOOP;

  -- Through the compatibility view: profile and invoice number land in their
  -- tables, plan columns are still refused.
  UPDATE public.agency_subscriptions SET website = 'https://split.test', next_invoice_number = 77
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
  IF (SELECT website FROM public.agency_profile WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 'https://split.test'
     OR (SELECT next_invoice_number FROM public.agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 77
     OR (SELECT website FROM public.agency_subscriptions WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 'https://split.test' THEN
    RAISE EXCEPTION 'FAIL: a write through the view by % did not land in the owning tables', p_who;
  END IF;
  IF NOT pg_temp.refused(format('UPDATE public.agency_subscriptions SET plan_name = %L WHERE user_id = %s', 'quantum', w)) THEN
    RAISE EXCEPTION 'FAIL: % could set the Plan through the view', p_who;
  END IF;
END $$;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_write_rules('the Owner');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_write_rules('a Member');
RESET ROLE;

-- ── Reads are workspace-scoped ─────────────────────────────────────────────
SELECT pg_temp.act_as('99999999-9999-4999-8999-999999999999');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.agency_profile WHERE user_id = '11111111-1111-4111-8111-111111111111')
     OR EXISTS (SELECT 1 FROM public.agency_plan WHERE user_id = '11111111-1111-4111-8111-111111111111')
     OR EXISTS (SELECT 1 FROM public.agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111')
     OR EXISTS (SELECT 1 FROM public.agency_subscriptions WHERE user_id = '11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: an outsider can read another workspace''s profile, plan or usage';
  END IF;
  IF (SELECT count(*) FROM public.agency_subscriptions) <> 1 THEN
    RAISE EXCEPTION 'FAIL: an outsider does not see exactly their own workspace through the view';
  END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.agency_plan) OR EXISTS (SELECT 1 FROM public.agency_subscriptions) THEN
    RAISE EXCEPTION 'FAIL: anon can read a plan';
  END IF;
END $$;
RESET ROLE;

-- ── Server-side writers: a plan change through the view lands in the plan ──
DO $$
DECLARE r public.agency_subscriptions;
BEGIN
  UPDATE public.agency_subscriptions SET plan_name = 'velocity'
  WHERE user_id = '11111111-1111-4111-8111-111111111111'
  RETURNING * INTO r;
  IF (SELECT plan_name FROM public.agency_plan WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 'velocity' THEN
    RAISE EXCEPTION 'FAIL: a server-side plan change did not land in agency_plan';
  END IF;
  -- The plan-change trigger still sets the subscription end, and RETURNING shows it.
  IF r.subscription_ends_at IS NULL THEN
    RAISE EXCEPTION 'FAIL: the plan-change trigger did not run, or RETURNING did not show it';
  END IF;
END $$;

-- ── Database functions and policies use the three tables (#235) ────────────
DO $$
DECLARE v text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'admin') AND p.prosrc ~ '\magency_subscriptions\M'
    AND p.proname <> 'agency_subscriptions_write';  -- the view's own trigger, until #238
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: functions still read agency_subscriptions: %', v;
  END IF;

  SELECT string_agg(format('%s on %s.%s', policyname, schemaname, tablename), ', ') INTO v
  FROM pg_policies
  WHERE coalesce(qual, '') || coalesce(with_check, '') ~ '\magency_subscriptions\M';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: policies still read agency_subscriptions: %', v;
  END IF;
END $$;

-- join_team reads the seat limit from agency_plan; chat gating reads its flag.
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
VALUES ('77777777-7777-4777-8777-777777777777', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+joiner@resend.dev', '{"invite_token": "x"}');
INSERT INTO agency_invites (agency_user_id, system_role, expires_at, token)
VALUES ('11111111-1111-4111-8111-111111111111', 'member', now() + interval '7 days', 'split-test-invite');
UPDATE agency_plan SET max_team_members = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('77777777-7777-4777-8777-777777777777');
SET LOCAL ROLE authenticated;
SELECT public.join_team('split-test-invite', 'Jo', 'Iner');
RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM agency_members
                 WHERE agency_user_id = '11111111-1111-4111-8111-111111111111'
                   AND member_user_id = '77777777-7777-4777-8777-777777777777' AND is_active) THEN
    RAISE EXCEPTION 'FAIL: join_team did not add the member';
  END IF;

  UPDATE agency_plan SET chat = false WHERE user_id = '11111111-1111-4111-8111-111111111111';
  IF public.is_chat_enabled_for_workspace('11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: chat gating ignores agency_plan.chat = false';
  END IF;
  UPDATE agency_plan SET chat = true WHERE user_id = '11111111-1111-4111-8111-111111111111';
  IF NOT public.is_chat_enabled_for_workspace('11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: chat gating ignores agency_plan.chat = true';
  END IF;
END $$;

-- ── The Superadmin's tools (#237) ──────────────────────────────────────────
-- admin_update_subscription writes the Agency plan only: a profile or usage
-- field in the patch is refused, and the protected plan fields are ignored.
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('88888888-8888-4888-8888-888888888888', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+superadmin@resend.dev');
UPDATE agency_members SET system_role = 'superadmin'
WHERE member_user_id = '88888888-8888-4888-8888-888888888888';
INSERT INTO agency_members (agency_user_id, member_user_id, system_role)
SELECT '88888888-8888-4888-8888-888888888888', '88888888-8888-4888-8888-888888888888', 'superadmin'
WHERE NOT EXISTS (SELECT 1 FROM agency_members
                  WHERE member_user_id = '88888888-8888-4888-8888-888888888888');
UPDATE agency_profile SET agency_name = 'Northwind Social', logo_url = 'https://cdn/logo.png'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
UPDATE agency_plan SET scheduled_for_deletion_at = NULL
WHERE user_id = '11111111-1111-4111-8111-111111111111';

CREATE FUNCTION pg_temp.rejected(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN true;
END $$;

SELECT pg_temp.act_as('88888888-8888-4888-8888-888888888888');
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  w constant uuid := '11111111-1111-4111-8111-111111111111';
  detail jsonb;
  k text;
BEGIN
  PERFORM admin.admin_update_subscription(w,
    '{"plan_name": "velocity", "chat": false, "extra_seat_price_inr": 123,
      "scheduled_for_deletion_at": "2030-01-01T00:00:00Z", "user_id": "99999999-9999-4999-8999-999999999999"}');

  FOREACH k IN ARRAY ARRAY['{"agency_name": "Hijacked"}', '{"signature_url": "x"}',
                           '{"next_invoice_number": 999}', '{"current_storage_used": 0}',
                           '{"chat": true, "website": "https://x"}', '{"no_such_field": 1}'] LOOP
    IF NOT pg_temp.rejected(format('SELECT admin.admin_update_subscription(%L, %L::jsonb)', w, k)) THEN
      RAISE EXCEPTION 'FAIL: admin_update_subscription accepted a non-plan patch: %', k;
    END IF;
  END LOOP;

  detail := admin.admin_get_client_detail(w);
  IF detail->>'agency_name' <> 'Northwind Social' OR detail->>'plan_name' <> 'velocity'
     OR detail->'current_storage_used' IS NULL OR NOT detail ? 'next_invoice_number'
     OR (SELECT count(*) FROM jsonb_object_keys(detail)) <> 44 THEN
    RAISE EXCEPTION 'FAIL: admin_get_client_detail lost the row shape: %', detail;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM admin.admin_get_clients()
                 WHERE user_id = w AND agency_name = 'Northwind Social' AND plan_name = 'velocity'
                   AND logo_url = 'https://cdn/logo.png' AND current_storage_used IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL: admin_get_clients does not join profile, plan and usage';
  END IF;

  IF (admin.admin_get_client_onboarding(w)->>'profile_complete')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: onboarding does not read the profile';
  END IF;

  PERFORM admin.admin_schedule_workspace_deletion(w, 14);
END $$;
RESET ROLE;

DO $$
DECLARE w constant uuid := '11111111-1111-4111-8111-111111111111';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM agency_plan WHERE user_id = w AND plan_name = 'velocity'
                 AND chat = false AND extra_seat_price_inr = 123) THEN
    RAISE EXCEPTION 'FAIL: admin_update_subscription did not write the plan';
  END IF;
  IF EXISTS (SELECT 1 FROM agency_profile WHERE user_id = w AND agency_name <> 'Northwind Social') THEN
    RAISE EXCEPTION 'FAIL: admin_update_subscription changed the profile';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM agency_plan WHERE user_id = w
                 AND scheduled_for_deletion_at BETWEEN now() + interval '13 days' AND now() + interval '15 days') THEN
    RAISE EXCEPTION 'FAIL: scheduling did not set the plan''s deletion date (or the patch set it)';
  END IF;
END $$;

SELECT pg_temp.act_as('88888888-8888-4888-8888-888888888888');
SET LOCAL ROLE authenticated;
SELECT admin.admin_cancel_workspace_deletion('11111111-1111-4111-8111-111111111111');
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM agency_plan WHERE user_id = '11111111-1111-4111-8111-111111111111'
             AND scheduled_for_deletion_at IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL: cancelling did not clear the plan''s deletion date';
  END IF;
END $$;

\echo 'agency_split: all assertions passed'
ROLLBACK;
