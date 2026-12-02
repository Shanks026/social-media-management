-- #222 (spec #220, E2): the Admin portal's prospect CRM moves to its own
-- `admin` schema, so `public` holds only what the Tercero app uses.
--
-- The Data API exposes `admin` (config.toml locally; the dashboard's exposed
-- schemas on production), but `anon` has no USAGE on it, so nothing in it is
-- reachable without signing in. Signed-in callers still see nothing: each
-- table keeps its Superadmin-only row-level security policy, which moves with
-- it unchanged. The four tables have 0 rows on production.

CREATE SCHEMA admin;
REVOKE ALL ON SCHEMA admin FROM PUBLIC;
GRANT USAGE ON SCHEMA admin TO authenticated, service_role;

-- New tables in admin get the same grants, never anon's.
ALTER DEFAULT PRIVILEGES IN SCHEMA admin
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;

ALTER TABLE public.admin_prospects         SET SCHEMA admin;
ALTER TABLE public.admin_prospect_activity SET SCHEMA admin;
ALTER TABLE public.admin_outreach_log      SET SCHEMA admin;
ALTER TABLE public.admin_outreach_notes    SET SCHEMA admin;

-- Supabase's defaults had granted everything to anon as well; take it back,
-- and keep authenticated to plain DML (row-level security decides the rows).
REVOKE ALL ON admin.admin_prospects, admin.admin_prospect_activity,
              admin.admin_outreach_log, admin.admin_outreach_notes
  FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON admin.admin_prospects, admin.admin_prospect_activity,
              admin.admin_outreach_log, admin.admin_outreach_notes
  TO authenticated;
