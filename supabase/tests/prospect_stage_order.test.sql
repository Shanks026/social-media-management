-- #313 (spec #311, ADR 0014 "Prospect Stages"): Prospect stages keep their
-- sections and order, and a new Prospect always has an Open Stage to start in.
--
--   * order: every open Stage, then Proposal sent, then the proposal Stages
--     (Changes requested before Proposal accepted), then Won, then Lost; an
--     insert or reorder that breaks it is refused with not_allowed;
--   * an agency Stage is added only to Open or In proposal, and lands at the
--     end of its section;
--   * the last active open Stage can't be archived or deleted;
--   * a Prospect inserted without a Stage starts in the first active open
--     Stage by position;
--   * reorder_vocabulary_values(ids) reorders values within the positions
--     they hold, in one statement.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/prospect_stage_order.test.sql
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

-- The workspace's Stage Keys in order, active only.
CREATE FUNCTION pg_temp.stage_order() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(key, ',' ORDER BY position)
  FROM public.vocabulary_values
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_stage' AND NOT is_archived;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.stage_order() TO authenticated;

CREATE FUNCTION pg_temp.expect_order(p_order text, p_fail text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp.stage_order() IS DISTINCT FROM p_order THEN
    RAISE EXCEPTION 'FAIL: % (order is %)', p_fail, pg_temp.stage_order();
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_order(text, text) TO authenticated;

CREATE FUNCTION pg_temp.id_of(p_key text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.vocabulary_values
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_stage' AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.id_of(text) TO authenticated;

-- The column has no default.
DO $$ BEGIN
  IF (SELECT column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'prospects' AND column_name = 'stage') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: prospects.stage still has a default';
  END IF;
END $$;

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;

-- ── Agency Stages land at the end of their section ────────────────────────
INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor, color)
VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Qualified', 'open', 'sky');
INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor)
VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Negotiation', 'proposal');
SELECT pg_temp.expect_order(
  'new,contacted,follow_up,discovery_call,qualified,proposal_sent,changes_requested,proposal_accepted,contract_sent,negotiation,won,lost',
  'new Stages did not land at the end of their sections');

-- ── Refused: Won or Lost sections, positions that break the order ─────────
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor) VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Signed', 'won')$q$,
  'not_allowed', 'an agency Stage was added to Won');
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor) VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Ghosted', 'lost')$q$,
  'not_allowed', 'an agency Stage was added to Lost');
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor, position) VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Late open', 'open', 100)$q$,
  'not_allowed', 'an open Stage went in after Won');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET position = 100 WHERE id = pg_temp.id_of('negotiation')$q$,
  'not_allowed', 'an agency Stage moved below Won');
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('proposal_sent'), pg_temp.id_of('qualified')])$q$,
  'not_allowed', 'an open Stage moved across Proposal sent');
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('negotiation'), pg_temp.id_of('proposal_sent')])$q$,
  'not_allowed', 'an In proposal Stage moved above Proposal sent');
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('proposal_accepted'), pg_temp.id_of('changes_requested')])$q$,
  'not_allowed', 'two system Stages were swapped');
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('lost'), pg_temp.id_of('won')])$q$,
  'not_allowed', 'Won and Lost were swapped');

-- ── Allowed: reorders within a section ────────────────────────────────────
SELECT public.reorder_vocabulary_values(ARRAY[
  pg_temp.id_of('qualified'), pg_temp.id_of('new'), pg_temp.id_of('contacted'),
  pg_temp.id_of('follow_up'), pg_temp.id_of('discovery_call')]);
SELECT public.reorder_vocabulary_values(ARRAY[
  pg_temp.id_of('proposal_sent'), pg_temp.id_of('negotiation'), pg_temp.id_of('changes_requested'),
  pg_temp.id_of('contract_sent'), pg_temp.id_of('proposal_accepted')]);
SELECT pg_temp.expect_order(
  'qualified,new,contacted,follow_up,discovery_call,proposal_sent,negotiation,changes_requested,contract_sent,proposal_accepted,won,lost',
  'reorders within sections did not apply');

-- reorder takes values of one Vocabulary of the caller's workspace.
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('new'),
     (SELECT id FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'industry' AND key = 'saas')])$q$,
  'not_allowed', 'a reorder mixed two Vocabularies');

