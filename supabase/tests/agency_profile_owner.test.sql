-- #278 (ADR 0009): only the Owner edits the Agency profile (canEditWorkspace),
-- whatever tool an Admin or Member uses. Their update is refused with
-- not_allowed; the signatory stays Owner-only by its own trigger, and the
-- workspace lock still wins.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/agency_profile_owner.test.sql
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

-- ── An Admin and a Member are refused ─────────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM agency_profile WHERE user_id = '11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: an Admin can''t read the Agency profile';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$UPDATE agency_profile SET agency_name = 'Admin was here' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'an Admin edited the Agency profile');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE agency_profile SET logo_url = 'https://evil/logo.png' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'a Member edited the Agency profile');
RESET ROLE;

-- ── The Owner can, signatory and onboarding fields included ───────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE agency_profile
SET agency_name = 'Northwind Social (edited)', description = 'We make posts',
    signatory_name = 'Owner Person', onboarding_completed_at = now()
WHERE user_id = '11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF (SELECT agency_name FROM agency_profile WHERE user_id = '11111111-1111-4111-8111-111111111111')
     <> 'Northwind Social (edited)' THEN
    RAISE EXCEPTION 'FAIL: the Owner could not edit the Agency profile';
  END IF;
END $$;
RESET ROLE;

-- ── Locked: the lock wins over the Role rule ──────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE agency_profile SET agency_name = agency_name WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'plan_locked', 'an Admin of a Locked workspace got not_allowed instead of plan_locked');
RESET ROLE;

-- ── No signed-in caller (service role, cron): not this rule's call ────────
SELECT set_config('request.jwt.claims', '', true);
UPDATE agency_profile SET agency_name = agency_name WHERE user_id = '11111111-1111-4111-8111-111111111111';

ROLLBACK;
\echo 'agency_profile_owner: all assertions passed'
