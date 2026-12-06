-- #303 (spec #301, ADR 0014): each workspace's Vocabularies live in
-- vocabulary_values. Every workspace user reads them; only an Owner or Admin
-- writes them (a Member gets not_allowed, a Locked workspace plan_locked).
-- System values can't be archived or deleted, the Internal industry and tier
-- can't be renamed, Key and Anchor never change, and a value a record still
-- uses can't be deleted (vocabulary_value_in_use). Signup seeds the defaults
-- and the migration backfilled every existing workspace.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/vocabularies.test.sql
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

CREATE FUNCTION pg_temp.value_of(p_vocabulary text, p_key text) RETURNS public.vocabulary_values
LANGUAGE sql AS $$
  SELECT * FROM public.vocabulary_values
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = p_vocabulary AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.value_of(text, text) TO authenticated;

-- ── Every workspace has the defaults (signup or backfill) ─────────────────
DO $$
DECLARE v_defaults int; v_short int;
BEGIN
  SELECT count(*) INTO v_defaults FROM public.default_vocabulary_values();
  IF v_defaults < 60 THEN RAISE EXCEPTION 'FAIL: only % default values', v_defaults; END IF;

  SELECT count(*) INTO v_short FROM public.agency_plan p
  -- Custom field options (#321) belong to fields, not to the defaults.
  WHERE (SELECT count(*) FROM public.vocabulary_values v
         WHERE v.user_id = p.user_id AND v.vocabulary <> 'custom_field_option') <> v_defaults;
  IF v_short > 0 THEN RAISE EXCEPTION 'FAIL: % workspaces lack the default Vocabularies', v_short; END IF;
END $$;

-- Today's lists, under snake_case Keys.
DO $$ BEGIN
  IF (SELECT label || '/' || anchor || '/' || is_system FROM pg_temp.value_of('finance_category', 'ad_spend_media_buying'))
     IS DISTINCT FROM 'Ad Spend / Media Buying/expense/false' THEN
    RAISE EXCEPTION 'FAIL: the Ad Spend expense category is not seeded as expected';
  END IF;
  IF (SELECT anchor || '/' || is_system FROM pg_temp.value_of('finance_category', 'other_income')) IS DISTINCT FROM 'income/true'
     OR (SELECT anchor || '/' || is_system FROM pg_temp.value_of('finance_category', 'other_expense')) IS DISTINCT FROM 'expense/true' THEN
    RAISE EXCEPTION 'FAIL: Other is not a System value for both income and expense';
  END IF;
  IF (SELECT label || '/' || color FROM pg_temp.value_of('industry', 'saas')) IS DISTINCT FROM 'SaaS & Tech/blue' THEN
    RAISE EXCEPTION 'FAIL: the SaaS industry is not seeded with its label and colour';
  END IF;
  IF NOT (SELECT is_system FROM pg_temp.value_of('industry', 'internal'))
     OR NOT (SELECT is_system FROM pg_temp.value_of('client_tier', 'internal')) THEN
    RAISE EXCEPTION 'FAIL: the Internal industry and tier are not System values';
  END IF;
  IF NOT (SELECT confidential_by_default FROM pg_temp.value_of('document_category', 'nda'))
     OR (SELECT confidential_by_default FROM pg_temp.value_of('document_category', 'pitch_deck')) THEN
    RAISE EXCEPTION 'FAIL: document categories carry the wrong confidential default';
  END IF;
  IF (SELECT label FROM pg_temp.value_of('deliverable_type', 'reel_short_video')) IS DISTINCT FROM 'Reel / Short-form Video'
     OR (SELECT label FROM pg_temp.value_of('prospect_source', 'google_maps')) IS DISTINCT FROM 'Google Maps'
     OR (SELECT label FROM pg_temp.value_of('client_tier', 'vip')) IS DISTINCT FROM 'VIP' THEN
    RAISE EXCEPTION 'FAIL: Deliverable types, Prospect sources or tiers are not seeded';
  END IF;
  IF (SELECT position FROM pg_temp.value_of('prospect_source', 'manual'))
     >= (SELECT position FROM pg_temp.value_of('prospect_source', 'other')) THEN
    RAISE EXCEPTION 'FAIL: values are not in today''s order';
  END IF;
END $$;

-- Seeding twice changes nothing (the backfill can re-run).
SELECT public.seed_default_vocabularies('11111111-1111-4111-8111-111111111111');
DO $$ BEGIN
  IF (SELECT count(*) FROM public.vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
        AND vocabulary <> 'custom_field_option')
     <> (SELECT count(*) FROM public.default_vocabulary_values()) THEN
    RAISE EXCEPTION 'FAIL: seeding twice duplicated values';
  END IF;
END $$;

-- ── A new signup gets the defaults; an invitee's signup seeds nothing ─────
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data) VALUES
  ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'delivered+outsider@resend.dev', '{}'),
  ('88888888-8888-4888-8888-888888888888', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'delivered+invitee@resend.dev', '{"invite_token":"x"}');