-- ── New Prospects start in the first active open Stage ────────────────────
INSERT INTO prospects (id, user_id, business_name) VALUES
  ('a3130000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'First lead');
INSERT INTO prospects (user_id, business_name) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Import A'), ('11111111-1111-4111-8111-111111111111', 'Import B');
DO $$ BEGIN
  IF (SELECT stage FROM prospects WHERE id = 'a3130000-0000-4000-8000-000000000001') IS DISTINCT FROM 'qualified' THEN
    RAISE EXCEPTION 'FAIL: a new Prospect did not start in the first open Stage after a reorder';
  END IF;
  IF EXISTS (SELECT 1 FROM prospects WHERE business_name LIKE 'Import _' AND stage IS DISTINCT FROM 'qualified') THEN
    RAISE EXCEPTION 'FAIL: an imported Prospect did not start in the first open Stage';
  END IF;
END $$;

-- An explicit Stage is kept.
INSERT INTO prospects (id, user_id, business_name, stage) VALUES
  ('a3130000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Hot lead', 'discovery_call');
DO $$ BEGIN
  IF (SELECT stage FROM prospects WHERE id = 'a3130000-0000-4000-8000-000000000002') IS DISTINCT FROM 'discovery_call' THEN
    RAISE EXCEPTION 'FAIL: an explicit Stage was overwritten';
  END IF;
END $$;

-- ── The last active open Stage stays ──────────────────────────────────────
UPDATE vocabulary_values SET is_archived = true WHERE id = pg_temp.id_of('qualified');
INSERT INTO prospects (id, user_id, business_name) VALUES
  ('a3130000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'After archive');
DO $$ BEGIN
  IF (SELECT stage FROM prospects WHERE id = 'a3130000-0000-4000-8000-000000000003') IS DISTINCT FROM 'new' THEN
    RAISE EXCEPTION 'FAIL: a new Prospect did not skip an archived open Stage';
  END IF;
END $$;
UPDATE vocabulary_values SET is_archived = true WHERE id IN (pg_temp.id_of('new'), pg_temp.id_of('contacted'));
DELETE FROM vocabulary_values WHERE id = pg_temp.id_of('follow_up');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET is_archived = true WHERE id = pg_temp.id_of('discovery_call')$q$,
  'not_allowed', 'the last active open Stage was archived');
UPDATE prospects SET stage = 'proposal_sent' WHERE id = 'a3130000-0000-4000-8000-000000000002';
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = pg_temp.id_of('discovery_call')$q$,
  'not_allowed', 'the last active open Stage was deleted');
RESET ROLE;

-- ── A Member can't reorder ────────────────────────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('contract_sent'), pg_temp.id_of('proposal_accepted')])$q$,
  'not_allowed', 'a Member reordered Stages');
RESET ROLE;

-- ── Other Vocabularies reorder through the same function ──────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_ids uuid[];
BEGIN
  SELECT array_agg(id ORDER BY position DESC) INTO v_ids FROM vocabulary_values
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_source';
  PERFORM public.reorder_vocabulary_values(v_ids);
  IF (SELECT array_agg(id ORDER BY position) FROM vocabulary_values
      WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_source') IS DISTINCT FROM v_ids THEN
    RAISE EXCEPTION 'FAIL: a source reorder did not apply';
  END IF;
END $$;
RESET ROLE;

-- ── A Locked workspace changes neither Stages nor Prospects ───────────────
UPDATE agency_plan SET trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET label = 'Fresh' WHERE id = pg_temp.id_of('discovery_call')$q$,
  'plan_locked', 'a Locked workspace renamed a Stage');
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_vocabulary_values(ARRAY[pg_temp.id_of('contract_sent'), pg_temp.id_of('proposal_accepted')])$q$,
  'plan_locked', 'a Locked workspace reordered Stages');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET stage = 'won' WHERE id = 'a3130000-0000-4000-8000-000000000002'$q$,
  'plan_locked', 'a Locked workspace moved a Prospect');
RESET ROLE;

ROLLBACK;
\echo 'prospect_stage_order: all assertions passed'
