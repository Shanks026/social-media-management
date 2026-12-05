-- #255 (ADR 0009): the Proposal limit is enforced by the database. It counts
-- Proposals that aren't ARCHIVED; moving one out of ARCHIVED is checked like a
-- new one; a Workspace over its limit keeps everything. Ignite's limit is 10,
-- per the Plan matrix.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/proposal_limit.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222….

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

CREATE FUNCTION pg_temp.new_proposal(p_title text, p_status text DEFAULT 'DRAFT') RETURNS text
LANGUAGE sql AS $$
  SELECT format($q$INSERT INTO proposals (agency_user_id, title, status)
                   VALUES ('11111111-1111-4111-8111-111111111111', %L, %L)$q$, p_title, p_status);
$$;
GRANT EXECUTE ON FUNCTION pg_temp.new_proposal(text, text) TO authenticated;

-- ── Ignite's limit is 10 ──────────────────────────────────────────────────
DO $$ BEGIN
  IF (SELECT column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'agency_plan' AND column_name = 'proposals_limit') <> '10' THEN
    RAISE EXCEPTION 'FAIL: the proposals_limit default is not 10';
  END IF;
  IF EXISTS (SELECT 1 FROM agency_plan WHERE plan_name = 'ignite' AND proposals_limit = 5) THEN
    RAISE EXCEPTION 'FAIL: an Ignite workspace is still on the old limit of 5';
  END IF;
END $$;

-- ── A limit of 2, with 1 in use and 1 archived ────────────────────────────
DELETE FROM proposals WHERE agency_user_id = '11111111-1111-4111-8111-111111111111';
UPDATE agency_plan SET proposals_limit = 2 WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT set_config('tercero.proposal_transition', 'on', true); -- fixture in a non-DRAFT status (#281)
INSERT INTO proposals (agency_user_id, title, status) VALUES
  ('11111111-1111-4111-8111-111111111111', 'One', 'SENT'),
  ('11111111-1111-4111-8111-111111111111', 'Old', 'ARCHIVED');
SELECT set_config('tercero.proposal_transition', '', true);

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
DO $$ BEGIN EXECUTE pg_temp.new_proposal('Two'); END $$;
SELECT pg_temp.expect_key(pg_temp.new_proposal('Three'), 'plan_limit:proposals',
  'a Proposal was created past the limit');
-- Archiving is one-way (#281), so an archived Proposal never comes back.
SELECT pg_temp.expect_key(
  $q$SELECT public.archive_proposal((SELECT id FROM proposals WHERE title = 'Old'))$q$,
  'invalid_transition', 'an archived Proposal was archived again');
-- Archiving one frees a slot; editing and sending are never limited.
SELECT public.archive_proposal((SELECT id FROM proposals WHERE title = 'One'));
DO $$ BEGIN EXECUTE pg_temp.new_proposal('Three'); END $$;
UPDATE proposals SET title = title || ' (edited)' WHERE title = 'Two';
SELECT public.mark_proposal_sent((SELECT id FROM proposals WHERE title = 'Two (edited)'));
RESET ROLE;

-- ── Over the limit after a downgrade: kept and editable ───────────────────
UPDATE agency_plan SET proposals_limit = 1 WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
UPDATE proposals SET notes = 'still editable' WHERE status <> 'ARCHIVED';
DO $$ BEGIN
  IF (SELECT count(*) FROM proposals WHERE status <> 'ARCHIVED') <> 2 THEN
    RAISE EXCEPTION 'FAIL: a downgrade changed the Proposals in use';
  END IF;
END $$;
SELECT pg_temp.expect_key(pg_temp.new_proposal('Four'), 'plan_limit:proposals',
  'a Proposal was created while over the limit');
RESET ROLE;

-- ── Unlimited ─────────────────────────────────────────────────────────────
UPDATE agency_plan SET proposals_limit = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
DO $$ BEGIN EXECUTE pg_temp.new_proposal('Five'); EXECUTE pg_temp.new_proposal('Six'); END $$;
RESET ROLE;

ROLLBACK;
\echo 'proposal_limit: all assertions passed'
