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

-- ── The prospect CRM lives in `admin` (#222) ───────────────────────────────
CREATE TEMP TABLE crm (t text PRIMARY KEY);
INSERT INTO crm VALUES ('admin_prospects'), ('admin_prospect_activity'),
                       ('admin_outreach_log'), ('admin_outreach_notes');
GRANT SELECT ON crm TO authenticated;

DO $$
DECLARE r record;
BEGIN
  IF to_regnamespace('admin') IS NULL THEN
    RAISE EXCEPTION 'FAIL: the admin schema does not exist';
  END IF;
  IF has_schema_privilege('anon', 'admin', 'USAGE') THEN
    RAISE EXCEPTION 'FAIL: anon has USAGE on admin';
  END IF;
  IF NOT has_schema_privilege('authenticated', 'admin', 'USAGE')
     OR NOT has_schema_privilege('service_role', 'admin', 'USAGE') THEN
    RAISE EXCEPTION 'FAIL: authenticated or service_role lacks USAGE on admin';
  END IF;
  FOR r IN SELECT t FROM crm LOOP
    IF to_regclass('admin.' || r.t) IS NULL THEN
      RAISE EXCEPTION 'FAIL: admin.% does not exist', r.t;
    END IF;
    IF to_regclass('public.' || r.t) IS NOT NULL THEN
      RAISE EXCEPTION 'FAIL: public.% still exists', r.t;
    END IF;
    IF has_table_privilege('anon', 'admin.' || r.t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      RAISE EXCEPTION 'FAIL: anon has a privilege on admin.%', r.t;
    END IF;
  END LOOP;
END $$;

-- Fixtures, written as postgres: a Superadmin (a new user whose own member
-- row is marked superadmin) and one row per table for the role checks below.
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('88888888-8888-4888-8888-888888888888', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+superadmin@resend.dev');
UPDATE agency_members SET system_role = 'superadmin'
WHERE member_user_id = '88888888-8888-4888-8888-888888888888';
INSERT INTO agency_members (agency_user_id, member_user_id, system_role)
SELECT '88888888-8888-4888-8888-888888888888', '88888888-8888-4888-8888-888888888888', 'superadmin'
WHERE NOT EXISTS (SELECT 1 FROM agency_members
                  WHERE member_user_id = '88888888-8888-4888-8888-888888888888');

INSERT INTO admin.admin_prospects (id, name, agency_name, email)
VALUES ('a0000000-0000-4000-8000-000000000001', 'Fixture Lead', 'Fixture Agency', 'lead@example.test');
INSERT INTO admin.admin_prospect_activity (prospect_id) VALUES ('a0000000-0000-4000-8000-000000000001');
INSERT INTO admin.admin_outreach_log (prospect_id, channel) VALUES ('a0000000-0000-4000-8000-000000000001', 'email');
INSERT INTO admin.admin_outreach_notes (title) VALUES ('Fixture note');

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- An Owner and a Member see no rows and can't write.
CREATE FUNCTION pg_temp.assert_no_crm_access(p_who text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record; n bigint;
BEGIN
  FOR r IN SELECT t FROM crm LOOP
    EXECUTE format('SELECT count(*) FROM admin.%I', r.t) INTO n;
    IF n <> 0 THEN
      RAISE EXCEPTION 'FAIL: % sees % rows in admin.%', p_who, n, r.t;
    END IF;
  END LOOP;
  BEGIN
    INSERT INTO admin.admin_prospects (name, agency_name, email) VALUES ('x', 'x', 'x@example.test');
    RAISE EXCEPTION 'FAIL: % could insert into admin.admin_prospects', p_who;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE admin.admin_outreach_notes SET title = 'hijacked';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % updated admin.admin_outreach_notes', p_who; END IF;
END $$;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_no_crm_access('the Owner');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_no_crm_access('a Member');
RESET ROLE;

-- The Superadmin reads every table and round-trips a write.
SELECT pg_temp.act_as('88888888-8888-4888-8888-888888888888');
SET LOCAL ROLE authenticated;
DO $$
DECLARE r record; n bigint;
BEGIN
  FOR r IN SELECT t FROM crm LOOP
    EXECUTE format('SELECT count(*) FROM admin.%I', r.t) INTO n;
    IF n = 0 THEN
      RAISE EXCEPTION 'FAIL: the Superadmin sees no rows in admin.%', r.t;
    END IF;
  END LOOP;
  INSERT INTO admin.admin_prospects (name, agency_name, email) VALUES ('New Lead', 'New Agency', 'new@example.test');
  IF NOT EXISTS (SELECT 1 FROM admin.admin_prospects WHERE email = 'new@example.test') THEN
    RAISE EXCEPTION 'FAIL: the Superadmin could not read back an inserted prospect';
  END IF;
END $$;
RESET ROLE;

-- ── The Superadmin tools live in `admin` (#223) ────────────────────────────
CREATE TEMP TABLE tools (fn text PRIMARY KEY);
INSERT INTO tools VALUES
  ('admin_get_clients()'), ('admin_get_client_detail(uuid)'), ('admin_get_client_onboarding(uuid)'),
  ('admin_get_user_auth_info(uuid)'), ('admin_update_subscription(uuid,jsonb)'),
  ('admin_schedule_workspace_deletion(uuid,integer)'), ('admin_cancel_workspace_deletion(uuid)');

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT fn FROM tools LOOP
    IF to_regprocedure('admin.' || r.fn) IS NULL THEN
      RAISE EXCEPTION 'FAIL: admin.% does not exist', r.fn;
    END IF;
    IF to_regprocedure('public.' || r.fn) IS NOT NULL THEN
      RAISE EXCEPTION 'FAIL: public.% still exists', r.fn;
    END IF;
    IF has_function_privilege('anon', 'admin.' || r.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL: anon can execute admin.%', r.fn;
    END IF;
  END LOOP;
END $$;

-- An Owner and a Member are refused by every tool.
CREATE FUNCTION pg_temp.assert_tools_refuse(p_who text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  owner_id constant uuid := '11111111-1111-4111-8111-111111111111';
  calls constant text[] := ARRAY[
    'SELECT count(*) FROM admin.admin_get_clients()',
    format('SELECT admin.admin_get_client_detail(%L)', owner_id),
    format('SELECT admin.admin_get_client_onboarding(%L)', owner_id),
    format('SELECT count(*) FROM admin.admin_get_user_auth_info(%L)', owner_id),
    format('SELECT admin.admin_update_subscription(%L, %L::jsonb)', owner_id, '{"chat": true}'),
    format('SELECT admin.admin_schedule_workspace_deletion(%L, 30)', owner_id),
    format('SELECT admin.admin_cancel_workspace_deletion(%L)', owner_id)];
  c text;
  ran boolean;
BEGIN
  -- Refusals come two ways: insufficient_privilege (#179's checks) or the
  -- older bodies' own RAISE (P0001, worded per function). Either counts; any
  -- other error (a missing column, say) still fails the test.
  FOREACH c IN ARRAY calls LOOP
    ran := false;
    BEGIN
      EXECUTE c;
      ran := true;
    EXCEPTION
      WHEN insufficient_privilege OR raise_exception THEN NULL;
    END;
    IF ran THEN
      RAISE EXCEPTION 'FAIL: % could run: %', p_who, c;
    END IF;
  END LOOP;
END $$;

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_tools_refuse('the Owner');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_tools_refuse('a Member');
RESET ROLE;

-- The Superadmin gets answers from every read tool.
SELECT pg_temp.act_as('88888888-8888-4888-8888-888888888888');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM admin.admin_get_clients()) THEN
    RAISE EXCEPTION 'FAIL: the Superadmin got no clients';
  END IF;
  IF admin.admin_get_client_detail('11111111-1111-4111-8111-111111111111') IS NULL THEN
    RAISE EXCEPTION 'FAIL: the Superadmin got no client detail';
  END IF;
  IF admin.admin_get_client_onboarding('11111111-1111-4111-8111-111111111111') IS NULL THEN
    RAISE EXCEPTION 'FAIL: the Superadmin got no onboarding';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM admin.admin_get_user_auth_info('11111111-1111-4111-8111-111111111111')) THEN
    RAISE EXCEPTION 'FAIL: the Superadmin got no auth info';
  END IF;
END $$;
RESET ROLE;

\echo 'admin_schema: all assertions passed'
ROLLBACK;
