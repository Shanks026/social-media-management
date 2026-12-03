-- clients_enforce_limit counted rows in clients inside its own INSERT check, which
-- Postgres rejects as "infinite recursion detected in policy" (42P17). The
-- enforce_client_limit trigger already enforces the Plan's client limit, and
-- clients_workspace_scoped still covers inserts, so the policy is redundant.
DROP POLICY IF EXISTS clients_enforce_limit ON public.clients;;
