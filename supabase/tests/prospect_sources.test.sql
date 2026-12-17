-- #308 (spec #301, ADR 0014): a Prospect's source is a Key of its
-- workspace's prospect_source Vocabulary. A trigger refuses an unknown Key, a
-- Key that exists only in another workspace, and an archived Key on a new
-- Prospect or a change of source; a Prospect that already holds an archived
-- source still saves other changes. prospects.source is registered in
-- vocabulary_references, so a source a Prospect uses can't be deleted.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/prospect_sources.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222… (Prospects are Owner/Admin).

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

-- A second workspace with a source of its own.
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data) VALUES
  ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'delivered+outsider@resend.dev', '{}');
SELECT set_config('request.jwt.claims', '', true);
INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label)
VALUES ('99999999-9999-4999-8999-999999999999', 'prospect_source', 'trade_show', 'Trade show');

-- ── The column is registered ──────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE table_name = 'public.prospects'::regclass AND key_column = 'source'
                   AND vocabulary = 'prospect_source') THEN
    RAISE EXCEPTION 'FAIL: prospects.source is not registered in vocabulary_references';
  END IF;
END $$;

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;

-- ── A workspace source goes in; the default is manual ─────────────────────
INSERT INTO prospects (id, user_id, business_name, source) VALUES
  ('a3080000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'LinkedIn lead', 'linkedin');
INSERT INTO prospects (id, user_id, business_name) VALUES
  ('a3080000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Plain lead');
DO $$ BEGIN
  IF (SELECT source FROM prospects WHERE id = 'a3080000-0000-4000-8000-000000000002') IS DISTINCT FROM 'manual' THEN
    RAISE EXCEPTION 'FAIL: a Prospect without a source did not default to manual';
  END IF;
END $$;

-- ── Unknown and foreign Keys are refused ──────────────────────────────────
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, source) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'carrier_pigeon')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with an unknown source');
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, source) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'Manual Entry')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with a source Label instead of its Key');
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, source) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'trade_show')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with another workspace''s source');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET source = 'carrier_pigeon' WHERE id = 'a3080000-0000-4000-8000-000000000002'$q$,
  'invalid_vocabulary_value', 'a Prospect''s source changed to an unknown Key');
-- An import is one insert of many rows: one unknown source refuses the lot.
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, source) VALUES
     ('11111111-1111-4111-8111-111111111111', 'A', 'apollo'),
     ('11111111-1111-4111-8111-111111111111', 'B', 'carrier_pigeon')$q$,
  'invalid_vocabulary_value', 'an import with an unknown source went in');
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM prospects WHERE business_name = 'A' AND source = 'apollo') THEN
    RAISE EXCEPTION 'FAIL: part of a refused import was kept';
  END IF;
END $$;
RESET ROLE;

-- A workspace-added source works.
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
INSERT INTO vocabulary_values (user_id, vocabulary, label)
VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_source', 'Events');
INSERT INTO prospects (user_id, business_name, source) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Event lead', 'events');

-- ── Archived: refused on new records and changes, kept on old ones ────────
UPDATE vocabulary_values SET is_archived = true
WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_source' AND key = 'linkedin';
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, source) VALUES ('11111111-1111-4111-8111-111111111111', 'X', 'linkedin')$q$,
  'invalid_vocabulary_value', 'a new Prospect went in with an archived source');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET source = 'linkedin' WHERE id = 'a3080000-0000-4000-8000-000000000002'$q$,
  'invalid_vocabulary_value', 'a Prospect''s source changed to an archived Key');
UPDATE prospects SET notes = 'Still here', source = 'linkedin' WHERE id = 'a3080000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF (SELECT notes FROM prospects WHERE id = 'a3080000-0000-4000-8000-000000000001') IS DISTINCT FROM 'Still here' THEN
    RAISE EXCEPTION 'FAIL: a Prospect holding an archived source could not save other changes';
  END IF;
END $$;

-- ── A used source can be archived, not deleted ────────────────────────────
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
     AND vocabulary = 'prospect_source' AND key = 'linkedin'$q$,
  'vocabulary_value_in_use', 'a source a Prospect uses was deleted');
DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
  AND vocabulary = 'prospect_source' AND key = 'apify';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
             AND vocabulary = 'prospect_source' AND key = 'apify') THEN
    RAISE EXCEPTION 'FAIL: an unused source could not be deleted';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
\echo 'prospect_sources: all assertions passed'
