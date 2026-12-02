-- #223 (spec #220, E2): the Admin portal's Superadmin tools move to the
-- `admin` schema, next to its prospect CRM (#222).
--
-- SET SCHEMA keeps each function's body, SECURITY DEFINER, pinned
-- search_path (public, pg_temp; auth too for admin_get_user_auth_info) and
-- grants, so each still calls public.is_superadmin() first and reads the
-- product tables it did before. No other function calls these.

ALTER FUNCTION public.admin_get_clients()                               SET SCHEMA admin;
ALTER FUNCTION public.admin_get_client_detail(uuid)                     SET SCHEMA admin;
ALTER FUNCTION public.admin_get_client_onboarding(uuid)                 SET SCHEMA admin;
ALTER FUNCTION public.admin_get_user_auth_info(uuid)                    SET SCHEMA admin;
ALTER FUNCTION public.admin_update_subscription(uuid, jsonb)            SET SCHEMA admin;
ALTER FUNCTION public.admin_schedule_workspace_deletion(uuid, integer)  SET SCHEMA admin;
ALTER FUNCTION public.admin_cancel_workspace_deletion(uuid)             SET SCHEMA admin;

-- Restate the grants (they already exclude anon) so the intent is on record.
REVOKE ALL ON FUNCTION
  admin.admin_get_clients(), admin.admin_get_client_detail(uuid),
  admin.admin_get_client_onboarding(uuid), admin.admin_get_user_auth_info(uuid),
  admin.admin_update_subscription(uuid, jsonb),
  admin.admin_schedule_workspace_deletion(uuid, integer),
  admin.admin_cancel_workspace_deletion(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  admin.admin_get_clients(), admin.admin_get_client_detail(uuid),
  admin.admin_get_client_onboarding(uuid), admin.admin_get_user_auth_info(uuid),
  admin.admin_update_subscription(uuid, jsonb),
  admin.admin_schedule_workspace_deletion(uuid, integer),
  admin.admin_cancel_workspace_deletion(uuid)
  TO authenticated, service_role;
