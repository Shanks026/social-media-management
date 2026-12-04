-- #254 (ADR 0009): the Campaign limit is a Plan limit like the others, stored
-- per Workspace (agency_plan.campaigns_limit, null = unlimited) and enforced by
-- the database. It counts Campaigns that aren't ARCHIVED; restoring an
-- archived Campaign is checked like a new one; a Workspace over its limit
-- keeps everything it has.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/campaign_limit.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, client c1111111… (Acme Coffee).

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

CREATE FUNCTION pg_temp.new_campaign(p_name text, p_status text DEFAULT 'ACTIVE') RETURNS text
LANGUAGE sql AS $$
  SELECT format($q$INSERT INTO campaigns (user_id, client_id, name, status)
                   VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', %L, %L)$q$,
                p_name, p_status);
$$;
GRANT EXECUTE ON FUNCTION pg_temp.new_campaign(text, text) TO authenticated;

-- ── Schema ────────────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'agency_plan' AND column_name = 'campaigns_limit') THEN
    RAISE EXCEPTION 'FAIL: agency_plan.campaigns_limit does not exist';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'agency_plan' AND column_name = 'campaigns') THEN
    RAISE EXCEPTION 'FAIL: the unused agency_plan.campaigns flag is still there';
  END IF;
END $$;

-- ── An Ignite-sized limit of 3, with 2 Campaigns in use and 1 archived ────
DELETE FROM campaigns WHERE user_id = '11111111-1111-4111-8111-111111111111';
UPDATE agency_plan SET campaigns_limit = 3 WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO campaigns (user_id, client_id, name, status) VALUES
  ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'One', 'ACTIVE'),
  ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'Two', 'COMPLETED'),
  ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'Old', 'ARCHIVED');

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;

-- The third Campaign in use fits; a fourth doesn't.
DO $$ BEGIN EXECUTE pg_temp.new_campaign('Three'); END $$;
SELECT pg_temp.expect_key(pg_temp.new_campaign('Four'), 'plan_limit:campaigns',
  'a Campaign was created past the limit');
-- An archived one doesn't use a slot, so creating it straight into ARCHIVED is fine.
DO $$ BEGIN EXECUTE pg_temp.new_campaign('Archived on arrival', 'ARCHIVED'); END $$;
-- Restoring an archived Campaign is checked like a new one.
SELECT pg_temp.expect_key(
  $q$UPDATE campaigns SET status = 'ACTIVE' WHERE name = 'Old'$q$,
  'plan_limit:campaigns', 'an archived Campaign was restored past the limit');
-- Archiving one frees a slot, for a new one or a restore.
UPDATE campaigns SET status = 'ARCHIVED' WHERE name = 'One';
UPDATE campaigns SET status = 'ACTIVE' WHERE name = 'Old';
-- Editing and completing Campaigns is never limited.
UPDATE campaigns SET name = name || ' (renamed)', status = 'COMPLETED' WHERE name = 'Three';
RESET ROLE;

-- ── Over the limit after a downgrade: everything is kept and editable ─────
UPDATE agency_plan SET campaigns_limit = 1 WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE campaigns SET description = 'still editable' WHERE status <> 'ARCHIVED';
DO $$ BEGIN
  IF (SELECT count(*) FROM campaigns WHERE status <> 'ARCHIVED') <> 3 THEN
    RAISE EXCEPTION 'FAIL: a downgrade changed the Campaigns in use';
  END IF;
END $$;
SELECT pg_temp.expect_key(pg_temp.new_campaign('Five'), 'plan_limit:campaigns',
  'a Campaign was created while over the limit');
RESET ROLE;

-- ── Unlimited ─────────────────────────────────────────────────────────────
UPDATE agency_plan SET campaigns_limit = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$ BEGIN EXECUTE pg_temp.new_campaign('Six'); EXECUTE pg_temp.new_campaign('Seven'); END $$;
RESET ROLE;

-- ── The Superadmin's plan update learns the limit ─────────────────────────
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('88888888-8888-4888-8888-888888888888', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+superadmin@resend.dev');
UPDATE agency_members SET system_role = 'superadmin'
WHERE member_user_id = '88888888-8888-4888-8888-888888888888';
INSERT INTO agency_members (agency_user_id, member_user_id, system_role)
SELECT '88888888-8888-4888-8888-888888888888', '88888888-8888-4888-8888-888888888888', 'superadmin'
WHERE NOT EXISTS (SELECT 1 FROM agency_members WHERE member_user_id = '88888888-8888-4888-8888-888888888888');

SELECT pg_temp.act_as('88888888-8888-4888-8888-888888888888');
SET LOCAL ROLE authenticated;
DO $$
DECLARE w constant uuid := '11111111-1111-4111-8111-111111111111'; r agency_plan;
BEGIN
  -- (The Superadmin reads the result through the function: RLS hides other
  -- workspaces' rows from them.)
  -- Moving to Ignite without a limit in the patch takes the tier's 8.
  r := admin.admin_update_subscription(w, '{"plan_name": "ignite"}');
  IF r.campaigns_limit IS DISTINCT FROM 8 THEN
    RAISE EXCEPTION 'FAIL: moving to Ignite did not set the Campaign limit to 8';
  END IF;
  -- An explicit limit wins, for one agency.
  r := admin.admin_update_subscription(w, '{"campaigns_limit": 12}');
  IF r.campaigns_limit IS DISTINCT FROM 12 THEN
    RAISE EXCEPTION 'FAIL: the Superadmin could not raise the Campaign limit';
  END IF;
  -- Moving to an unlimited tier clears it; the old campaigns flag is ignored.
  r := admin.admin_update_subscription(w, '{"plan_name": "velocity", "campaigns": true}');
  IF r.campaigns_limit IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: moving to Velocity kept a Campaign limit';
  END IF;
END $$;
RESET ROLE;

-- ── Signup starts unlimited (Trial) ───────────────────────────────────────
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agency_plan WHERE plan_name = 'trial' AND campaigns_limit IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL: a Trial has a Campaign limit';
  END IF;
END $$;

ROLLBACK;
\echo 'campaign_limit: all assertions passed'
