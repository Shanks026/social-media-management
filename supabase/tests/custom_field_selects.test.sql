-- #321 (spec #317, ADR 0014): single and multi select Custom fields. Their
-- options are Vocabulary values of the custom_field_option Vocabulary, each
-- tied to its field (custom_field_id): Keys from Labels, unique in the workspace,
-- colours, positions, archive. Options exist only on select fields, Owner/Admin
-- write them on a Plan with Custom fields, and one a record holds is archived,
-- not deleted (vocabulary_value_in_use). A single select holds an option Key,
-- a multi select a non-empty array of distinct option Keys; an unknown or
-- newly picked archived option is refused (invalid_vocabulary_value).
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/custom_field_selects.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, member 3333…, Client Acme Coffee c1111111….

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

CREATE FUNCTION pg_temp.field_id(p_key text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.custom_field_definitions
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND record_type = 'client' AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.field_id(text) TO authenticated;

CREATE FUNCTION pg_temp.option(p_field text, p_key text) RETURNS public.vocabulary_values LANGUAGE sql AS $$
  SELECT * FROM public.vocabulary_values
  WHERE custom_field_id = pg_temp.field_id(p_field) AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.option(text, text) TO authenticated;

-- Start from no fields (a developer may have made some locally).
UPDATE clients SET custom_fields = '{}' WHERE user_id = '11111111-1111-4111-8111-111111111111' AND custom_fields <> '{}';
DELETE FROM custom_field_definitions WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- ── Options belong to select fields ───────────────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
INSERT INTO custom_field_definitions (user_id, record_type, key, label, type) VALUES
  ('11111111-1111-4111-8111-111111111111', 'client', 'brand_voice', 'Brand voice', 'single_select'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'channels', 'Channels', 'multi_select'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'notes', 'Notes', 'text');

INSERT INTO vocabulary_values (user_id, vocabulary, custom_field_id, label, color) VALUES
  ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('brand_voice'), 'Warm', 'amber'),
  ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('brand_voice'), 'Bold', 'orange'),
  ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('brand_voice'), 'Formal', 'slate'),
  ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('channels'), 'Organic', 'green'),
  ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('channels'), 'Paid ads', 'blue'),
  -- The same Label on another field gets its own Key.
  ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('channels'), 'Bold', 'red');
DO $$ BEGIN
  IF (pg_temp.option('brand_voice', 'warm')).label IS DISTINCT FROM 'Warm'
     OR (pg_temp.option('channels', 'paid_ads')).key IS NULL
     OR (pg_temp.option('channels', 'bold_2')).color IS DISTINCT FROM 'red' THEN
    RAISE EXCEPTION 'FAIL: options did not get Keys from their Labels';
  END IF;
  IF (pg_temp.option('brand_voice', 'warm')).position >= (pg_temp.option('brand_voice', 'bold')).position
     OR (pg_temp.option('channels', 'organic')).position <> 0 THEN
    RAISE EXCEPTION 'FAIL: options were not placed at the end of their own field';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, custom_field_id, label) VALUES ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('notes'), 'X')$q$,
  'not_allowed', 'an option was added to a text field');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET custom_field_id = pg_temp.field_id('channels') WHERE id = (pg_temp.option('brand_voice', 'formal')).id$q$,
  'not_allowed', 'an option moved to another field');
RESET ROLE;

-- Other Vocabularies have no field, and Keys stay unique per workspace.
DO $$ BEGIN
  BEGIN
    INSERT INTO vocabulary_values (user_id, vocabulary, key, label)
    VALUES ('11111111-1111-4111-8111-111111111111', 'industry', 'saas', 'Duplicate');
    RAISE EXCEPTION 'FAIL: a duplicate industry Key went in';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO vocabulary_values (user_id, vocabulary, custom_field_id, label)
    VALUES ('11111111-1111-4111-8111-111111111111', 'industry', pg_temp.field_id('brand_voice'), 'Pets');
    RAISE EXCEPTION 'FAIL: an industry was tied to a field';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- A Member can't write options.
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, custom_field_id, label) VALUES ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('brand_voice'), 'Shy')$q$,
  'not_allowed', 'a Member added an option');
RESET ROLE;

-- ── Values ────────────────────────────────────────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"warm"');
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["organic", "paid_ads"]');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"shy"')$q$,
  'invalid_vocabulary_value', 'an unknown option was picked');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"organic"')$q$,
  'invalid_vocabulary_value', 'another field''s option was picked');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '["warm"]')$q$,
  'invalid_custom_field_value', 'a single select held an array');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '"organic"')$q$,
  'invalid_custom_field_value', 'a multi select held a string');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["organic", "organic"]')$q$,
  'invalid_custom_field_value', 'a multi select held a Key twice');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["organic", "bogus"]')$q$,
  'invalid_vocabulary_value', 'a multi select held an unknown option');
RESET ROLE;

-- Archived options: kept where held, refused when newly picked.
UPDATE vocabulary_values SET is_archived = true
WHERE id IN ((pg_temp.option('brand_voice', 'warm')).id, (pg_temp.option('channels', 'organic')).id);
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE clients SET description = 'Still saves' WHERE id = 'c1111111-1111-4111-8111-111111111111';
-- Adding an option to a multi select keeps the archived one already there.
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["organic", "paid_ads", "bold_2"]');
-- Writing the same archived option again changes nothing and saves.
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"warm"');
-- Picking it anew is refused.
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', NULL);
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"warm"')$q$,
  'invalid_vocabulary_value', 'an archived option was newly picked');
-- A multi select may reorder or drop an archived option it holds, not take it back.
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["paid_ads", "organic", "bold_2"]');
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["paid_ads", "bold_2"]');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'channels', '["paid_ads", "bold_2", "organic"]')$q$,
  'invalid_vocabulary_value', 'an archived option was put back into a multi select after leaving it');

-- ── Options a record holds are archived, not deleted ──────────────────────
SELECT pg_temp.expect_key($q$DELETE FROM vocabulary_values WHERE id = (pg_temp.option('channels', 'paid_ads')).id$q$,
  'vocabulary_value_in_use', 'an option a Client holds was deleted');
DELETE FROM vocabulary_values WHERE id = (pg_temp.option('brand_voice', 'formal')).id;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_custom_field_option_usage()
                 WHERE field_id = pg_temp.field_id('channels') AND key = 'paid_ads')
     OR EXISTS (SELECT 1 FROM public.get_custom_field_option_usage() WHERE key = 'bold' AND field_id = pg_temp.field_id('brand_voice')) THEN
    RAISE EXCEPTION 'FAIL: get_custom_field_option_usage did not answer which options records hold';
  END IF;
END $$;
RESET ROLE;

-- ── Without the Plan flag ─────────────────────────────────────────────────
UPDATE agency_plan SET custom_fields = false WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, custom_field_id, label) VALUES ('11111111-1111-4111-8111-111111111111', 'custom_field_option', pg_temp.field_id('brand_voice'), 'Shy')$q$,
  'plan_feature:custom_fields', 'an option was added without the Plan flag');
-- Other Vocabularies stay on every Plan.
INSERT INTO vocabulary_values (user_id, vocabulary, label) VALUES ('11111111-1111-4111-8111-111111111111', 'prospect_source', 'Events');
RESET ROLE;

ROLLBACK;
