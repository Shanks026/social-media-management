-- #256 (ADR 0009): the seat limit holds at both ends. Creating an Invite link
-- is refused with plan_limit:seats when the Workspace's active Members have
-- reached agency_plan.max_team_members (open invites don't count). Joining
-- checks again, to catch the race, and raises the same key instead of
-- returning a JSON error. Someone already in the Workspace re-opening a link
-- isn't a new seat. A Workspace over its limit keeps every Member.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/seat_limit.test.sql
--
-- Seeded Northwind Social workspace: 3 active Members (owner 1111…, admin
-- 2222…, member 3333…).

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

-- A person about to join, and a link for them.
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('44444444-4444-4444-8444-444444444444', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+joiner@resend.dev');
DELETE FROM agency_members WHERE member_user_id = '44444444-4444-4444-8444-444444444444'
  AND agency_user_id = '44444444-4444-4444-8444-444444444444';
INSERT INTO agency_invites (agency_user_id, token, expires_at)
VALUES ('11111111-1111-4111-8111-111111111111', 'invite-256', now() + interval '7 days');

-- ── Full: 3 Members, 3 seats ──────────────────────────────────────────────
UPDATE agency_plan SET max_team_members = 3 WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO agency_invites (agency_user_id, expires_at)
     VALUES ('11111111-1111-4111-8111-111111111111', now() + interval '7 days')$q$,
  'plan_limit:seats', 'the Owner created an invite with every seat taken');
RESET ROLE;

SELECT pg_temp.act_as('44444444-4444-4444-8444-444444444444');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.join_team('invite-256', 'Jo', 'Iner', NULL)$q$,
  'plan_limit:seats', 'someone joined a full Workspace');
RESET ROLE;

-- An existing Member re-opening a link isn't a new seat.
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb := public.join_team('invite-256', 'Mia', 'Member', NULL);
BEGIN
  IF r ? 'error' THEN RAISE EXCEPTION 'FAIL: a Member re-opening a link was refused: %', r; END IF;
END $$;
RESET ROLE;

-- ── A seat free: open invites don't count ─────────────────────────────────
UPDATE agency_plan SET max_team_members = 4 WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
INSERT INTO agency_invites (agency_user_id, expires_at)
VALUES ('11111111-1111-4111-8111-111111111111', now() + interval '7 days'),
       ('11111111-1111-4111-8111-111111111111', now() + interval '7 days');
RESET ROLE;

SELECT pg_temp.act_as('44444444-4444-4444-8444-444444444444');
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb := public.join_team('invite-256', 'Jo', 'Iner', NULL);
BEGIN
  IF r ? 'error' OR NOT EXISTS (SELECT 1 FROM agency_members
       WHERE agency_user_id = '11111111-1111-4111-8111-111111111111'
         AND member_user_id = '44444444-4444-4444-8444-444444444444') THEN
    RAISE EXCEPTION 'FAIL: joining with a seat free didn''t work: %', r;
  END IF;
END $$;
RESET ROLE;

-- ── Over the limit after a downgrade: every Member stays ──────────────────
UPDATE agency_plan SET max_team_members = 2 WHERE user_id = '11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF (SELECT count(*) FROM agency_members
      WHERE agency_user_id = '11111111-1111-4111-8111-111111111111' AND is_active) <> 4 THEN
    RAISE EXCEPTION 'FAIL: a downgrade removed Members';
  END IF;
END $$;

-- ── Unlimited ─────────────────────────────────────────────────────────────
UPDATE agency_plan SET max_team_members = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
INSERT INTO agency_invites (agency_user_id, expires_at)
VALUES ('11111111-1111-4111-8111-111111111111', now() + interval '7 days');
RESET ROLE;

ROLLBACK;
\echo 'seat_limit: all assertions passed'
