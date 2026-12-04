-- #258 (ADR 0009): Recurring invoices and Recurring expenses need their Plan
-- flags in the database, not only in useSubscription().
--
-- refuse_without_plan_feature(flag) is a reusable BEFORE INSERT OR UPDATE row
-- trigger: it refuses with plan_feature:<flag> when the row's Workspace
-- (its user_id) lacks that agency_plan flag. Reads and deletes aren't
-- checked, so a downgraded Workspace keeps and can tidy what it has. The
-- recurring-invoice drafting job already skips Workspaces without the flag.

CREATE OR REPLACE FUNCTION public.refuse_without_plan_feature()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_flag constant text := TG_ARGV[0];
  v_on boolean;
BEGIN
  SELECT (to_jsonb(p) ->> v_flag)::boolean INTO v_on
  FROM public.agency_plan p
  WHERE p.user_id = NEW.user_id;

  IF v_on IS NOT TRUE THEN
    PERFORM public.refuse('plan_feature:' || v_flag,
      'This Workspace''s Plan doesn''t include this feature.');
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER require_finance_recurring_invoices
  BEFORE INSERT OR UPDATE ON public.recurring_invoices
  FOR EACH ROW EXECUTE FUNCTION public.refuse_without_plan_feature('finance_recurring_invoices');

CREATE TRIGGER require_finance_subscriptions
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.refuse_without_plan_feature('finance_subscriptions');
