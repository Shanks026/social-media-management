-- #320 (spec #317, ADR 0014): Custom field values on Clients. A Client holds
-- its values in custom_fields, an object from field Key to value. The
-- database checks every changed value: the Key must be an active field of the
-- Client's workspace for Clients (invalid_vocabulary_value), the value must
-- have its type's shape (invalid_custom_field_value), and the workspace's Plan
-- must include Custom fields (plan_feature:custom_fields). Empty values are
-- never stored. set_custom_field changes one Key at a time as the caller, so
-- the Client's own rule decides who may fill it (Owner/Admin). A field a
-- Client holds can't be deleted (custom_field_in_use), only archived.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/custom_field_values.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…,
-- Client Acme Coffee c1111111….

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

-- Start from no fields (a developer may have made some locally).
UPDATE clients SET custom_fields = '{}' WHERE user_id = '11111111-1111-4111-8111-111111111111' AND custom_fields <> '{}';
DELETE FROM custom_field_definitions WHERE user_id = '11111111-1111-4111-8111-111111111111';

CREATE FUNCTION pg_temp.acme() RETURNS jsonb LANGUAGE sql AS $$
  SELECT custom_fields FROM public.clients WHERE id = 'c1111111-1111-4111-8111-111111111111';
$$;
GRANT EXECUTE ON FUNCTION pg_temp.acme() TO authenticated;

-- Fields of every type the Clients have, one archived; one Prospect field.
INSERT INTO custom_field_definitions (user_id, record_type, key, label, type) VALUES
  ('11111111-1111-4111-8111-111111111111', 'client', 'brand_voice', 'Brand voice', 'text'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'notes', 'Notes', 'long_text'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'posts_per_month', 'Posts per month', 'number'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'contract_value', 'Contract value', 'money'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'renewal_date', 'Renewal date', 'date'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'brand_kit', 'Brand kit', 'checkbox'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'guidelines', 'Guidelines', 'url'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'old_id', 'Old id', 'text'),
  ('11111111-1111-4111-8111-111111111111', 'prospect', 'budget', 'Budget', 'money');

-- ── Valid values of every type, as the Owner ──────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE clients SET custom_fields = jsonb_build_object(
  'brand_voice', 'Warm', 'notes', repeat('n', 5000), 'posts_per_month', 12, 'contract_value', 1250000.50,
  'renewal_date', '2027-03-31', 'brand_kit', true, 'guidelines', 'https://brand.example.com/kit',
  'old_id', 'CRM-42')
WHERE id = 'c1111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF pg_temp.acme() ->> 'brand_voice' <> 'Warm' OR (pg_temp.acme() ->> 'posts_per_month')::int <> 12 THEN
    RAISE EXCEPTION 'FAIL: valid values were not stored';
  END IF;
END $$;

-- Empty values are not stored.
UPDATE clients SET custom_fields = custom_fields || '{"brand_kit": false, "brand_voice": "", "guidelines": null}'
WHERE id = 'c1111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF pg_temp.acme() ?| ARRAY['brand_kit', 'brand_voice', 'guidelines'] THEN
    RAISE EXCEPTION 'FAIL: empty values were stored: %', pg_temp.acme();
  END IF;
END $$;

-- ── Wrong shapes ──────────────────────────────────────────────────────────
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"posts_per_month": "twelve"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'text was stored in a number field');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"contract_value": "1000"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'a string was stored in a money field');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"renewal_date": "31/03/2027"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'a date of the wrong format was stored');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"renewal_date": "2027-02-30"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'an impossible date was stored');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"brand_kit": "yes"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'a checkbox held a string');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"guidelines": "brand.example.com"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'a URL without http(s) was stored');
SELECT pg_temp.expect_key(format($q$UPDATE clients SET custom_fields = custom_fields || jsonb_build_object('brand_voice', %L) WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$, repeat('x', 501)),
  'invalid_custom_field_value', 'text over 500 characters was stored');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = '["not", "an", "object"]' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_custom_field_value', 'custom_fields was not an object');

