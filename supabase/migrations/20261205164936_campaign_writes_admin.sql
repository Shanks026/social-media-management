-- #277 (ADR 0009): only Owners and Admins create, edit or delete Campaigns
-- (canCreateCampaigns). RLS on campaigns checks only the workspace, so a Member
-- could write Campaigns through the API; this statement trigger refuses them
-- with not_allowed (refuse_unless_role, #275). Reads stay open to every
-- Member, and linking a Deliverable to a Campaign writes posts, not campaigns.
-- No database function writes campaigns on a Member's behalf.
--
-- Same-timing triggers fire in name order, and the workspace lock must win
-- (spec #274): a Member of a Locked workspace gets plan_locked, not
-- not_allowed. "refuse_writes_unless_admin" sorts after "refuse_when_locked";
-- the Client trigger from #276 sorted before it, so it takes the same name.

CREATE TRIGGER refuse_writes_unless_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.campaigns
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('admin');

ALTER TRIGGER refuse_client_writes_unless_admin ON public.clients
  RENAME TO refuse_writes_unless_admin;
