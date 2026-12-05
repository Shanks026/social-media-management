-- #298 (spec #293, ADR 0013): the public Proposal page (/proposal/:token)
-- formats its amounts in the Workspace currency and locale, so the link's read
-- also returns agency_profile.currency and .locale. Otherwise unchanged from
-- 20261202153311_db_functions_use_agency_tables.sql.
--
-- Adding columns to RETURNS TABLE changes the return type, which CREATE OR
-- REPLACE can't do: drop and recreate, then restore the grants it had (anon
-- included: the share token is the authority, see definer_functions.test.sql).

DROP FUNCTION public.get_proposal_by_token(text);

CREATE FUNCTION public.get_proposal_by_token(p_token text)
 RETURNS TABLE(id uuid, agency_user_id uuid, client_id uuid, prospect_name text, prospect_email text, title text, status text, introduction text, scope_notes text, notes text, payment_terms text, contract_duration text, valid_until date, share_token text, first_viewed_at timestamp with time zone, sent_at timestamp with time zone, accepted_at timestamp with time zone, declined_at timestamp with time zone, decline_reason text, created_at timestamp with time zone, updated_at timestamp with time zone, agency_name text, logo_url text, logo_horizontal_url text, branding_agency_sidebar boolean, branding_powered_by boolean, client_name text, line_items jsonb, proposal_type text, file_url text, total_value numeric, currency text, locale text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    p.id,
    p.agency_user_id,
    p.client_id,
    p.prospect_name,
    p.prospect_email,
    p.title,
    CASE
      WHEN p.status NOT IN ('ACCEPTED', 'DECLINED', 'ARCHIVED')
        AND p.valid_until IS NOT NULL
        AND p.valid_until < CURRENT_DATE
      THEN 'EXPIRED'
      ELSE p.status
    END AS status,
    p.introduction,
    p.scope_notes,
    p.notes,
    p.payment_terms,
    p.contract_duration,
    p.valid_until,
    p.share_token,
    p.first_viewed_at,
    p.sent_at,
    p.accepted_at,
    p.declined_at,
    p.decline_reason,
    p.created_at,
    p.updated_at,
    sub.agency_name,
    sub.logo_url,
    sub.logo_horizontal_url,
    pl.branding_agency_sidebar,
    pl.branding_powered_by,
    c.name AS client_name,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',          li.id,
            'description', li.description,
            'amount',      li.amount,
            'sort_order',  li.sort_order
          )
          ORDER BY li.sort_order, li.id
        )
        FROM proposal_line_items li
        WHERE li.proposal_id = p.id
      ),
      '[]'::jsonb
    ) AS line_items,
    p.proposal_type,
    p.file_url,
    COALESCE(
      p.total_value,
      (SELECT SUM(li.amount) FROM proposal_line_items li WHERE li.proposal_id = p.id),
      0
    ) AS total_value,
    sub.currency,
    sub.locale
  FROM proposals p
  JOIN  agency_profile sub ON sub.user_id = p.agency_user_id
  JOIN  agency_plan pl ON pl.user_id = p.agency_user_id
  LEFT JOIN clients c            ON c.id = p.client_id
  WHERE p.share_token = p_token;
$function$;

ALTER FUNCTION public.get_proposal_by_token(text) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.get_proposal_by_token(text) TO anon, authenticated, service_role;
