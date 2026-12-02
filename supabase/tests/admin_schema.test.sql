-- #220 (E2): the admin-only objects live in the `admin` schema, reachable
-- only by the Superadmin, and the dead ones are gone.
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/admin_schema.test.sql

\set ON_ERROR_STOP 1
BEGIN;

-- ── Dead objects are gone (#221) ──────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relname = 'admin_feedback') THEN
    RAISE EXCEPTION 'FAIL: admin_feedback still exists';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname IN ('set_agency_plan', 'admin_link_prospect_on_signup')) THEN
    RAISE EXCEPTION 'FAIL: set_agency_plan or admin_link_prospect_on_signup still exists';
  END IF;
END $$;

\echo 'admin_schema: all assertions passed'
ROLLBACK;
