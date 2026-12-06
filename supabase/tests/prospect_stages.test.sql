-- Spec #311 (ADR 0014, "Prospect Stages"): a Prospect's Stage is a Key of its
-- workspace's prospect_stage Vocabulary, stored in prospects.stage.
--
-- #312: the column is renamed and holds lowercase Keys; every workspace has
-- the ten default Stages with their Anchors and System flags; a trigger
-- refuses an unknown, foreign or newly archived Stage
-- (invalid_vocabulary_value) and a used Stage can't be deleted.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/prospect_stages.test.sql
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

-- A second workspace with a Stage of its own.
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data) VALUES
  ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'delivered+outsider@resend.dev', '{}');
SELECT set_config('request.jwt.claims', '', true);
INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label, anchor)
VALUES ('99999999-9999-4999-8999-999999999999', 'prospect_stage', 'pitch_meeting', 'Pitch meeting', 'open');

-- ── #312: the column ──────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'prospects' AND column_name = 'stage') THEN
    RAISE EXCEPTION 'FAIL: prospects.stage does not exist';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'prospects' AND column_name = 'status') THEN
    RAISE EXCEPTION 'FAIL: prospects.status still exists';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'prospects_status_check') THEN
    RAISE EXCEPTION 'FAIL: the UPPER_SNAKE CHECK is still there';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'prospect_status_label') THEN
    RAISE EXCEPTION 'FAIL: the hardcoded label function is still there';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE table_name = 'public.prospects'::regclass AND key_column = 'stage'
                   AND vocabulary = 'prospect_stage') THEN
    RAISE EXCEPTION 'FAIL: prospects.stage is not registered in vocabulary_references';
  END IF;
END $$;

-- Stored values and past history are Keys of their workspace.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.prospects p
             WHERE NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                               WHERE v.user_id = p.user_id AND v.vocabulary = 'prospect_stage' AND v.key = p.stage)) THEN
    RAISE EXCEPTION 'FAIL: a Prospect holds a Stage that is not a Key of its workspace';
  END IF;
  IF EXISTS (SELECT 1 FROM public.prospect_activities a
             WHERE a.type = 'status_change'
               AND (a.metadata->>'from_status' ~ '[A-Z]' OR a.metadata->>'to_status' ~ '[A-Z]')) THEN
    RAISE EXCEPTION 'FAIL: past history still holds UPPER_SNAKE Stages';
  END IF;
END $$;

-- ── #312: every workspace has the ten default Stages ──────────────────────
DO $$
DECLARE v_workspace uuid;
BEGIN
  FOR v_workspace IN SELECT user_id FROM public.agency_plan LOOP
    IF (SELECT string_agg(format('%s:%s:%s', key, anchor, is_system::text), ',' ORDER BY position)
        FROM public.vocabulary_values
        WHERE user_id = v_workspace AND vocabulary = 'prospect_stage'
          AND key IN ('new', 'contacted', 'follow_up', 'discovery_call', 'proposal_sent',
                      'changes_requested', 'proposal_accepted', 'contract_sent', 'won', 'lost'))
       IS DISTINCT FROM
       'new:open:false,contacted:open:false,follow_up:open:false,discovery_call:open:false,'
       'proposal_sent:proposal:true,changes_requested:proposal:true,proposal_accepted:proposal:true,'
       'contract_sent:proposal:false,won:won:true,lost:lost:true' THEN
      RAISE EXCEPTION 'FAIL: workspace % lacks the default Stages in order', v_workspace;
    END IF;
  END LOOP;
END $$;

-- A Stage needs one of the four Anchors.
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    INSERT INTO vocabulary_values (user_id, vocabulary, label)
    VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'No anchor');
    RAISE EXCEPTION 'FAIL: a Stage went in without an Anchor';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
RESET ROLE;

-- ── #312: the Key check ───────────────────────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;

INSERT INTO prospects (id, user_id, business_name, stage) VALUES
  ('a3110000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Contracted lead', 'contract_sent'),
  ('a3110000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Early lead', 'contacted');

SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, stage) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'carrier_pigeon')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with an unknown Stage');
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, stage) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'CONTACTED')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with an UPPER_SNAKE Stage');
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, stage) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'pitch_meeting')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with another workspace''s Stage');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET stage = 'carrier_pigeon' WHERE id = 'a3110000-0000-4000-8000-000000000002'$q$,
  'invalid_vocabulary_value', 'a Prospect moved to an unknown Stage');
RESET ROLE;

-- Archived: refused on new records and moves, kept on old ones.
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE vocabulary_values SET is_archived = true
WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_stage' AND key = 'contract_sent';
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, stage) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'contract_sent')$q$,
  'invalid_vocabulary_value', 'a new Prospect went in with an archived Stage');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET stage = 'contract_sent' WHERE id = 'a3110000-0000-4000-8000-000000000002'$q$,
  'invalid_vocabulary_value', 'a Prospect moved to an archived Stage');
UPDATE prospects SET notes = 'Still here' WHERE id = 'a3110000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF (SELECT notes FROM prospects WHERE id = 'a3110000-0000-4000-8000-000000000001') IS DISTINCT FROM 'Still here' THEN
    RAISE EXCEPTION 'FAIL: a Prospect in an archived Stage could not save other changes';
  END IF;
END $$;

-- A used Stage is archived, not deleted; an unused one goes.
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
     AND vocabulary = 'prospect_stage' AND key = 'contract_sent'$q$,
  'vocabulary_value_in_use', 'a Stage a Prospect uses was deleted');
DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
  AND vocabulary = 'prospect_stage' AND key = 'follow_up';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
             AND vocabulary = 'prospect_stage' AND key = 'follow_up') THEN
    RAISE EXCEPTION 'FAIL: an unused Stage could not be deleted';
  END IF;
END $$;

-- System Stages can't be archived.
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET is_archived = true WHERE user_id = '11111111-1111-4111-8111-111111111111'
     AND vocabulary = 'prospect_stage' AND key = 'proposal_sent'$q$,
  'not_allowed', 'a system Stage was archived');
RESET ROLE;

-- A Member can't edit Stages.
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET label = 'Fresh' WHERE user_id = '11111111-1111-4111-8111-111111111111'
     AND vocabulary = 'prospect_stage' AND key = 'new'$q$,
  'not_allowed', 'a Member renamed a Stage');
RESET ROLE;

ROLLBACK;
\echo 'prospect_stages: all assertions passed'
