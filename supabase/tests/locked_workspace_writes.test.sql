-- #261 (ADR 0009): a Locked workspace can read but not change anything. Every
-- write a signed-in Member makes, directly or through a database function, is
-- refused with plan_locked. Still allowed: reads, marking notifications read,
-- scheduling deletion (and the renewal request and password changes, which
-- write nothing in public).
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/locked_workspace_writes.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333….
--   e1…0001  DRAFT, the Member's        e1…0003  PENDING_APPROVAL

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

CREATE FUNCTION pg_temp.expect_locked(p_sql text, p_fail text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_state text; v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;
  IF v_state IS NULL THEN RAISE EXCEPTION 'FAIL: % (it went through)', p_fail; END IF;
  IF v_state <> 'P0001' OR v_message <> 'plan_locked' THEN
    RAISE EXCEPTION 'FAIL: % (refused with % "%" instead of plan_locked)', p_fail, v_state, v_message;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_locked(text, text) TO authenticated;

-- ── Every user-writable table is guarded ──────────────────────────────────
-- A table Members can write (a write policy, or a write grant to
-- authenticated) carries the lock trigger, unless it is on this list.
CREATE TEMP TABLE unguarded (tbl text PRIMARY KEY, reason text NOT NULL);
INSERT INTO unguarded VALUES
  ('notifications',        'marking notifications read is allowed while Locked'),
  ('chat_channel_members', 'read markers (last_read_at); creating a channel is refused on chat_channels'),
  ('agency_plan',          'no user writes; scheduling deletion is allowed while Locked'),
  ('share_tokens',         'written only by the service role'),
  ('app_config',           'Tercero''s maintenance flag, not workspace data'),
  ('user_feedback',        'feedback to Tercero, not workspace data');

DO $$
DECLARE r record; v_missing text[] := '{}';
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND (EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public'
                     AND p.tablename = c.relname AND p.cmd <> 'SELECT')
           OR has_table_privilege('authenticated', c.oid, 'INSERT')
           OR has_any_column_privilege('authenticated', c.oid, 'UPDATE'))
      AND c.relname NOT IN (SELECT tbl FROM unguarded)
      AND NOT EXISTS (SELECT 1 FROM pg_trigger t
                      WHERE t.tgrelid = c.oid AND t.tgname = 'refuse_when_locked')
  LOOP
    v_missing := v_missing || r.relname::text;
  END LOOP;
  IF v_missing <> '{}' THEN
    RAISE EXCEPTION 'FAIL: no lock trigger on %', array_to_string(v_missing, ', ');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'storage.objects'::regclass
                   AND tgname = 'refuse_when_locked') THEN
    RAISE EXCEPTION 'FAIL: no lock trigger on storage.objects';
  END IF;
END $$;

-- A notification for the Member to mark read later.
INSERT INTO notifications (workspace_id, recipient_user_id, type, title)
VALUES ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'post_status_changed', 'Test');

-- ── In the grace day nothing is refused yet ───────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '12 hours'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
UPDATE tasks SET title = title WHERE workspace_id = '11111111-1111-4111-8111-111111111111';
RESET ROLE;

-- ── Locked ────────────────────────────────────────────────────────────────
UPDATE agency_plan SET trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- Owner: direct writes and database functions.
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_locked(
  $q$INSERT INTO clients (name, status, user_id, email)
     VALUES ('New', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'x@example.com')$q$,
  'the Owner created a Client');
SELECT pg_temp.expect_locked(
  $q$UPDATE clients SET name = name || '!' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'the Owner edited a Client');
SELECT pg_temp.expect_locked(
  $q$DELETE FROM meetings$q$,
  'the Owner deleted Meetings');
SELECT pg_temp.expect_locked(
  $q$SELECT public.archive_deliverable('e1000000-0000-4000-8000-000000000003')$q$,
  'the Owner archived a Deliverable through its function');
SELECT pg_temp.expect_locked(
  $q$UPDATE agency_profile SET agency_name = 'Renamed' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'the Owner renamed the agency');
SELECT pg_temp.expect_locked(
  $q$INSERT INTO storage.objects (bucket_id, name, owner, metadata)
     VALUES ('post-media', '11111111-1111-4111-8111-111111111111/x.png', '11111111-1111-4111-8111-111111111111', '{"size": 10}')$q$,
  'the Owner uploaded a file');
-- Reads still work.
DO $$ BEGIN
  IF (SELECT count(*) FROM clients) = 0 THEN RAISE EXCEPTION 'FAIL: the Owner can''t read Clients while Locked'; END IF;
  IF (SELECT count(*) FROM post_versions) = 0 THEN RAISE EXCEPTION 'FAIL: the Owner can''t read Deliverables while Locked'; END IF;
END $$;
-- Scheduling deletion is allowed.
SELECT public.request_workspace_deletion();
RESET ROLE;

-- Admin.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_locked(
  $q$UPDATE invoices SET notes = 'x' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'the Admin edited Invoices');
SELECT pg_temp.expect_locked(
  $q$UPDATE prospects SET notes = 'x' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  'the Admin edited Prospects');
RESET ROLE;

-- Member: chat and comments are refused like everything else.
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_locked(
  $q$SELECT public.submit_for_internal_approval('e1000000-0000-4000-8000-000000000001')$q$,
  'the Member submitted a Deliverable');
SELECT pg_temp.expect_locked(
  $q$UPDATE tasks SET title = title WHERE workspace_id = '11111111-1111-4111-8111-111111111111'$q$,
  'the Member edited Tasks');
SELECT pg_temp.expect_locked(
  $q$INSERT INTO comments (workspace_id, entity_type, entity_id, author_user_id, body)
     VALUES ('11111111-1111-4111-8111-111111111111', 'post', 'd1000000-0000-4000-8000-000000000001',
             '33333333-3333-4333-8333-333333333333', 'hi')$q$,
  'the Member commented');
SELECT pg_temp.expect_locked(
  $q$INSERT INTO chat_messages (workspace_id, channel_id, author_user_id, body)
     SELECT workspace_id, id, '33333333-3333-4333-8333-333333333333', 'hi' FROM chat_channels LIMIT 1$q$,
  'the Member sent a chat message');
-- Marking notifications read is allowed.
UPDATE notifications SET read_at = now() WHERE recipient_user_id = '33333333-3333-4333-8333-333333333333';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM notifications WHERE recipient_user_id = '33333333-3333-4333-8333-333333333333'
               AND read_at IS NULL) THEN
    RAISE EXCEPTION 'FAIL: the Member couldn''t mark notifications read while Locked';
  END IF;
END $$;
RESET ROLE;

-- No signed-in caller (cron, the service role): not this trigger's call (#262).
SELECT set_config('request.jwt.claims', '', true);
UPDATE tasks SET title = title WHERE workspace_id = '11111111-1111-4111-8111-111111111111';

ROLLBACK;
\echo 'locked_workspace_writes: all assertions passed'