DO $$ BEGIN
  IF (SELECT count(*) FROM public.vocabulary_values WHERE user_id = '99999999-9999-4999-8999-999999999999')
     <> (SELECT count(*) FROM public.default_vocabulary_values()) THEN
    RAISE EXCEPTION 'FAIL: a new workspace was not seeded with the default Vocabularies';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vocabulary_values WHERE user_id = '88888888-8888-4888-8888-888888888888') THEN
    RAISE EXCEPTION 'FAIL: an invitee got Vocabularies of their own';
  END IF;
END $$;

-- ── Shape: names, Keys and Anchors ────────────────────────────────────────
SELECT pg_temp.expect_check(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, key, label) VALUES
     ('11111111-1111-4111-8111-111111111111', 'payment_term', 'net_7', 'Net 7')$q$,
  'a value went into a Vocabulary that does not exist');
SELECT pg_temp.expect_check(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, key, label) VALUES
     ('11111111-1111-4111-8111-111111111111', 'finance_category', 'bank_fees', 'Bank fees')$q$,
  'a finance category went in without an income or expense Anchor');
SELECT pg_temp.expect_check(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, key, label, anchor) VALUES
     ('11111111-1111-4111-8111-111111111111', 'industry', 'pets', 'Pets', 'income')$q$,
  'an industry went in with an Anchor');
SELECT pg_temp.expect_check(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, key, label) VALUES
     ('11111111-1111-4111-8111-111111111111', 'industry', 'Pet Care', 'Pet Care')$q$,
  'a Key that is not snake_case went in');
SELECT pg_temp.expect_check(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, key, label, confidential_by_default) VALUES
     ('11111111-1111-4111-8111-111111111111', 'industry', 'pets', 'Pets', true)$q$,
  'an industry went in confidential by default');

-- ── Owner and Admin edit; a Member is refused ─────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;

-- Adding generates the Key from the Label, de-duplicated, and appends it.
INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor) VALUES
  ('11111111-1111-4111-8111-111111111111', 'finance_category', 'Bank Fees & Charges', 'expense');
INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor) VALUES
  ('11111111-1111-4111-8111-111111111111', 'finance_category', 'Bank fees / charges', 'expense');
DO $$ BEGIN
  IF (SELECT label FROM pg_temp.value_of('finance_category', 'bank_fees_charges')) IS DISTINCT FROM 'Bank Fees & Charges'
     OR (SELECT label FROM pg_temp.value_of('finance_category', 'bank_fees_charges_2')) IS DISTINCT FROM 'Bank fees / charges' THEN
    RAISE EXCEPTION 'FAIL: added values did not get de-duplicated snake_case Keys';
  END IF;
  IF (SELECT position FROM pg_temp.value_of('finance_category', 'bank_fees_charges'))
     <= (SELECT max(position) FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
           AND vocabulary = 'finance_category' AND key NOT LIKE 'bank_fees%') THEN
    RAISE EXCEPTION 'FAIL: an added value was not appended to the end of its Vocabulary';
  END IF;
END $$;

-- Rename, reorder, recolour, toggle the setting, archive, restore.
UPDATE vocabulary_values SET label = 'Media Spend' WHERE id = (pg_temp.value_of('finance_category', 'ad_spend_media_buying')).id;
UPDATE vocabulary_values SET position = 0 WHERE id = (pg_temp.value_of('finance_category', 'ad_spend_media_buying')).id;
UPDATE vocabulary_values SET color = 'green' WHERE id = (pg_temp.value_of('industry', 'saas')).id;
UPDATE vocabulary_values SET confidential_by_default = true WHERE id = (pg_temp.value_of('document_category', 'pitch_deck')).id;
UPDATE vocabulary_values SET is_archived = true WHERE id = (pg_temp.value_of('prospect_source', 'apify')).id;
DO $$ BEGIN
  IF (SELECT label || '/' || position FROM pg_temp.value_of('finance_category', 'ad_spend_media_buying')) IS DISTINCT FROM 'Media Spend/0'
     OR (SELECT color FROM pg_temp.value_of('industry', 'saas')) IS DISTINCT FROM 'green'
     OR NOT (SELECT confidential_by_default FROM pg_temp.value_of('document_category', 'pitch_deck'))
     OR NOT (SELECT is_archived FROM pg_temp.value_of('prospect_source', 'apify')) THEN
    RAISE EXCEPTION 'FAIL: the Owner could not rename, reorder, recolour, set or archive';
  END IF;
