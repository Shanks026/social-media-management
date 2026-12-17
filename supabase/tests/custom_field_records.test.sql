-- #322 (spec #317, ADR 0014): Custom field values on Prospects and
-- Deliverables. Prospects and Deliverables (posts, the parent row, not the
-- Version) hold custom_fields with the same checks as Clients, for their own
-- record type. set_custom_field follows each record's own rule: Prospects are
-- Owner/Admin (their RLS), any workspace user may update a Deliverable. A
-- Deliverable's values survive a revision. Public links never return Custom
-- fields.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/custom_field_records.test.sql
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

-- Start from no fields (a developer may have made some locally).
UPDATE clients SET custom_fields = '{}' WHERE user_id = '11111111-1111-4111-8111-111111111111' AND custom_fields <> '{}';
DELETE FROM custom_field_definitions WHERE user_id = '11111111-1111-4111-8111-111111111111';

INSERT INTO custom_field_definitions (user_id, record_type, key, label, type) VALUES
  ('11111111-1111-4111-8111-111111111111', 'prospect', 'budget', 'Budget', 'money'),
  ('11111111-1111-4111-8111-111111111111', 'deliverable', 'brief', 'Brief', 'url'),
  ('11111111-1111-4111-8111-111111111111', 'deliverable', 'pillar', 'Pillar', 'single_select'),
  ('11111111-1111-4111-8111-111111111111', 'client', 'contract_value', 'Contract value', 'money');
INSERT INTO vocabulary_values (user_id, vocabulary, custom_field_id, label)
SELECT '11111111-1111-4111-8111-111111111111', 'custom_field_option', id, 'Educate'
FROM custom_field_definitions WHERE key = 'pillar';

INSERT INTO prospects (id, user_id, business_name)
VALUES ('aa322000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Bloom Bakery');

-- A seeded Deliverable whose current Version needs revision.
CREATE TEMP TABLE subject AS
SELECT p.id AS post_id, p.current_version_id AS version_id
FROM posts p JOIN clients c ON c.id = p.client_id JOIN post_versions pv ON pv.id = p.current_version_id
WHERE c.user_id = '11111111-1111-4111-8111-111111111111' AND pv.status = 'NEEDS_REVISION'
ORDER BY p.created_at LIMIT 1;
GRANT SELECT ON subject TO authenticated;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM subject) THEN RAISE EXCEPTION 'FAIL: the seed has no Deliverable needing revision'; END IF;
END $$;

-- ── Prospects: Owner and Admin fill them ──────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT public.set_custom_field('prospect', 'aa322000-0000-4000-8000-000000000001', 'budget', '80000');
DO $$ BEGIN
  IF (SELECT (custom_fields ->> 'budget')::int FROM prospects WHERE id = 'aa322000-0000-4000-8000-000000000001') <> 80000 THEN
    RAISE EXCEPTION 'FAIL: the Admin could not fill a Prospect field';
  END IF;
END $$;
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('prospect', 'aa322000-0000-4000-8000-000000000001', 'budget', '"lots"')$q$,
  'invalid_custom_field_value', 'a Prospect took a wrong shape');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('prospect', 'aa322000-0000-4000-8000-000000000001', 'contract_value', '1')$q$,
  'invalid_vocabulary_value', 'a Client field was stored on a Prospect');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('prospect', 'aa322000-0000-4000-8000-000000000001', 'budget', '1')$q$,
  'not_allowed', 'a Member, who can''t see Prospects, filled one');
RESET ROLE;

-- ── Deliverables: any workspace user fills them ───────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT public.set_custom_field('deliverable', (SELECT post_id FROM subject), 'brief', '"https://docs.example.com/brief"');
SELECT public.set_custom_field('deliverable', (SELECT post_id FROM subject), 'pillar', '"educate"');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('deliverable', (SELECT post_id FROM subject), 'pillar', '"entertain"')$q$,
  'invalid_vocabulary_value', 'a Deliverable took an unknown option');
SELECT pg_temp.expect_key($q$SELECT public.set_custom_field('deliverable', (SELECT post_id FROM subject), 'budget', '1')$q$,
  'invalid_vocabulary_value', 'a Prospect field was stored on a Deliverable');

-- A revision keeps the Deliverable's values.
SELECT public.create_revision_version((SELECT version_id FROM subject), 'Fix the caption');
DO $$ BEGIN
  IF (SELECT custom_fields ->> 'brief' FROM posts WHERE id = (SELECT post_id FROM subject)) <> 'https://docs.example.com/brief'
     OR (SELECT current_version_id FROM posts WHERE id = (SELECT post_id FROM subject)) = (SELECT version_id FROM subject) THEN
    RAISE EXCEPTION 'FAIL: the revision lost the Deliverable''s values (or made no new Version)';
  END IF;
END $$;
RESET ROLE;

-- ── Usage and delete across record types ──────────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.get_custom_field_usage() u JOIN custom_field_definitions f ON f.id = u.field_id
      WHERE f.key IN ('budget', 'brief', 'pillar')) <> 3 THEN
    RAISE EXCEPTION 'FAIL: get_custom_field_usage did not count Prospects and Deliverables';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.get_custom_field_option_usage() WHERE key = 'educate') THEN
    RAISE EXCEPTION 'FAIL: a Deliverable''s option was not counted';
  END IF;
END $$;
SELECT pg_temp.expect_key($q$DELETE FROM custom_field_definitions WHERE key = 'budget'$q$,
  'custom_field_in_use', 'a field a Prospect holds was deleted');
SELECT pg_temp.expect_key($q$DELETE FROM vocabulary_values WHERE vocabulary = 'custom_field_option' AND key = 'educate'$q$,
  'vocabulary_value_in_use', 'an option a Deliverable holds was deleted');
RESET ROLE;

-- ── Public links never return Custom fields ───────────────────────────────
DO $$
DECLARE f text; v_def text;
BEGIN
  FOREACH f IN ARRAY ARRAY['get_post_by_token', 'get_campaign_by_review_token', 'get_proposal_by_token', 'get_agency_branding_by_token'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p WHERE p.proname = f AND p.pronamespace = 'public'::regnamespace;
    IF v_def ~ 'custom_fields' OR v_def ~* '(to_jsonb|row_to_json)\(\s*[a-z_]+\s*\)' OR v_def ~ '[a-z_]+\.\*' THEN
      RAISE EXCEPTION 'FAIL: % could return a record''s Custom fields', f;
    END IF;
  END LOOP;
END $$;

ROLLBACK;
