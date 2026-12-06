-- #294 (spec #293, ADR 0013): the Agency profile holds the Workspace currency
-- (ISO 4217) and Workspace locale (BCP 47). Both default to INR / en-IN, only
-- the supported values are accepted, and only the Owner changes them through
-- the existing Owner-only rule (#278): an Admin or Member gets not_allowed.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/workspace_currency.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333….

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

-- Refused by a CHECK constraint (SQLSTATE 23514).
CREATE FUNCTION pg_temp.expect_check(p_sql text, p_fail text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_state text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
  END;
  IF v_state IS NULL THEN RAISE EXCEPTION 'FAIL: % (it went through)', p_fail; END IF;
  IF v_state <> '23514' THEN
    RAISE EXCEPTION 'FAIL: % (refused with % instead of a CHECK violation)', p_fail, v_state;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_check(text, text) TO authenticated;

-- ── Existing rows are INR / en-IN ─────────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agency_profile WHERE currency IS DISTINCT FROM 'INR' OR locale IS DISTINCT FROM 'en-IN') THEN
    RAISE EXCEPTION 'FAIL: an existing Agency profile is not INR / en-IN';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'agency_profile'
               AND column_name IN ('currency', 'locale') AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'FAIL: currency or locale is nullable';
  END IF;
END $$;

-- ── A new workspace is INR / en-IN ────────────────────────────────────────
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+outsider@resend.dev');
DO $$ BEGIN
  IF (SELECT currency || '/' || locale FROM agency_profile
      WHERE user_id = '99999999-9999-4999-8999-999999999999') IS DISTINCT FROM 'INR/en-IN' THEN
    RAISE EXCEPTION 'FAIL: a new workspace is not INR / en-IN';
  END IF;
END $$;

-- ── Values outside the lists are refused ──────────────────────────────────
SELECT pg_temp.expect_check(
  $q$UPDATE agency_profile SET currency = 'JPY' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'an unsupported currency was stored');
SELECT pg_temp.expect_check(
  $q$UPDATE agency_profile SET currency = 'usd' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'a lowercase currency code was stored');
SELECT pg_temp.expect_check(
  $q$UPDATE agency_profile SET locale = 'ja-JP' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'an unsupported locale was stored');

-- ── An Admin and a Member get not_allowed ─────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE agency_profile SET currency = 'USD' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'an Admin changed the Workspace currency');
SELECT pg_temp.expect_key(
  $q$UPDATE agency_profile SET locale = 'en-US' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'an Admin changed the Workspace locale');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE agency_profile SET currency = 'USD', locale = 'en-US' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'a Member changed the Workspace currency and locale');
RESET ROLE;

-- ── The Owner changes both, and can read them back ────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE agency_profile SET currency = 'USD', locale = 'de-DE'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF (SELECT currency || '/' || locale FROM agency_profile
      WHERE user_id = '11111111-1111-4111-8111-111111111111') IS DISTINCT FROM 'USD/de-DE' THEN
    RAISE EXCEPTION 'FAIL: the Owner could not change the Workspace currency and locale';
  END IF;
END $$;
RESET ROLE;

-- ── An Admin and a Member can read them ───────────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT currency FROM agency_profile
      WHERE user_id = '11111111-1111-4111-8111-111111111111') IS DISTINCT FROM 'USD' THEN
    RAISE EXCEPTION 'FAIL: a Member can''t read the Workspace currency';
  END IF;
END $$;
RESET ROLE;

-- ── #298: the public Proposal link carries the currency and locale ────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SELECT set_config('tercero.proposal_transition', 'on', true); -- fixture in a non-DRAFT status (#281)
INSERT INTO proposals (agency_user_id, title, status, share_token) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Priced in dollars', 'SENT', 'prop-298-currency');
SELECT set_config('tercero.proposal_transition', '', true);
UPDATE agency_profile SET currency = 'USD', locale = 'en-US'
WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT set_config('request.jwt.claims', '', true);
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF (SELECT currency || '/' || locale FROM public.get_proposal_by_token('prop-298-currency'))
     IS DISTINCT FROM 'USD/en-US' THEN
    RAISE EXCEPTION 'FAIL: anon get_proposal_by_token did not return the Workspace currency and locale';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
\echo 'workspace_currency: all assertions passed'