END $$;
UPDATE vocabulary_values SET is_archived = false WHERE id = (pg_temp.value_of('prospect_source', 'apify')).id;
DO $$ BEGIN
  IF (SELECT is_archived FROM pg_temp.value_of('prospect_source', 'apify')) THEN
    RAISE EXCEPTION 'FAIL: the Owner could not restore an archived value';
  END IF;
END $$;
SELECT pg_temp.expect_check(
  $q$UPDATE vocabulary_values SET color = 'chartreuse' WHERE id = (pg_temp.value_of('industry', 'saas')).id$q$,
  'a colour outside the badge tone families was stored');

-- An unused value can be deleted.
DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('finance_category', 'bank_fees_charges_2')).id;
DO $$ BEGIN
  IF (pg_temp.value_of('finance_category', 'bank_fees_charges_2')).id IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: the Owner could not delete an unused value';
  END IF;
END $$;
RESET ROLE;

-- The Admin has the same rights.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO vocabulary_values (user_id, vocabulary, label) VALUES
  ('11111111-1111-4111-8111-111111111111', 'client_tier', 'Gold');
UPDATE vocabulary_values SET label = 'Gold partner', color = 'amber' WHERE id = (pg_temp.value_of('client_tier', 'gold')).id;
UPDATE vocabulary_values SET is_archived = true WHERE id = (pg_temp.value_of('client_tier', 'gold')).id;
UPDATE vocabulary_values SET is_archived = false WHERE id = (pg_temp.value_of('client_tier', 'gold')).id;
DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('client_tier', 'gold')).id;
DO $$ BEGIN
  IF (pg_temp.value_of('client_tier', 'gold')).id IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: the Admin could not add, edit and delete a value';
  END IF;
END $$;
RESET ROLE;

-- A Member reads the Vocabularies but can't change them.
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: a Member can''t read the Vocabularies';
  END IF;
  IF EXISTS (SELECT 1 FROM vocabulary_values WHERE user_id = '99999999-9999-4999-8999-999999999999') THEN
    RAISE EXCEPTION 'FAIL: a Member can read another workspace''s Vocabularies';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, label) VALUES ('11111111-1111-4111-8111-111111111111', 'client_tier', 'Gold')$q$,
  'not_allowed', 'a Member added a value');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET label = 'Ads' WHERE id = (pg_temp.value_of('finance_category', 'ad_spend_media_buying')).id$q$,
  'not_allowed', 'a Member renamed a value');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET is_archived = true WHERE id = (pg_temp.value_of('prospect_source', 'apify')).id$q$,
  'not_allowed', 'a Member archived a value');
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('prospect_source', 'apify')).id$q$,
  'not_allowed', 'a Member deleted a value');
RESET ROLE;

-- ── System values, Internal names, Key and Anchor ─────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET is_archived = true WHERE id = (pg_temp.value_of('finance_category', 'other_expense')).id$q$,
  'not_allowed', 'a System value was archived');
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('industry', 'internal')).id$q$,
  'not_allowed', 'a System value was deleted');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET label = 'HQ' WHERE id = (pg_temp.value_of('industry', 'internal')).id$q$,
  'not_allowed', 'the Internal industry was renamed');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET label = 'Us' WHERE id = (pg_temp.value_of('client_tier', 'internal')).id$q$,
  'not_allowed', 'the Internal tier was renamed');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET key = 'media' WHERE id = (pg_temp.value_of('finance_category', 'ad_spend_media_buying')).id$q$,
  'not_allowed', 'a Key was changed');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET anchor = 'income' WHERE id = (pg_temp.value_of('finance_category', 'ad_spend_media_buying')).id$q$,
  'not_allowed', 'an Anchor was changed');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET is_system = false WHERE id = (pg_temp.value_of('industry', 'internal')).id$q$,
  'not_allowed', 'a System value was made ordinary');
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, label, is_system) VALUES ('11111111-1111-4111-8111-111111111111', 'industry', 'Pets', true)$q$,
  'not_allowed', 'a workspace user added a System value');

