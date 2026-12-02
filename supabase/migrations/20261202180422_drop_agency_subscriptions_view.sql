-- #238 (spec #232, E6): the contract step. Every reader now uses
-- agency_profile, agency_plan and agency_usage: the app (#234), database
-- functions and policies (#235), edge functions (#236) and the Admin portal's
-- functions and feedback page (#237). The compatibility view and its
-- INSTEAD OF write trigger go.
--
-- Dropping the view also drops its column defaults, its trigger and the
-- billing hotfix's column grants (#230); the three tables carry their own.

DROP VIEW public.agency_subscriptions;
DROP FUNCTION public.agency_subscriptions_write();
