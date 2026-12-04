-- #262 (ADR 0009): public links and background jobs respect a Locked
-- workspace (#260). Review links (single Deliverable and Campaign, both through
-- submit_review_decision) and Proposal links refuse every decision with
-- plan_locked while the link's Workspace is Locked; the link isn't used up, so
-- it works again once the Plan is renewed. Recurring-invoice drafting skips
-- Locked workspaces; overdue notices, notification cleanup and the deletion
-- sweep don't change.

CREATE OR REPLACE FUNCTION public.refuse_link_when_locked(p_workspace uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF public.workspace_lock_reason(p_workspace) IS NOT NULL THEN
    PERFORM public.refuse('plan_locked', 'This link is temporarily unavailable. Please contact the agency that sent it.');
  END IF;
END;
$function$;

-- Called only from the DEFINER link functions.
REVOKE EXECUTE ON FUNCTION public.refuse_link_when_locked(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_proposal(p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace_user_id uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  UPDATE proposals
  SET
    status      = 'ACCEPTED',
    accepted_at = now(),
    updated_at  = now()
  WHERE share_token = p_token
    AND status NOT IN ('ACCEPTED', 'DECLINED', 'ARCHIVED')
  RETURNING prospect_id INTO v_prospect_id;

  IF v_prospect_id IS NOT NULL THEN
    SELECT status, user_id INTO v_prospect_status, v_workspace_user_id
    FROM prospects WHERE id = v_prospect_id;

    IF v_prospect_status IS NOT NULL
       AND v_prospect_status NOT IN ('PROPOSAL_ACCEPTED', 'CONTRACT_SENT', 'WON', 'LOST') THEN
      UPDATE prospects
      SET status = 'PROPOSAL_ACCEPTED', updated_at = now()
      WHERE id = v_prospect_id;

      INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
      VALUES (
        v_prospect_id,
        v_workspace_user_id,
        'status_change',
        'Status changed from ' || public.prospect_status_label(v_prospect_status) ||
          ' to Proposal Accepted (client accepted the proposal)',
        now(),
        jsonb_build_object(
          'from_status', v_prospect_status,
          'to_status', 'PROPOSAL_ACCEPTED',
          'trigger', 'accept_proposal'
        )
      );
    END IF;
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.decline_proposal(p_token text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace_user_id uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  UPDATE proposals
  SET
    status         = 'DECLINED',
    declined_at    = now(),
    decline_reason = p_reason,
    updated_at     = now()
  WHERE share_token = p_token
    AND status NOT IN ('ACCEPTED', 'DECLINED', 'ARCHIVED')
  RETURNING prospect_id INTO v_prospect_id;

  IF v_prospect_id IS NOT NULL THEN
    SELECT status, user_id INTO v_prospect_status, v_workspace_user_id
    FROM prospects WHERE id = v_prospect_id;

    IF v_prospect_status IS NOT NULL
       AND v_prospect_status NOT IN ('WON', 'LOST') THEN
      UPDATE prospects
      SET status = 'LOST', updated_at = now()
      WHERE id = v_prospect_id;

      INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
      VALUES (
        v_prospect_id,
        v_workspace_user_id,
        'status_change',
        'Status changed from ' || public.prospect_status_label(v_prospect_status) ||
          ' to Lost (client declined the proposal' ||
          CASE WHEN p_reason IS NOT NULL AND p_reason <> '' THEN ': ' || p_reason ELSE '' END ||
          ')',
        now(),
        jsonb_build_object(
          'from_status', v_prospect_status,
          'to_status', 'LOST',
          'trigger', 'decline_proposal',
          'reason', p_reason
        )
      );
    END IF;
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.draft_due_recurring_invoices()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    r record;
    v_template record;
    v_counts jsonb := '{}'::jsonb;
    v_total integer := 0;
    v_ws text;
    v_n integer;
BEGIN
    FOR r IN
        SELECT ri.id, ri.user_id
        FROM recurring_invoices ri
        JOIN agency_plan s ON s.user_id = ri.user_id
        WHERE ri.is_active
          AND s.finance_recurring_invoices
          AND public.workspace_lock_reason(ri.user_id) IS NULL  -- #262
          AND ri.next_invoice_date <= CURRENT_DATE
          AND ri.billing_cycle IN ('MONTHLY', 'QUARTERLY', 'YEARLY')
        ORDER BY ri.user_id, ri.id
    LOOP
        LOOP
            SELECT * INTO v_template
            FROM recurring_invoices
            WHERE id = r.id
            FOR UPDATE;

            EXIT WHEN NOT FOUND
                  OR NOT v_template.is_active
                  OR v_template.next_invoice_date > CURRENT_DATE;

            BEGIN
                PERFORM public.draft_invoice_from_template(r.id, v_template.next_invoice_date);
            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'draft_due_recurring_invoices: template % skipped: %', r.id, SQLERRM;
                EXIT;
            END;

            v_total := v_total + 1;
            v_counts := jsonb_set(
                v_counts,
                ARRAY[r.user_id::text],
                to_jsonb(COALESCE((v_counts ->> r.user_id::text)::integer, 0) + 1)
            );
        END LOOP;
    END LOOP;

    FOR v_ws, v_n IN
        SELECT key, value::integer FROM jsonb_each_text(v_counts)
    LOOP
        PERFORM public.emit_notifications(
            v_ws::uuid,
            NULL,
            public.workspace_admin_uids(v_ws::uuid),
            'recurring_invoices_drafted',
            CASE WHEN v_n = 1 THEN '1 recurring invoice drafted'
                 ELSE v_n || ' recurring invoices drafted' END,
            'Review and send them from Finance → Invoices.',
            'invoice',
            NULL,
            '/finance/invoices'
        );
    END LOOP;

    RETURN v_total;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.mark_proposal_viewed(p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  UPDATE proposals
  SET
    first_viewed_at = CASE WHEN first_viewed_at IS NULL THEN now() ELSE first_viewed_at END,
    status          = CASE WHEN status = 'SENT' THEN 'VIEWED' ELSE status END,
    updated_at      = now()
  WHERE share_token = p_token
    AND status NOT IN ('ACCEPTED', 'DECLINED', 'ARCHIVED');
END;
$function$
;

CREATE OR REPLACE FUNCTION public.request_proposal_changes(p_token text, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace_user_id uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  UPDATE proposals
  SET
    status                  = 'CHANGES_REQUESTED',
    changes_requested_at    = now(),
    changes_requested_notes = p_notes,
    updated_at               = now()
  WHERE share_token = p_token
    AND status NOT IN ('ACCEPTED', 'DECLINED', 'ARCHIVED')
  RETURNING prospect_id INTO v_prospect_id;

  IF v_prospect_id IS NOT NULL THEN
    SELECT status, user_id INTO v_prospect_status, v_workspace_user_id
    FROM prospects WHERE id = v_prospect_id;

    IF v_prospect_status IS NOT NULL
       AND v_prospect_status NOT IN ('CHANGES_REQUESTED', 'PROPOSAL_ACCEPTED', 'CONTRACT_SENT', 'WON', 'LOST') THEN
      UPDATE prospects
      SET status = 'CHANGES_REQUESTED', updated_at = now()
      WHERE id = v_prospect_id;

      INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
      VALUES (
        v_prospect_id,
        v_workspace_user_id,
        'status_change',
        'Status changed from ' || public.prospect_status_label(v_prospect_status) ||
          ' to Changes Requested (client requested changes to the proposal)',
        now(),
        jsonb_build_object(
          'from_status', v_prospect_status,
          'to_status', 'CHANGES_REQUESTED',
          'trigger', 'request_proposal_changes'
        )
      );
    END IF;
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.submit_review_decision(p_token text, p_decision text, p_feedback text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_version_id uuid;
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('APPROVE', 'REQUEST_REVISIONS') THEN
    RAISE EXCEPTION 'A review decision is APPROVE or REQUEST_REVISIONS, not %', coalesce(p_decision, 'nothing')
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Locked, so two clicks on the same link can't both decide.
  SELECT post_version_id INTO v_version_id
  FROM share_tokens
  WHERE token = p_token AND expires_at > now() AND is_active = true
  FOR UPDATE;

  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired token';
  END IF;

  -- #262: a Locked workspace's link takes no decisions, and keeps working
  -- once the Plan is renewed.
  PERFORM public.refuse_link_when_locked((
    SELECT c.user_id FROM post_versions pv
    JOIN posts p ON p.id = pv.post_id
    JOIN clients c ON c.id = p.client_id
    WHERE pv.id = v_version_id));

  UPDATE share_tokens SET is_active = false WHERE token = p_token;

  PERFORM public.deliverable_event(
    v_version_id,
    CASE p_decision WHEN 'APPROVE' THEN 'CLIENT_APPROVE' ELSE 'CLIENT_REQUEST_REVISIONS' END,
    jsonb_build_object('feedback', p_feedback));

  RETURN (SELECT status::text FROM post_versions WHERE id = v_version_id);
END;
$function$
;

