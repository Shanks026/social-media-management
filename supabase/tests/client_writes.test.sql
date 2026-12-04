-- #276 (ADR 0009): only Owners and Admins create, edit or delete Clients
-- (canCreateClients), whatever tool a Member uses. A Member's Client write is
-- refused with not_allowed; reading Clients stays open to every Member.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/client_writes.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…,
-- client c1111111… (Acme Coffee).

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

-- ── A Member: reads, but can't write ──────────────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM clients) = 0 THEN
    RAISE EXCEPTION 'FAIL: a Member can''t read Clients';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$INSERT INTO clients (name, status, user_id, email)
     VALUES ('Member made', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'm@example.com')$q$,
  'not_allowed', 'a Member created a Client');
SELECT pg_temp.expect_key(
  $q$UPDATE clients SET name = name || ' (edited)' WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'a Member edited a Client');
SELECT pg_temp.expect_key(
  $q$DELETE FROM clients WHERE id = 'c1111111-1111-4111-8111-111111111111'$q$,
  'not_allowed', 'a Member deleted a Client');
RESET ROLE;

-- ── An Admin and the Owner can ────────────────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO clients (id, name, status, user_id, email)
VALUES ('c2760000-0000-4000-8000-000000000001', 'Admin made', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'a@example.com');
UPDATE clients SET name = 'Admin made (edited)' WHERE id = 'c2760000-0000-4000-8000-000000000001';
RESET ROLE;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DELETE FROM clients WHERE id = 'c2760000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM clients WHERE id = 'c2760000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL: the Owner could not delete a Client';
  END IF;
END $$;
RESET ROLE;

-- ── No signed-in caller (service role, cron): not this rule's call ────────
SELECT set_config('request.jwt.claims', '', true);
UPDATE clients SET name = name WHERE id = 'c1111111-1111-4111-8111-111111111111';

ROLLBACK;
\echo 'client_writes: all assertions passed'
