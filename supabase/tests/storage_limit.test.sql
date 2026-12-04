-- #257 (ADR 0009): the storage limit means something. An upload to any
-- Workspace bucket is refused with plan_limit:storage when the Workspace's
-- storage used plus the new file would pass agency_plan.max_storage_bytes.
-- Deleting, or replacing a file with a smaller one, is never refused, so a
-- Workspace over its limit can free space. NULL means unlimited.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/storage_limit.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, member 3333….

\set ON_ERROR_STOP 1
BEGIN;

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

CREATE FUNCTION pg_temp.upload(p_bucket text, p_name text, p_size bigint, p_owner uuid DEFAULT '33333333-3333-4333-8333-333333333333')
RETURNS text LANGUAGE sql AS $$
  SELECT format($q$INSERT INTO storage.objects (bucket_id, name, owner, metadata)
                   VALUES (%L, %L, %L, jsonb_build_object('size', %s))$q$, p_bucket, p_name, p_owner, p_size);
$$;

CREATE FUNCTION pg_temp.used() RETURNS bigint LANGUAGE sql AS $$
  SELECT current_storage_used FROM agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111';
$$;

-- 1,000 bytes of room above what the Workspace already uses.
UPDATE agency_plan SET max_storage_bytes = (SELECT pg_temp.used()) + 1000
WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- ── Each bucket: a file that fits lands, one that doesn't is refused ──────
DO $$
DECLARE b text;
BEGIN
  FOREACH b IN ARRAY ARRAY['post-media', 'client-documents', 'note-media', 'proposal-files'] LOOP
    EXECUTE pg_temp.upload(b, 'test-257/fits-' || b, 200);
    PERFORM pg_temp.expect_key(pg_temp.upload(b, 'test-257/too-big-' || b, 900),
      'plan_limit:storage', format('a file past the limit landed in %s', b));
  END LOOP;
END $$;
-- 4 × 200 used of the 1,000: 200 still fits, 201 doesn't.
DO $$ BEGIN EXECUTE pg_temp.upload('post-media', 'test-257/last', 200); END $$;
SELECT pg_temp.expect_key(pg_temp.upload('post-media', 'test-257/one-byte-over', 1),
  'plan_limit:storage', 'a file one byte past the limit landed');

-- ── Replacing a file: growing is checked, shrinking isn't ─────────────────
SELECT pg_temp.expect_key(
  $q$UPDATE storage.objects SET metadata = jsonb_build_object('size', 300)
     WHERE bucket_id = 'post-media' AND name = 'test-257/last'$q$,
  'plan_limit:storage', 'a file grew past the limit');
UPDATE storage.objects SET metadata = jsonb_build_object('size', 100)
WHERE bucket_id = 'post-media' AND name = 'test-257/last';

-- ── Over the limit after a downgrade: deletes free space ──────────────────
UPDATE agency_plan SET max_storage_bytes = 10 WHERE user_id = '11111111-1111-4111-8111-111111111111';
DO $$
DECLARE v_before bigint := pg_temp.used();
BEGIN
  -- The Storage API sets this for its own deletes; a test row has no file.
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.objects WHERE name = 'test-257/fits-note-media';
  IF pg_temp.used() <> v_before - 200 THEN
    RAISE EXCEPTION 'FAIL: deleting a file did not free its space';
  END IF;
END $$;
SELECT pg_temp.expect_key(pg_temp.upload('client-documents', 'test-257/while-over', 1),
  'plan_limit:storage', 'a file landed while over the limit');

-- ── Unlimited, and files with no owner (service role) ─────────────────────
UPDATE agency_plan SET max_storage_bytes = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';
DO $$ BEGIN EXECUTE pg_temp.upload('post-media', 'test-257/unlimited', 10000000); END $$;
UPDATE agency_plan SET max_storage_bytes = 10 WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO storage.objects (bucket_id, name, owner, metadata)
VALUES ('post-media', 'test-257/no-owner', NULL, '{"size": 5000}');

ROLLBACK;
\echo 'storage_limit: all assertions passed'
