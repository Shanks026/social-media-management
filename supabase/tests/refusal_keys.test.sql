-- #253 (ADR 0009): a refused rule raises SQLSTATE P0001 with a stable key as
-- its message and readable text in its detail, so every client (the app, an
-- MCP server, a script) can tell what stopped it without parsing English.
-- This file holds the refusals that existed before the keys: the Client
-- limit, and the Deliverable status moves (ADR 0004).
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/refusal_keys.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333….
--   e1…0001  DRAFT, the Member's
--   e1…0005  SCHEDULED
--   e1…0006  PUBLISHED

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Runs p_sql and expects a refusal with exactly this SQLSTATE and key, and a
-- detail containing each of p_detail_parts.
CREATE FUNCTION pg_temp.expect_key(p_sql text, p_key text, p_detail_parts text[], p_fail text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text; v_message text; v_detail text; v_part text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT,
                            v_detail = PG_EXCEPTION_DETAIL;
  END;
  IF v_state IS NULL THEN
    RAISE EXCEPTION 'FAIL: % (nothing was refused)', p_fail;
  END IF;
  IF v_state <> 'P0001' OR v_message <> p_key THEN
    RAISE EXCEPTION 'FAIL: % (refused with % "%" instead of P0001 "%")', p_fail, v_state, v_message, p_key;
  END IF;
  FOREACH v_part IN ARRAY p_detail_parts LOOP
    IF coalesce(v_detail, '') NOT LIKE '%' || v_part || '%' THEN
      RAISE EXCEPTION 'FAIL: % (detail "%" does not mention "%")', p_fail, v_detail, v_part;
    END IF;
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_key(text, text, text[], text) TO authenticated, anon;

-- ── Client limit ──────────────────────────────────────────────────────────
-- Put the Workspace exactly at its limit.
UPDATE agency_plan
SET max_clients = (SELECT count(*) FROM clients
                   WHERE user_id = '11111111-1111-4111-8111-111111111111' AND NOT is_internal)
WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email)
     VALUES ('One too many', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'x@example.com')$q$,
  'plan_limit:clients', ARRAY['limit'], 'a Client was created past the limit');
RESET ROLE;

-- ── Deliverable status moves ──────────────────────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;

-- A raw status write, not through an action.
SELECT pg_temp.expect_key(
  $q$UPDATE post_versions SET status = 'PUBLISHED' WHERE id = 'e1000000-0000-4000-8000-000000000005'$q$,
  'not_allowed', ARRAY['actions'], 'the Owner set a status directly');

-- A new Version that doesn't start as DRAFT.
SELECT pg_temp.expect_key(
  $q$INSERT INTO post_versions (post_id, client_id, version_number, status, title, content, platform, created_by)
     VALUES ('d1000000-0000-4000-8000-000000000005', 'c2222222-2222-4222-8222-222222222222', 9, 'PUBLISHED',
             'Forged', 'x', '{instagram}', '11111111-1111-4111-8111-111111111111')$q$,
  'invalid_transition', ARRAY['DRAFT', 'PUBLISHED'], 'a Version started as PUBLISHED');

-- An action on a Deliverable in the wrong status.
SELECT pg_temp.expect_key(
  $q$SELECT public.approve_internally('e1000000-0000-4000-8000-000000000001')$q$,
  'invalid_transition', ARRAY['DRAFT'], 'a DRAFT was approved internally');
SELECT pg_temp.expect_key(
  $q$SELECT public.archive_deliverable('e1000000-0000-4000-8000-000000000006')$q$,
  'invalid_transition', ARRAY['PUBLISHED'], 'a PUBLISHED Deliverable was archived');
RESET ROLE;

-- The transition table itself (the flag on, as a transition function sets it).
SELECT set_config('tercero.deliverable_transition', 'on', true);
SELECT pg_temp.expect_key(
  $q$UPDATE post_versions SET status = 'PUBLISHED' WHERE id = 'e1000000-0000-4000-8000-000000000001'$q$,
  'invalid_transition', ARRAY['DRAFT', 'PUBLISHED'], 'DRAFT moved straight to PUBLISHED');
SELECT set_config('tercero.deliverable_transition', '', true);

ROLLBACK;
\echo 'refusal_keys: all assertions passed'
