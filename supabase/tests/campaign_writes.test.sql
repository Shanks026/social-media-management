-- #277 (ADR 0009): only Owners and Admins create, edit or delete Campaigns
-- (canCreateCampaigns), whatever tool a Member uses. A Member's Campaign write
-- is refused with not_allowed; reading Campaigns and linking a Deliverable to
-- one (a write to posts, not campaigns) stay open to every Member. The
-- Campaign limit (#254) and the workspace lock (#261) still win where they
-- apply.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/campaign_writes.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…,
-- client c1111111… (Acme Coffee); d1…0001 is the Member's Deliverable.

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

UPDATE agency_plan SET campaigns_limit = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO campaigns (id, user_id, client_id, name)
VALUES ('ca277000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        'c1111111-1111-4111-8111-111111111111', 'Spring launch');

-- ── A Member: reads and links, but can't write Campaigns ──────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM campaigns WHERE id = 'ca277000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL: a Member can''t read Campaigns';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$INSERT INTO campaigns (user_id, client_id, name)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'Member made')$q$,
  'not_allowed', 'a Member created a Campaign');
SELECT pg_temp.expect_key(
  $q$UPDATE campaigns SET name = name || ' (edited)' WHERE id = 'ca277000-0000-4000-8000-000000000001'$q$,
  'not_allowed', 'a Member edited a Campaign');
SELECT pg_temp.expect_key(
  $q$DELETE FROM campaigns WHERE id = 'ca277000-0000-4000-8000-000000000001'$q$,
  'not_allowed', 'a Member deleted a Campaign');
UPDATE posts SET campaign_id = 'ca277000-0000-4000-8000-000000000001'
WHERE id = 'd1000000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF (SELECT campaign_id FROM posts WHERE id = 'd1000000-0000-4000-8000-000000000001')
     IS DISTINCT FROM 'ca277000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'FAIL: a Member could not link their Deliverable to a Campaign';
  END IF;
END $$;
RESET ROLE;

-- ── An Admin and the Owner can ────────────────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO campaigns (id, user_id, client_id, name)
VALUES ('ca277000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
        'c1111111-1111-4111-8111-111111111111', 'Admin made');
UPDATE campaigns SET name = 'Admin made (edited)' WHERE id = 'ca277000-0000-4000-8000-000000000002';
RESET ROLE;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DELETE FROM campaigns WHERE id = 'ca277000-0000-4000-8000-000000000002';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM campaigns WHERE id = 'ca277000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: the Owner could not delete a Campaign';
  END IF;
END $$;
RESET ROLE;

-- ── The Campaign limit still refuses an Admin ─────────────────────────────
UPDATE agency_plan SET campaigns_limit = 1 WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO campaigns (user_id, client_id, name)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'Past the limit')$q$,
  'plan_limit:campaigns', 'an Admin created a Campaign past the limit');
RESET ROLE;
UPDATE agency_plan SET campaigns_limit = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- ── Locked: the lock wins over the Role rule ──────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE campaigns SET name = name WHERE id = 'ca277000-0000-4000-8000-000000000001'$q$,
  'plan_locked', 'a Member of a Locked workspace got not_allowed on a Campaign instead of plan_locked');
SELECT pg_temp.expect_key(
  $q$UPDATE clients SET name = name WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'plan_locked', 'a Member of a Locked workspace got not_allowed on a Client instead of plan_locked');
RESET ROLE;

-- ── No signed-in caller (service role, cron): not this rule's call ────────
SELECT set_config('request.jwt.claims', '', true);
UPDATE campaigns SET name = name WHERE id = 'ca277000-0000-4000-8000-000000000001';

ROLLBACK;
\echo 'campaign_writes: all assertions passed'
