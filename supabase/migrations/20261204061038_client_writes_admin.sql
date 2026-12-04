-- #276 (ADR 0009): only Owners and Admins create, edit or delete Clients
-- (canCreateClients). RLS on clients checks only the workspace, so a Member
-- could write Clients through the API; this statement trigger refuses them
-- with not_allowed (refuse_unless_role, #275). Reads stay open to every
-- Member. No database function writes clients on a Member's behalf; the app's
-- writes (Client pages, Agency settings and onboarding syncing the Internal
-- client) are Owner/Admin screens.

CREATE TRIGGER refuse_client_writes_unless_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.clients
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('admin');
