-- #255 (ADR 0009): the Proposal limit is enforced by the database, and
-- Ignite's matches the Plan matrix (10, not the old default of 5).
--
-- A BEFORE trigger on proposals refuses a new Proposal, or one moved out of
-- ARCHIVED, with plan_limit:proposals when the Proposals that aren't ARCHIVED
-- have reached agency_plan.proposals_limit (NULL = unlimited). A Workspace
-- over its limit keeps everything it has. The app's own count before inserting
-- goes; it stays only as the limit display.

ALTER TABLE public.agency_plan ALTER COLUMN proposals_limit SET DEFAULT 10;
-- 5 was the old default, not a Superadmin override; any other value stays.
UPDATE public.agency_plan SET proposals_limit = 10 WHERE plan_name = 'ignite' AND proposals_limit = 5;

CREATE OR REPLACE FUNCTION public.check_proposal_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
  v_in_use integer;
BEGIN
  -- Only a Proposal coming into use is counted: a new one that isn't
  -- ARCHIVED, or one leaving ARCHIVED.
  IF NEW.status = 'ARCHIVED'
     OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'ARCHIVED') THEN
    RETURN NEW;
  END IF;

  SELECT proposals_limit INTO v_limit FROM public.agency_plan WHERE user_id = NEW.agency_user_id;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO v_in_use
  FROM public.proposals
  WHERE agency_user_id = NEW.agency_user_id AND status IS DISTINCT FROM 'ARCHIVED' AND id <> NEW.id;

  IF v_in_use >= v_limit THEN
    PERFORM public.refuse('plan_limit:proposals',
      format('This Plan''s limit is %s active Proposals.', v_limit));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER enforce_proposal_limit
  BEFORE INSERT OR UPDATE OF status ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.check_proposal_limit();
