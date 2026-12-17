-- #307 (spec #301, ADR 0014): industries (Clients and Prospects, one list) and
-- Client tiers come from the workspace's `industry` and `client_tier`
-- Vocabularies. clients.industry, prospects.industry and clients.tier store
-- Keys checked by triggers: an unknown Key, another workspace's Key or a newly
-- archived Key is refused (invalid_vocabulary_value); a record keeping an
-- archived Key still saves other changes. Only the Internal client holds the
-- Internal industry and tier (not_allowed). The client_tier enum is gone,
-- get_clients_with_pipeline filters by Keys, and a used value can't be
-- deleted. The migration's rewrite keeps legacy values as workspace values.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/industries_tiers.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…;
-- Clients Acme Coffee (c111…, pro, food), Brightline Fitness (c222…, basic,
-- health), Harbor Dental (c333…, vip, health, PAUSED), Internal (c000…).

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

CREATE FUNCTION pg_temp.value_of(p_vocabulary text, p_key text) RETURNS public.vocabulary_values
LANGUAGE sql AS $$
  SELECT * FROM public.vocabulary_values
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = p_vocabulary AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.value_of(text, text) TO authenticated;

-- ── The enum is gone; the seeded records hold Keys ────────────────────────
DO $$ BEGIN
  IF to_regtype('public.client_tier') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: the client_tier enum still exists';
  END IF;
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'tier') <> 'text' THEN
    RAISE EXCEPTION 'FAIL: clients.tier is not text';
  END IF;
  IF (SELECT tier || '/' || industry FROM clients WHERE id = 'c1111111-1111-4111-8111-111111111111')
     IS DISTINCT FROM 'pro/food' THEN
    RAISE EXCEPTION 'FAIL: the seeded Client does not hold tier and industry Keys';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE table_name = 'public.clients'::regclass AND key_column = 'industry' AND vocabulary = 'industry')
     OR NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE table_name = 'public.clients'::regclass AND key_column = 'tier' AND vocabulary = 'client_tier')
     OR NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE table_name = 'public.prospects'::regclass AND key_column = 'industry' AND vocabulary = 'industry') THEN
    RAISE EXCEPTION 'FAIL: the industry and tier columns are not registered in vocabulary_references';
  END IF;
END $$;

-- ── The legacy rewrite: today's values, labels and unknown text ───────────
DO $$ BEGIN
  IF public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'SaaS') <> 'saas'
     OR public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'E-Commerce') <> 'e_commerce'
     OR public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'Real Estate') <> 'real_estate'
     OR public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'Food & Beverage') <> 'food'
     OR public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'Internal') <> 'internal'
     OR public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', '  ') IS NOT NULL
     OR public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: today''s industry values and labels do not map to their Keys';
  END IF;
  IF public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'Healthcare') <> 'healthcare'
     OR (SELECT label || '/' || is_archived FROM pg_temp.value_of('industry', 'healthcare')) IS DISTINCT FROM 'Healthcare/false' THEN
    RAISE EXCEPTION 'FAIL: an unknown legacy industry was not kept as a workspace value';
  END IF;
  -- Mapping it again reuses the value.
  IF public.industry_key_from_legacy('11111111-1111-4111-8111-111111111111', 'Healthcare') <> 'healthcare'
     OR (SELECT count(*) FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
           AND vocabulary = 'industry' AND key LIKE 'healthcare%') <> 1 THEN
    RAISE EXCEPTION 'FAIL: mapping a legacy industry twice added it twice';
  END IF;
END $$;
DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('industry', 'healthcare')).id;

-- A second workspace with a value of its own.
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data) VALUES
  ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'delivered+outsider@resend.dev', '{}');
INSERT INTO vocabulary_values (user_id, vocabulary, key, label) VALUES
  ('99999999-9999-4999-8999-999999999999', 'industry', 'pets', 'Pets'),
  ('99999999-9999-4999-8999-999999999999', 'client_tier', 'gold', 'Gold');

-- ── Clients: unknown, foreign, archived Keys ──────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;

SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email, industry)
     VALUES ('Nope', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'delivered+nope@resend.dev', 'Food & Beverage')$q$,
  'invalid_vocabulary_value', 'a Client went in with an unknown industry');
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email, industry)
     VALUES ('Nope', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'delivered+nope@resend.dev', 'pets')$q$,
  'invalid_vocabulary_value', 'a Client went in with another workspace''s industry');
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email, tier)
     VALUES ('Nope', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'delivered+nope@resend.dev', 'gold')$q$,
  'invalid_vocabulary_value', 'a Client went in with another workspace''s tier');
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email, tier)
     VALUES ('Nope', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'delivered+nope@resend.dev', 'PRO')$q$,
  'invalid_vocabulary_value', 'a Client went in with the old enum tier');
