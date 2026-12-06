-- #314 (spec #311, ADR 0014 "Prospect Stages"): Proposals move Prospects by
-- the workspace's own Stage order, and the database records every Stage
-- change in the Prospect's history, whoever makes it.
--
--   * A trigger on prospects writes one status_change activity whenever stage
--     changes: from_status / to_status Keys in its metadata, the workspace's
--     Labels in its text. A Proposal function sets a transaction-local reason
--     (tercero.prospect_stage_reason, JSON: trigger, note, reason) just
--     before its move and clears it after; the trigger adds the note to the
--     text and the rest to the metadata.
--   * The four Proposal functions decide by position and Anchor and no
--     longer write activity themselves:
--       sending:           from an open Stage or changes_requested to proposal_sent
--       changes requested: to changes_requested if before it, not won / lost
--       accepted:          to proposal_accepted if before it, not won / lost
--       declined:          to lost unless the Anchor is won or lost
--   * The browser stops logging Stage changes (src/api/prospects.js).

-- ── A Stage's Anchor and position in its workspace ────────────────────────
CREATE FUNCTION public.prospect_stage_anchor(p_workspace uuid, p_key text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT v.anchor FROM public.vocabulary_values v
  WHERE v.user_id = p_workspace AND v.vocabulary = 'prospect_stage' AND v.key = p_key;
$function$;

CREATE FUNCTION public.prospect_stage_position(p_workspace uuid, p_key text)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT v.position FROM public.vocabulary_values v
  WHERE v.user_id = p_workspace AND v.vocabulary = 'prospect_stage' AND v.key = p_key;
$function$;

REVOKE ALL ON FUNCTION public.prospect_stage_anchor(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prospect_stage_position(uuid, text) FROM PUBLIC, anon, authenticated;

-- Whether a Proposal decision moves a Prospect from p_from to p_to: only
-- forwards, and never out of Won or Lost.
CREATE FUNCTION public.prospect_stage_is_before(p_workspace uuid, p_from text, p_to text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(public.prospect_stage_anchor(p_workspace, p_from) NOT IN ('won', 'lost')
                  AND public.prospect_stage_position(p_workspace, p_from)
                      < public.prospect_stage_position(p_workspace, p_to), false);
$function$;

REVOKE ALL ON FUNCTION public.prospect_stage_is_before(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- ── History, kept by the database ─────────────────────────────────────────
-- DEFINER: the Client's link functions and every Role write history alike.
CREATE FUNCTION public.log_prospect_stage_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_reason jsonb := nullif(current_setting('tercero.prospect_stage_reason', true), '')::jsonb;
BEGIN
  INSERT INTO public.prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
  VALUES (
    NEW.id,
    NEW.user_id,
    'status_change',
    'Stage changed from ' || public.prospect_stage_label(NEW.user_id, OLD.stage) ||
      ' to ' || public.prospect_stage_label(NEW.user_id, NEW.stage) ||
      coalesce(' (' || (v_reason->>'note') || ')', ''),
    clock_timestamp(),
    jsonb_build_object('from_status', OLD.stage, 'to_status', NEW.stage)
      || coalesce(v_reason - 'note', '{}'::jsonb)
  );
  RETURN NULL;
END;
$function$;

COMMENT ON FUNCTION public.log_prospect_stage_change() IS
  'Writes the status_change history entry for every change of prospects.stage, with a Proposal function''s reason. #314.';

CREATE TRIGGER log_prospect_stage_change
  AFTER UPDATE OF stage ON public.prospects
  FOR EACH ROW WHEN (OLD.stage IS DISTINCT FROM NEW.stage)
  EXECUTE FUNCTION public.log_prospect_stage_change();

-- Moves a Prospect with a reason for its history entry.
CREATE FUNCTION public.move_prospect_stage(p_prospect_id uuid, p_stage text, p_reason jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev text := current_setting('tercero.prospect_stage_reason', true);
BEGIN
  PERFORM set_config('tercero.prospect_stage_reason', p_reason::text, true);
  UPDATE public.prospects SET stage = p_stage, updated_at = now() WHERE id = p_prospect_id;
  PERFORM set_config('tercero.prospect_stage_reason', coalesce(v_prev, ''), true);
END;
$function$;

REVOKE ALL ON FUNCTION public.move_prospect_stage(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;

-- ── The Proposal functions move by position ───────────────────────────────

CREATE OR REPLACE FUNCTION public.mark_proposal_sent(p_proposal_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_status text;
  v_prospect_id uuid;
  v_stage text;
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

  -- From an open Stage, or Changes requested (a resend after a rework). A
  -- Prospect further along stays put.
  SELECT stage INTO v_stage FROM prospects WHERE id = v_prospect_id FOR UPDATE;
  IF v_stage IS NULL
     OR NOT (public.prospect_stage_anchor(v_workspace, v_stage) = 'open' OR v_stage = 'changes_requested') THEN
    RETURN jsonb_build_object('prospect_id', v_prospect_id, 'advanced', false);
  END IF;

  PERFORM public.move_prospect_stage(v_prospect_id, 'proposal_sent',
    jsonb_build_object('trigger', 'mark_proposal_sent', 'note', 'proposal sent'));
  RETURN jsonb_build_object('prospect_id', v_prospect_id, 'advanced', true);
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
  v_stage text;
  v_workspace uuid;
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
    SELECT stage, user_id INTO v_stage, v_workspace FROM prospects WHERE id = v_prospect_id FOR UPDATE;
    IF public.prospect_stage_is_before(v_workspace, v_stage, 'changes_requested') THEN
      PERFORM public.move_prospect_stage(v_prospect_id, 'changes_requested',
        jsonb_build_object('trigger', 'request_proposal_changes',
                           'note', 'client requested changes to the proposal'));
    END IF;
  END IF;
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
  v_stage text;
  v_workspace uuid;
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
    SELECT stage, user_id INTO v_stage, v_workspace FROM prospects WHERE id = v_prospect_id FOR UPDATE;
    IF public.prospect_stage_is_before(v_workspace, v_stage, 'proposal_accepted') THEN
      PERFORM public.move_prospect_stage(v_prospect_id, 'proposal_accepted',
        jsonb_build_object('trigger', 'accept_proposal', 'note', 'client accepted the proposal'));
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
  v_stage text;
  v_workspace uuid;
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
    SELECT stage, user_id INTO v_stage, v_workspace FROM prospects WHERE id = v_prospect_id FOR UPDATE;
    IF v_stage IS NOT NULL AND coalesce(public.prospect_stage_anchor(v_workspace, v_stage), '') NOT IN ('won', 'lost') THEN
      PERFORM public.move_prospect_stage(v_prospect_id, 'lost',
        jsonb_build_object('trigger', 'decline_proposal',
                           'note', 'client declined the proposal' ||
                             CASE WHEN p_reason IS NOT NULL AND p_reason <> '' THEN ': ' || p_reason ELSE '' END,
                           'reason', p_reason));
    END IF;
  END IF;
END;
$function$;
