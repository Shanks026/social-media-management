-- E6 (map #69): row-level security that scales. Fails when a policy or index
-- drifts back to the shapes the 2026-11 audit found:
--   1. a policy calls auth.uid() or a zero-argument helper per row, instead of
--      once per statement as a scalar subquery: (SELECT auth.uid())
--   2. two permissive policies cover the same table, command and role
--   3. a foreign key has no index leading with its columns
--   4. two indexes on one table are identical
-- Read-only; runs in a transaction that is rolled back.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rls_performance.test.sql

\set ON_ERROR_STOP 1
BEGIN;

DO $$
DECLARE v text;
BEGIN
  -- 1. Unwrapped zero-argument calls (Postgres prints a wrapped one as
  --    "( SELECT f() AS f)").
  SELECT string_agg(format('%s.%s "%s": %s', schemaname, tablename, policyname, m[1]), E'\n  ')
  INTO v
  FROM pg_policies,
       regexp_matches(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                      '(?<![[:alnum:]_.])(?<!SELECT )((?:[a-z_]+\.)?[a-z_]+)\(\)', 'g') AS m
  WHERE schemaname IN ('public', 'admin', 'storage');
  IF v IS NOT NULL THEN
    RAISE EXCEPTION E'FAIL: per-row calls in policies; wrap each as (SELECT f()):\n  %', v;
  END IF;

  -- 2. Overlapping permissive policies.
  SELECT string_agg(format('%s %s for %s: %s', tablename, cmd, r, ps), E'\n  ')
  INTO v
  FROM (SELECT tablename, cmd, r, string_agg(policyname, ' + ') ps
        FROM (SELECT tablename, cmd, unnest(roles) r, policyname
              FROM pg_policies WHERE schemaname IN ('public', 'admin') AND permissive = 'PERMISSIVE') x
        GROUP BY 1, 2, 3 HAVING count(*) > 1) y;
  IF v IS NOT NULL THEN
    RAISE EXCEPTION E'FAIL: overlapping permissive policies; merge each into one:\n  %', v;
  END IF;

  -- 3. Foreign keys without a covering index.
  SELECT string_agg(format('%s (%s)', c.conrelid::regclass, c.conname), E'\n  ')
  INTO v
  FROM pg_constraint c
  WHERE c.contype = 'f' AND c.connamespace IN ('public'::regnamespace, 'admin'::regnamespace)
    AND NOT EXISTS (SELECT 1 FROM pg_index i
                    WHERE i.indrelid = c.conrelid
                      AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey);
  IF v IS NOT NULL THEN
    RAISE EXCEPTION E'FAIL: foreign keys without an index:\n  %', v;
  END IF;

  -- 4. Duplicate indexes.
  SELECT string_agg(format('%s: %s', t, ixs), E'\n  ')
  INTO v
  FROM (SELECT i.indrelid::regclass t, string_agg(i.indexrelid::regclass::text, ' = ') ixs
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
        WHERE c.relnamespace IN ('public'::regnamespace, 'admin'::regnamespace)
        GROUP BY i.indrelid, i.indkey::text, coalesce(i.indexprs::text, ''), coalesce(i.indpred::text, '')
        HAVING count(*) > 1) d;
  IF v IS NOT NULL THEN
    RAISE EXCEPTION E'FAIL: duplicate indexes:\n  %', v;
  END IF;
END $$;

\echo 'rls_performance: all assertions passed'
ROLLBACK;
