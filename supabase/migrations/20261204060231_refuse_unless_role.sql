-- #275 (ADR 0009): the shared refusal for Role capabilities.
--
-- refuse_unless_role('admin' | 'owner') is a statement-level trigger function:
-- it refuses the statement with not_allowed (readable reason in the detail)
-- unless the signed-in caller is an Owner or Admin ('admin') or the Owner
-- ('owner') of their Workspace. It keys on the caller, like
-- refuse_when_locked, so writes made inside database functions are checked
-- too; with no signed-in caller (cron, the service role) it does nothing.
-- RLS alone can only answer a refused write with a bare policy error; this
-- gives every client the stable key. #276–#278 attach it to tables.

CREATE OR REPLACE FUNCTION public.refuse_unless_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_need constant text := TG_ARGV[0];
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_need = 'owner' AND NOT public.is_workspace_owner() THEN
    PERFORM public.refuse('not_allowed', 'Only the workspace Owner can do this.');
  ELSIF v_need = 'admin' AND NOT public.is_workspace_admin() THEN
    PERFORM public.refuse('not_allowed', 'Only an Owner or Admin can do this.');
  ELSIF v_need IS DISTINCT FROM 'owner' AND v_need IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'refuse_unless_role: unknown role %', coalesce(v_need, 'none');
  END IF;
  RETURN NULL;
END;
$function$;

COMMENT ON FUNCTION public.refuse_unless_role() IS
  'Statement trigger: not_allowed unless the signed-in caller is an Owner/Admin (arg ''admin'') or the Owner (arg ''owner''). ADR 0009, #275.';