-- The Other finance categories are System but can still be renamed.
UPDATE vocabulary_values SET label = 'Miscellaneous' WHERE id = (pg_temp.value_of('finance_category', 'other_expense')).id;
DO $$ BEGIN
  IF (SELECT label FROM pg_temp.value_of('finance_category', 'other_expense')) IS DISTINCT FROM 'Miscellaneous' THEN
    RAISE EXCEPTION 'FAIL: the Other expense category could not be renamed';
  END IF;
END $$;
RESET ROLE;

-- ── A value a record uses can be archived, not deleted ────────────────────
-- Each ticket that moves a record column to Keys registers it in
-- vocabulary_references; a stand-in table registers here.
CREATE TABLE public.vocab_test_records (id serial PRIMARY KEY, user_id uuid NOT NULL, source text);
GRANT SELECT ON public.vocab_test_records TO authenticated;
INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column)
VALUES ('prospect_source', 'public.vocab_test_records', 'source');
INSERT INTO public.vocab_test_records (user_id, source) VALUES
  ('11111111-1111-4111-8111-111111111111', 'linkedin'),
  ('99999999-9999-4999-8999-999999999999', 'instagram');

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_usage('11111111-1111-4111-8111-111111111111')
                 WHERE vocabulary = 'prospect_source' AND key = 'linkedin')
     OR EXISTS (SELECT 1 FROM public.vocabulary_usage('11111111-1111-4111-8111-111111111111')
                WHERE key = 'instagram') THEN
    RAISE EXCEPTION 'FAIL: vocabulary_usage does not list exactly the workspace''s used Keys';
  END IF;
END $$;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('prospect_source', 'linkedin')).id$q$,
  'vocabulary_value_in_use', 'a value a record uses was deleted');
UPDATE vocabulary_values SET is_archived = true WHERE id = (pg_temp.value_of('prospect_source', 'linkedin')).id;
-- Another workspace using the same Key doesn't hold this one back.
DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('prospect_source', 'instagram')).id;
DO $$ BEGIN
  IF NOT (SELECT is_archived FROM pg_temp.value_of('prospect_source', 'linkedin'))
     OR (pg_temp.value_of('prospect_source', 'instagram')).id IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: archive of a used value, or delete of a value used only elsewhere, failed';
  END IF;
END $$;
-- The Lists tab asks which Keys are in use, for its own workspace only.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_vocabulary_usage() WHERE vocabulary = 'prospect_source' AND key = 'linkedin')
     OR EXISTS (SELECT 1 FROM public.get_vocabulary_usage() WHERE key = 'instagram') THEN
    RAISE EXCEPTION 'FAIL: get_vocabulary_usage does not answer for the caller''s workspace';
  END IF;
END $$;
RESET ROLE;

-- ── A Locked workspace can't write ────────────────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO vocabulary_values (user_id, vocabulary, label) VALUES ('11111111-1111-4111-8111-111111111111', 'client_tier', 'Gold')$q$,
  'plan_locked', 'a Locked workspace added a value');
SELECT pg_temp.expect_key(
  $q$UPDATE vocabulary_values SET label = 'Ads' WHERE id = (pg_temp.value_of('finance_category', 'ad_spend_media_buying')).id$q$,
  'plan_locked', 'a Locked workspace renamed a value');
RESET ROLE;
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('prospect_source', 'apify')).id$q$,
  'plan_locked', 'a Member of a Locked workspace got past the lock');
RESET ROLE;

-- ── Purging a workspace removes its values, System ones included ──────────
-- delete-workspace runs with no signed-in caller (service role, cron).
SELECT set_config('request.jwt.claims', '', true);
DELETE FROM public.vocabulary_values WHERE user_id = '99999999-9999-4999-8999-999999999999';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.vocabulary_values WHERE user_id = '99999999-9999-4999-8999-999999999999') THEN
    RAISE EXCEPTION 'FAIL: a purged workspace kept its Vocabularies';
  END IF;
END $$;

-- ── Every column default is a System value, so it can't be archived away ──
DO $$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(d.vocabulary || '.' || d.key, ', ') INTO v_missing
  FROM (VALUES ('finance_category', 'other_income'), ('finance_category', 'other_expense'),
               ('document_category', 'other'), ('industry', 'other'),
               ('client_tier', 'basic'), ('prospect_source', 'manual')) AS d(vocabulary, key)
  WHERE NOT EXISTS (SELECT 1 FROM public.default_vocabulary_values() v
                    WHERE v.vocabulary = d.vocabulary AND v.key = d.key AND v.is_system);
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: column defaults that are not System values: %', v_missing;
  END IF;
END $$;

ROLLBACK;
\echo 'vocabularies: all assertions passed'