SELECT pg_temp.expect_key(
  $q$UPDATE clients SET tier = 'platinum' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_vocabulary_value', 'a Client moved to an unknown tier');

-- A value the workspace adds is accepted at once.
INSERT INTO vocabulary_values (user_id, vocabulary, label, color) VALUES
  ('11111111-1111-4111-8111-111111111111', 'client_tier', 'Gold', 'amber'),
  ('11111111-1111-4111-8111-111111111111', 'industry', 'Dental', 'teal');
INSERT INTO clients (id, name, status, user_id, email, tier, industry)
VALUES ('c4444444-4444-4444-8444-444444444444', 'Gold Dental', 'ACTIVE',
        '11111111-1111-4111-8111-111111111111', 'delivered+gold@resend.dev', 'gold', 'dental');
-- With no tier, a Client starts Basic.
INSERT INTO clients (id, name, status, user_id, email)
VALUES ('c5555555-5555-4555-8555-555555555555', 'Plain', 'ACTIVE',
        '11111111-1111-4111-8111-111111111111', 'delivered+plain@resend.dev');
DO $$ BEGIN
  IF (SELECT tier FROM clients WHERE id = 'c5555555-5555-4555-8555-555555555555') <> 'basic' THEN
    RAISE EXCEPTION 'FAIL: a Client without a tier did not start as basic';
  END IF;
END $$;

-- Archiving: old records keep the Key and still save; new picks are refused.
UPDATE vocabulary_values SET is_archived = true
WHERE id IN ((pg_temp.value_of('industry', 'food')).id, (pg_temp.value_of('client_tier', 'pro')).id);
UPDATE clients SET name = 'Acme Coffee Co' WHERE id = 'c1111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF (SELECT name || '/' || tier || '/' || industry FROM clients WHERE id = 'c1111111-1111-4111-8111-111111111111')
     IS DISTINCT FROM 'Acme Coffee Co/pro/food' THEN
    RAISE EXCEPTION 'FAIL: a Client with archived Keys could not save another change';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$UPDATE clients SET industry = 'food' WHERE id = 'c2222222-2222-4222-8222-222222222222'$q$,
  'invalid_vocabulary_value', 'a Client moved to an archived industry');
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email, tier)
     VALUES ('Nope', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'delivered+nope@resend.dev', 'pro')$q$,
  'invalid_vocabulary_value', 'a new Client took an archived tier');

-- ── Only the Internal client is Internal ──────────────────────────────────
SELECT pg_temp.expect_key(
  $q$UPDATE clients SET industry = 'internal' WHERE id = 'c2222222-2222-4222-8222-222222222222'$q$,
  'not_allowed', 'a real Client took the Internal industry');
SELECT pg_temp.expect_key(
  $q$UPDATE clients SET tier = 'internal' WHERE id = 'c2222222-2222-4222-8222-222222222222'$q$,
  'not_allowed', 'a real Client took the Internal tier');
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email, tier, industry)
     VALUES ('Nope', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'delivered+nope@resend.dev', 'internal', 'internal')$q$,
  'not_allowed', 'a new real Client went in as Internal');
UPDATE clients SET industry = 'internal', tier = 'internal' WHERE id = 'c0000000-0000-4000-8000-000000000000';
DO $$ BEGIN
  IF (SELECT tier || '/' || industry FROM clients WHERE id = 'c0000000-0000-4000-8000-000000000000')
     IS DISTINCT FROM 'internal/internal' THEN
    RAISE EXCEPTION 'FAIL: the Internal client could not hold the Internal industry and tier';
  END IF;
END $$;

-- ── Prospects share the industry list ─────────────────────────────────────
INSERT INTO prospects (id, user_id, business_name, industry)
VALUES ('f7000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Lead', 'dental');
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, industry) VALUES ('11111111-1111-4111-8111-111111111111', 'Lead 2', 'Beauty')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with an unknown industry');
SELECT pg_temp.expect_key(
  $q$INSERT INTO prospects (user_id, business_name, industry) VALUES ('11111111-1111-4111-8111-111111111111', 'Lead 2', 'pets')$q$,
  'invalid_vocabulary_value', 'a Prospect went in with another workspace''s industry');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET industry = 'food' WHERE id = 'f7000000-0000-4000-8000-000000000001'$q$,
  'invalid_vocabulary_value', 'a Prospect moved to an archived industry');
SELECT pg_temp.expect_key(
  $q$UPDATE prospects SET industry = 'internal' WHERE id = 'f7000000-0000-4000-8000-000000000001'$q$,
  'not_allowed', 'a Prospect took the Internal industry');

-- ── Used values can't be deleted ──────────────────────────────────────────
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('client_tier', 'gold')).id$q$,
  'vocabulary_value_in_use', 'a tier a Client uses was deleted');
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('industry', 'health')).id$q$,
  'vocabulary_value_in_use', 'an industry a Client uses was deleted');
DELETE FROM clients WHERE id = 'c4444444-4444-4444-8444-444444444444';
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('industry', 'dental')).id$q$,
  'vocabulary_value_in_use', 'an industry a Prospect uses was deleted');
DELETE FROM vocabulary_values WHERE id = (pg_temp.value_of('client_tier', 'gold')).id;

-- ── The Clients list filters by Keys ──────────────────────────────────────
DO $$
DECLARE v jsonb;
BEGIN
  v := public.get_clients_with_pipeline(p_industry := 'health', p_status := 'all');
  IF (SELECT array_agg(c->>'name' ORDER BY c->>'name') FROM jsonb_array_elements(v->'clients') c)
     IS DISTINCT FROM ARRAY['Brightline Fitness', 'Harbor Dental'] THEN
    RAISE EXCEPTION 'FAIL: the industry filter returned %', v->'clients';
  END IF;
  v := public.get_clients_with_pipeline(p_tier := 'vip', p_status := 'all');
  IF (SELECT array_agg(c->>'name') FROM jsonb_array_elements(v->'clients') c)
     IS DISTINCT FROM ARRAY['Harbor Dental'] THEN
    RAISE EXCEPTION 'FAIL: the tier filter returned %', v->'clients';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
\echo 'industries_tiers: all assertions passed'