-- ── Unknown Keys ──────────────────────────────────────────────────────────
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"no_such_field": "x"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_vocabulary_value', 'a Key without a field was stored');
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"budget": 100}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_vocabulary_value', 'a Prospect field was stored on a Client');
RESET ROLE;

-- An archived field: its untouched value saves with other edits; a new value is refused.
UPDATE custom_field_definitions SET is_archived = true WHERE key = 'old_id';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE clients SET description = 'Coffee roasters' WHERE id = 'c1111111-1111-4111-8111-111111111111';
UPDATE clients SET custom_fields = custom_fields || '{"brand_voice": "Bold"}' WHERE id = 'c1111111-1111-4111-8111-111111111111';
SELECT pg_temp.expect_key($q$UPDATE clients SET custom_fields = custom_fields || '{"old_id": "CRM-43"}' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'invalid_vocabulary_value', 'an archived field took a new value');

-- ── set_custom_field: one Key at a time ───────────────────────────────────
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'posts_per_month', '20');
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_kit', 'true');
DO $$ BEGIN
  IF (pg_temp.acme() ->> 'posts_per_month')::int <> 20 OR pg_temp.acme() -> 'brand_kit' <> 'true'
     OR pg_temp.acme() ->> 'brand_voice' <> 'Bold' THEN
    RAISE EXCEPTION 'FAIL: set_custom_field did not keep the other values: %', pg_temp.acme();
  END IF;
END $$;
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_kit', NULL);
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '""');
DO $$ BEGIN
  IF pg_temp.acme() ?| ARRAY['brand_kit', 'brand_voice'] THEN
    RAISE EXCEPTION 'FAIL: clearing a value through set_custom_field left it stored';
  END IF;
END $$;
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'posts_per_month', '"many"')$q$,
  'invalid_custom_field_value', 'set_custom_field stored a wrong shape');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('campaign', 'c1111111-1111-4111-8111-111111111111', 'x', '1')$q$,
  'not_allowed', 'set_custom_field took a record type without Custom fields');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', '00000000-0000-4000-8000-000000000000', 'posts_per_month', '1')$q$,
  'not_allowed', 'set_custom_field said nothing about a Client it could not change');
RESET ROLE;

-- The Admin fills Client fields; a Member can't.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"Playful"');
RESET ROLE;
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', '"Formal"')$q$,
  'not_allowed', 'a Member filled a Client field');
RESET ROLE;

-- ── Usage and delete ──────────────────────────────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT records FROM public.get_custom_field_usage() u JOIN custom_field_definitions f ON f.id = u.field_id
      WHERE f.key = 'brand_voice' AND f.record_type = 'client') <> 1 THEN
    RAISE EXCEPTION 'FAIL: get_custom_field_usage did not count the Client holding brand_voice';
  END IF;
  IF EXISTS (SELECT 1 FROM public.get_custom_field_usage() u JOIN custom_field_definitions f ON f.id = u.field_id
             WHERE f.key = 'guidelines') THEN
    RAISE EXCEPTION 'FAIL: a field no Client holds was counted';
  END IF;
END $$;
SELECT pg_temp.expect_key($q$DELETE FROM custom_field_definitions WHERE key = 'brand_voice' AND record_type = 'client'$q$,
  'custom_field_in_use', 'a field a Client holds was deleted');
SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'brand_voice', NULL);
DELETE FROM custom_field_definitions WHERE key = 'brand_voice' AND record_type = 'client';
RESET ROLE;

-- ── Without the Plan flag ─────────────────────────────────────────────────
UPDATE agency_plan SET custom_fields = false WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('client', 'c1111111-1111-4111-8111-111111111111', 'posts_per_month', '3')$q$,
  'plan_feature:custom_fields', 'a value changed without the Plan flag');
-- Other edits still save, and values stay readable.
UPDATE clients SET description = 'Still editable' WHERE id = 'c1111111-1111-4111-8111-111111111111';
DO $$ BEGIN
  IF (pg_temp.acme() ->> 'posts_per_month')::int <> 20 THEN
    RAISE EXCEPTION 'FAIL: values stopped being readable without the Plan flag';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
