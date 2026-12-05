-- #279 (ADR 0009): the client report is for Owners and Admins (reports). A
-- Member is refused with not_allowed, before the Plan-flag check from #259:
-- on a Plan without Reports a Member still hears not_allowed, and an Admin
-- hears plan_feature:reports.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/client_report_admin.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…,
-- client c1111111… (Acme Coffee).

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

CREATE FUNCTION pg_temp.expect_key(p_sql text, p_key text, p_fail text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_state text; v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;
  IF v_state IS NULL THEN RAISE EXCEPTION 'FAIL: % (it went through)', p_fail; END IF;
  IF v_state <> 'P0001' OR v_message <> p_key THEN
    RAISE EXCEPTION 'FAIL: % (refused with % "%" instead of %)', p_fail, v_state, v_message, p_key;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_key(text, text, text) TO authenticated;

CREATE FUNCTION pg_temp.report_reads(p_uid uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
  PERFORM pg_temp.act_as(p_uid);
  SET LOCAL ROLE authenticated;
  v := public.get_client_report('c1111111-1111-4111-8111-111111111111');
  RESET ROLE;
  RETURN v -> 'client' ->> 'id' = 'c1111111-1111-4111-8111-111111111111';
END $$;

-- ── With Reports on the Plan ──────────────────────────────────────────────
UPDATE agency_plan SET reports = true WHERE user_id = '11111111-1111-4111-8111-111111111111';

DO $$ BEGIN
  IF NOT pg_temp.report_reads('11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: the Owner could not read the client report';
  END IF;
  IF NOT pg_temp.report_reads('22222222-2222-4222-8222-222222222222') THEN
    RAISE EXCEPTION 'FAIL: an Admin could not read the client report';
  END IF;
END $$;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.get_client_report('c1111111-1111-4111-8111-111111111111')$q$,
  'not_allowed', 'a Member read the client report');
RESET ROLE;

-- ── Without Reports: the Role check comes first ───────────────────────────
UPDATE agency_plan SET reports = false WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.get_client_report('c1111111-1111-4111-8111-111111111111')$q$,
  'not_allowed', 'a Member on a Plan without Reports wasn''t told not_allowed');
RESET ROLE;

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.get_client_report('c1111111-1111-4111-8111-111111111111')$q$,
  'plan_feature:reports', 'an Admin on a Plan without Reports wasn''t told plan_feature:reports');
RESET ROLE;

ROLLBACK;
\echo 'client_report_admin: all assertions passed'
