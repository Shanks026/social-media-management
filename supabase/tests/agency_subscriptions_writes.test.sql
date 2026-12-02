-- Billing hotfix (E6, 2026-12-02): signed-in users may write only the
-- agency's own profile columns on agency_subscriptions. The Plan, its limits,
-- feature flags, dates and usage counters change only through SECURITY
-- DEFINER functions, edge functions (service role) or the Admin portal.
-- Before this, one ALL-commands policy plus full table grants let any Member,
-- even view-only, set their workspace to Quantum or delete the row.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/agency_subscriptions_writes.test.sql

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Each statement must be refused with insufficient_privilege.
CREATE FUNCTION pg_temp.assert_refused(p_who text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ran boolean := false;
BEGIN
  BEGIN
    EXECUTE p_sql;
    ran := true;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF ran THEN RAISE EXCEPTION 'FAIL: % could run: %', p_who, p_sql; END IF;
END $$;

CREATE FUNCTION pg_temp.assert_plan_locked(p_who text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  w constant text := '''11111111-1111-4111-8111-111111111111''';
  s text;
BEGIN
  FOREACH s IN ARRAY ARRAY[
    'UPDATE agency_subscriptions SET plan_name = ''quantum'' WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET max_clients = 9999 WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET chat = true, campaigns = true WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET trial_ends_at = now() + interval ''10 years'' WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET subscription_ends_at = now() + interval ''10 years'' WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET current_storage_used = 0 WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET scheduled_for_deletion_at = NULL WHERE user_id = ' || w,
    'UPDATE agency_subscriptions SET is_active = true WHERE user_id = ' || w,
    'DELETE FROM agency_subscriptions WHERE user_id = ' || w,
    'INSERT INTO agency_subscriptions (user_id, plan_name) VALUES (' || w || ', ''quantum'') '
      || 'ON CONFLICT (user_id) DO UPDATE SET plan_name = excluded.plan_name'
  ] LOOP
    PERFORM pg_temp.assert_refused(p_who, s);
  END LOOP;
END $$;

-- ── A Member and the Owner can't touch the Plan ────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_plan_locked('a Member');
RESET ROLE;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_plan_locked('the Owner');

-- ── The Owner still edits the agency's own profile ─────────────────────────
DO $$
DECLARE n int;
BEGIN
  UPDATE agency_subscriptions
  SET agency_name = 'Northwind Social (renamed)', logo_url = NULL, logo_horizontal_url = NULL,
      industry = 'SaaS', email = 'hello@example.test', mobile_number = '+91 90000 00000',
      description = 'd', address = 'a', website = 'https://example.test', platforms = '["instagram"]',
      social_links = '{}', signatory_name = 'Owner', signatory_designation = 'Founder', signature_url = NULL,
      onboarding_completed_at = now(), onboarding_skipped_steps = '{}', next_invoice_number = 42,
      updated_at = now()
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: the Owner could not update the profile (% rows)', n; END IF;

END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT plan_name FROM agency_subscriptions WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 'trial'
     OR (SELECT agency_name FROM agency_subscriptions WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 'Northwind Social (renamed)' THEN
    RAISE EXCEPTION 'FAIL: the plan changed or the profile update did not land';
  END IF;
END $$;

-- ── Server-side writers keep working ───────────────────────────────────────
DO $$
BEGIN
  IF NOT has_table_privilege('service_role', 'public.agency_subscriptions', 'UPDATE,INSERT,DELETE') THEN
    RAISE EXCEPTION 'FAIL: the service role lost write access';
  END IF;
  IF has_table_privilege('anon', 'public.agency_subscriptions', 'INSERT')
     OR has_table_privilege('anon', 'public.agency_subscriptions', 'UPDATE')
     OR has_table_privilege('anon', 'public.agency_subscriptions', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: anon can write agency_subscriptions';
  END IF;
END $$;

\echo 'agency_subscriptions_writes: all assertions passed'
ROLLBACK;
