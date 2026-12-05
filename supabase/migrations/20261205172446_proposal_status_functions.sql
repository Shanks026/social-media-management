-- #281 (ADR 0004, ADR 0009): Proposal statuses move only through database
-- functions, the way Deliverable statuses do.
--
-- enforce_proposal_status_transition (BEFORE INSERT OR UPDATE OF status, per
-- row, every caller):
--   * a new Proposal starts as DRAFT, else invalid_transition;
--   * a status change without the transaction-local flag
--     tercero.proposal_transition is refused with not_allowed;
--   * with the flag, a move outside the table is invalid_transition:
--       DRAFT | CHANGES_REQUESTED → SENT
--       SENT → VIEWED
--       SENT | VIEWED → ACCEPTED | DECLINED | CHANGES_REQUESTED
--       any status but ARCHIVED → ARCHIVED   (one-way: nothing leaves it)
--
-- The functions that set the flag:
--   mark_proposal_sent(id)  Owner/Admin. Sends, and moves the linked Prospect
--                           to PROPOSAL_SENT when it is still before it,
--                           logging the move, in the same transaction (this
--                           leaves src/api/proposals.js).
--   archive_proposal(id)    Owner/Admin. One-way.
--   mark_proposal_viewed, accept_proposal, decline_proposal,
--   request_proposal_changes   the Client, by link token. The three decisions
--                           now act only on a SENT or VIEWED Proposal, as the
--                           review page already does; on anything else they
--                           do nothing, as they did on a decided one.
--
-- With nothing able to leave ARCHIVED, the Proposal limit (#255) now counts
-- only new Proposals.

-- ── The guard ──────────────────────────────────────────────────────────────
CREATE FUNCTION public.enforce_proposal_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_in_transition boolean := coalesce(current_setting('tercero.proposal_transition', true), '') = 'on';
  allowed text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_in_transition AND NEW.status IS DISTINCT FROM 'DRAFT' THEN
      PERFORM public.refuse('invalid_transition', format('A new Proposal starts as DRAFT, not %s.', NEW.status));
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF NOT v_in_transition THEN
    PERFORM public.refuse('not_allowed', 'A Proposal''s status changes only through its actions (send, archive, or the Client''s link), not a direct update.');
  END IF;

  allowed := CASE OLD.status
    WHEN 'DRAFT'             THEN ARRAY['SENT','ARCHIVED']
    WHEN 'CHANGES_REQUESTED' THEN ARRAY['SENT','ARCHIVED']
    WHEN 'SENT'              THEN ARRAY['VIEWED','ACCEPTED','DECLINED','CHANGES_REQUESTED','ARCHIVED']
    WHEN 'VIEWED'            THEN ARRAY['ACCEPTED','DECLINED','CHANGES_REQUESTED','ARCHIVED']
    WHEN 'ACCEPTED'          THEN ARRAY['ARCHIVED']
    WHEN 'DECLINED'          THEN ARRAY['ARCHIVED']
    ELSE                          ARRAY[]::text[]
  END;
  IF NOT (NEW.status = ANY (allowed)) THEN
    PERFORM public.refuse('invalid_transition', format('A Proposal can''t move from %s to %s.', OLD.status, NEW.status));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER enforce_proposal_status_transition
  BEFORE INSERT OR UPDATE OF status ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_proposal_status_transition();

-- ── Owner/Admin ────────────────────────────────────────────────────────────
-- Refuses unless the caller is an Owner/Admin of the Proposal's workspace.
CREATE FUNCTION public.assert_proposal_admin(p_proposal_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_workspace_admin()
     OR NOT EXISTS (SELECT 1 FROM proposals
                    WHERE id = p_proposal_id AND agency_user_id = public.get_my_agency_user_id()) THEN
    PERFORM public.refuse('not_allowed', 'Only an Owner or Admin can send or archive a Proposal.');
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.assert_proposal_admin(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.mark_proposal_sent(p_proposal_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_status text;
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace uuid;
BEGIN
  PERFORM public.assert_proposal_admin(p_proposal_id);

  SELECT status, prospect_id, agency_user_id INTO v_status, v_prospect_id, v_workspace
  FROM proposals WHERE id = p_proposal_id FOR UPDATE;
  IF v_status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN
    PERFORM public.refuse('invalid_transition', format('A Proposal can''t move from %s to SENT.', v_status));
  END IF;

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals SET status = 'SENT', sent_at = now(), updated_at = now()
  WHERE id = p_proposal_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

  IF v_prospect_id IS NULL THEN
    RETURN jsonb_build_object('prospect_id', NULL, 'advanced', false);
  END IF;

  -- The stages before PROPOSAL_SENT (STAGES_BEFORE_PROPOSAL_SENT in
  -- src/lib/domain/prospectStatus.js). A Prospect further along stays put.
  SELECT status INTO v_prospect_status FROM prospects WHERE id = v_prospect_id FOR UPDATE;
  IF v_prospect_status IS NULL
     OR v_prospect_status NOT IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'DISCOVERY_CALL', 'CHANGES_REQUESTED') THEN
    RETURN jsonb_build_object('prospect_id', v_prospect_id, 'advanced', false);
  END IF;

  UPDATE prospects SET status = 'PROPOSAL_SENT', updated_at = now() WHERE id = v_prospect_id;
  INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
  VALUES (
    v_prospect_id, v_workspace, 'status_change',
    'Status changed from ' || public.prospect_status_label(v_prospect_status) || ' to Proposal Sent',
    now(),
    jsonb_build_object('from_status', v_prospect_status, 'to_status', 'PROPOSAL_SENT',
                       'trigger', 'mark_proposal_sent')
  );
  RETURN jsonb_build_object('prospect_id', v_prospect_id, 'advanced', true);
END;
$function$;

CREATE FUNCTION public.archive_proposal(p_proposal_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
BEGIN
  PERFORM public.assert_proposal_admin(p_proposal_id);
  IF (SELECT status FROM proposals WHERE id = p_proposal_id) = 'ARCHIVED' THEN
    PERFORM public.refuse('invalid_transition', 'A Proposal can''t move from ARCHIVED to ARCHIVED.');
  END IF;

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals SET status = 'ARCHIVED', updated_at = now() WHERE id = p_proposal_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_proposal_sent(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.archive_proposal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_proposal_sent(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_proposal(uuid) TO authenticated;

-- ── The Client's link functions set the flag ──────────────────────────────
CREATE OR REPLACE FUNCTION public.mark_proposal_viewed(p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    first_viewed_at = CASE WHEN first_viewed_at IS NULL THEN now() ELSE first_viewed_at END,
    status          = CASE WHEN status = 'SENT' THEN 'VIEWED' ELSE status END,
    updated_at      = now()
  WHERE share_token = p_token
    AND status NOT IN ('ACCEPTED', 'DECLINED', 'ARCHIVED');
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_proposal(p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace_user_id uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    status      = 'ACCEPTED',
    accepted_at = now(),
    updated_at  = now()
  WHERE share_token = p_token
    AND status IN ('SENT', 'VIEWED')
  RETURNING prospect_id INTO v_prospect_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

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
$function$;

CREATE OR REPLACE FUNCTION public.decline_proposal(p_token text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace_user_id uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    status         = 'DECLINED',
    declined_at    = now(),
    decline_reason = p_reason,
    updated_at     = now()
  WHERE share_token = p_token
    AND status IN ('SENT', 'VIEWED')
  RETURNING prospect_id INTO v_prospect_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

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
$function$;

CREATE OR REPLACE FUNCTION public.request_proposal_changes(p_token text, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_prospect_id uuid;
  v_prospect_status text;
  v_workspace_user_id uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    status                  = 'CHANGES_REQUESTED',
    changes_requested_at    = now(),
    changes_requested_notes = p_notes,
    updated_at               = now()
  WHERE share_token = p_token
    AND status IN ('SENT', 'VIEWED')
  RETURNING prospect_id INTO v_prospect_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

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
$function$;
