-- #260 (ADR 0009): the database decides when a Workspace is Locked, with the
-- timing the app used to compute itself:
--   trial_ended         a trial, more than one grace day after trial_ends_at
--   subscription_ended  a paid Plan, more than three grace days after subscription_ends_at
--   inactive            the Agency plan is switched off (is_active = false)
-- NULL means not Locked. Nothing is enforced here: #261 (writes) and #262
-- (public links, jobs) call workspace_lock_reason(); the app reads
-- my_workspace_lock_reason().

CREATE OR REPLACE FUNCTION public.workspace_lock_reason(p_workspace uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p.is_active IS FALSE THEN 'inactive'
    WHEN p.plan_name = 'trial'
         AND p.trial_ends_at IS NOT NULL
         AND now() - p.trial_ends_at > interval '1 day' THEN 'trial_ended'
    WHEN p.plan_name IS DISTINCT FROM 'trial'
         AND p.subscription_ends_at IS NOT NULL
         AND now() - p.subscription_ends_at > interval '3 days' THEN 'subscription_ended'
  END
  FROM public.agency_plan p
  WHERE p.user_id = p_workspace;
$function$;

COMMENT ON FUNCTION public.workspace_lock_reason(uuid) IS
  'Why a Workspace is Locked (trial_ended, subscription_ended, inactive), or NULL. ADR 0009, #260.';

-- An RLS helper for #261, like is_chat_enabled_for_workspace: it reveals only
-- whether a workspace's Plan has lapsed. Signed-in callers only.
REVOKE EXECUTE ON FUNCTION public.workspace_lock_reason(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_lock_reason(uuid) TO authenticated, service_role;

-- The caller's own Workspace (ADR 0008: no workspace parameter).
CREATE OR REPLACE FUNCTION public.my_workspace_lock_reason()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.workspace_lock_reason(public.get_my_agency_user_id());
$function$;

REVOKE EXECUTE ON FUNCTION public.my_workspace_lock_reason() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_workspace_lock_reason() TO authenticated, service_role;
