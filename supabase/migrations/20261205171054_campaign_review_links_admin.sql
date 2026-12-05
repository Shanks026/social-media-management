-- #280 (ADR 0009): Campaign review links belong to Owners and Admins, like
-- single Deliverable links (#196). Any Member could read campaigns.review_token
-- and approve each pending Deliverable as the Client.
--
-- 1. No signed-in caller selects review_token any more: SELECT on campaigns
--    becomes a column grant of every other column. A new column on campaigns
--    needs its own GRANT SELECT (col) to anon, authenticated; the
--    campaign_review_links test fails when one is missing.
-- 2. Owners and Admins read the link with get_campaign_review_link (null when
--    there is none or it's inactive) and create or replace it with
--    create_campaign_review_link, which marks it active. Both refuse anyone
--    else with not_allowed. The replacing write goes through the lock and
--    Role triggers on campaigns like any other.
-- 3. The public review function (get_campaign_by_review_token) is unchanged.
--
-- Rollout: the frontend that selects explicit Campaign columns and calls
-- these functions ships first; an older frontend selecting campaigns.* fails
-- once this lands.

CREATE FUNCTION public.assert_campaign_admin(p_campaign_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_workspace_admin()
     OR NOT EXISTS (SELECT 1 FROM campaigns
                    WHERE id = p_campaign_id AND user_id = public.get_my_agency_user_id()) THEN
    PERFORM public.refuse('not_allowed', 'Only an Owner or Admin can share a Campaign review link.');
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.assert_campaign_admin(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_campaign_review_link(p_campaign_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.assert_campaign_admin(p_campaign_id);
  RETURN (SELECT review_token FROM campaigns
          WHERE id = p_campaign_id AND review_token_active IS TRUE);
END;
$function$;

CREATE FUNCTION public.create_campaign_review_link(p_campaign_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_token uuid;
BEGIN
  PERFORM public.assert_campaign_admin(p_campaign_id);
  UPDATE campaigns
  SET review_token = gen_random_uuid(), review_token_active = true
  WHERE id = p_campaign_id
  RETURNING review_token INTO v_token;
  RETURN v_token;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_campaign_review_link(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_campaign_review_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_campaign_review_link(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_campaign_review_link(uuid) TO authenticated;

COMMENT ON FUNCTION public.get_campaign_review_link(uuid) IS
  'Owner/Admin: the Campaign''s active review link token, or null. #280.';
COMMENT ON FUNCTION public.create_campaign_review_link(uuid) IS
  'Owner/Admin: replace the Campaign''s review link token and mark it active; returns the token. #280.';

-- Every column but review_token.
REVOKE SELECT ON public.campaigns FROM anon, authenticated;
DO $$
DECLARE v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'campaigns' AND column_name <> 'review_token';
  EXECUTE format('GRANT SELECT (%s) ON public.campaigns TO anon, authenticated', v_cols);
END $$;
