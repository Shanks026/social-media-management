-- #221 (spec #220, E2): drop the three admin objects nothing calls.
--
-- - admin_feedback: 0 rows on production; user_feedback replaced it. The
--   delete-workspace edge function stops touching it in the same change.
-- - set_agency_plan: service-only since #169, and no function, trigger, edge
--   function or Admin portal call uses it; the portal changes Plans through
--   admin_update_subscription.
-- - admin_link_prospect_on_signup: a trigger function no trigger attaches, so
--   it never ran. The later Admin portal work designs prospect auto-linking
--   fresh.

DROP TABLE public.admin_feedback;
DROP FUNCTION public.set_agency_plan(uuid, text);
DROP FUNCTION public.admin_link_prospect_on_signup();
