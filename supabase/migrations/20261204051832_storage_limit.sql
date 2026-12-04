-- #257 (ADR 0009): the storage limit means something. Nothing enforced it
-- before.
--
-- A BEFORE INSERT OR UPDATE trigger on storage.objects refuses a change that
-- grows a Workspace's storage past agency_plan.max_storage_bytes with
-- plan_limit:storage. The Workspace and the size come from the same place the
-- usage counter (update_storage_usage) takes them: storage_workspace_for(owner)
-- and metadata->>'size'. A change that doesn't grow usage (a delete, a smaller
-- replacement) is never checked, so a Workspace over its limit can free space.
-- Files with no owner (the service role) and unlimited Plans (NULL) pass.

CREATE OR REPLACE FUNCTION public.check_storage_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ws uuid;
  v_growth bigint;
  v_limit bigint;
  v_used bigint;
BEGIN
  IF NEW.owner IS NULL THEN
    RETURN NEW;
  END IF;

  v_growth := coalesce((NEW.metadata->>'size')::bigint, 0);
  IF TG_OP = 'UPDATE' AND OLD.owner IS NOT DISTINCT FROM NEW.owner THEN
    v_growth := v_growth - coalesce((OLD.metadata->>'size')::bigint, 0);
  END IF;
  IF v_growth <= 0 THEN
    RETURN NEW;
  END IF;

  v_ws := public.storage_workspace_for(NEW.owner);
  IF v_ws IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.max_storage_bytes, coalesce(u.current_storage_used, 0)
    INTO v_limit, v_used
  FROM public.agency_plan p
  LEFT JOIN public.agency_usage u ON u.user_id = p.user_id
  WHERE p.user_id = v_ws;

  IF v_limit IS NOT NULL AND v_used + v_growth > v_limit THEN
    PERFORM public.refuse('plan_limit:storage',
      format('This upload needs %s bytes; the Plan''s storage has %s left.',
             v_growth, greatest(v_limit - v_used, 0)));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER enforce_storage_limit
  BEFORE INSERT OR UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.check_storage_limit();
