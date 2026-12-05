-- #278 (ADR 0009): only the Owner edits the Agency profile (canEditWorkspace),
-- reversing spec #232's "Members UPDATE it" (Chris, 2026-12-04). RLS on
-- agency_profile checks only the workspace; this statement trigger refuses an
-- Admin or Member with not_allowed (refuse_unless_role('owner'), #275). The
-- signatory trigger stays as it is. INSERT and DELETE are already refused (no
-- grant). The one database function that writes the row,
-- handle_new_user_subscription, runs at signup with no signed-in caller.
--
-- The name sorts after refuse_when_locked, so the workspace lock wins (#277).

CREATE TRIGGER refuse_writes_unless_owner
  BEFORE UPDATE ON public.agency_profile
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('owner');
