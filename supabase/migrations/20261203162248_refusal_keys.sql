-- #253 (ADR 0009): a refused rule raises SQLSTATE P0001 with a stable key as
-- its message and readable text in its detail. public.refuse() is the one way
-- to raise one. The refusals that existed before the keys move to it: the
-- Client limit and the Deliverable status moves (ADR 0004).
--
-- Also drops clients_enforce_limit. The policy read clients from inside a
-- policy on clients, so Postgres refused every Client insert with "infinite
-- recursion detected in policy"; as a second permissive INSERT policy it never
-- limited anything either. The check_client_limit trigger is the limit.

CREATE OR REPLACE FUNCTION public.refuse(p_key text, p_detail text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = p_key, DETAIL = coalesce(p_detail, '');
END;
$function$;

COMMENT ON FUNCTION public.refuse(text, text) IS
  'Raises a refusal: SQLSTATE P0001, a stable key as the message (plan_limit:*, plan_feature:*, plan_locked, not_allowed, invalid_transition, field_locked:*), readable text as the detail. ADR 0009.';

DROP POLICY clients_enforce_limit ON public.clients;

CREATE OR REPLACE FUNCTION public.approve_internally(p_post_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_post_id uuid; v_workspace_id uuid; v_created_by uuid; v_client_id uuid; v_title text;
  v_prev_flag text;
BEGIN
  PERFORM public.assert_deliverable_admin(p_post_version_id, 'approve a deliverable internally');

  SELECT post_id, created_by, client_id, title
    INTO v_post_id, v_created_by, v_client_id, v_title
  FROM post_versions WHERE id = p_post_version_id;

  v_workspace_id := public.get_my_agency_user_id();

  v_prev_flag := current_setting('tercero.deliverable_transition', true);
  PERFORM set_config('tercero.deliverable_transition', 'on', true);

  UPDATE post_versions SET status = 'READY'
  WHERE id = p_post_version_id AND status = 'SUBMITTED';

  IF NOT FOUND THEN
    PERFORM public.refuse('invalid_transition', format('Only a SUBMITTED deliverable can be approved internally; this one is %s.', (SELECT status FROM post_versions WHERE id = p_post_version_id)));
  END IF;

  PERFORM set_config('tercero.deliverable_transition', coalesce(v_prev_flag, ''), true);

  INSERT INTO approval_events (post_version_id, post_id, actor_id, workspace_user_id, action)
  VALUES (p_post_version_id, v_post_id, auth.uid(), v_workspace_id, 'approved');

  PERFORM public.emit_notifications(
    v_workspace_id, auth.uid(), array[v_created_by],
    'post_status_changed', 'Your deliverable was approved', v_title,
    'post', v_post_id, '/clients/' || v_client_id || '/deliverables/' || v_post_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.deliverable_event(p_version_id uuid, p_event text, p_details jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_rec record;
  v_workspace_id uuid;
  v_from text[];
  v_to text;
  v_action text;
  v_title text;
  v_note text;
  v_date timestamptz;
  v_platform text;
  v_schedules jsonb;
  v_all_published boolean;
  v_social boolean;
  v_per_platform boolean;
  v_client_decision boolean := p_event IN ('CLIENT_APPROVE', 'CLIENT_REQUEST_REVISIONS');
  v_prev_flag text;
  v_now timestamptz := now();
BEGIN
  SELECT pv.id, pv.post_id, pv.client_id, pv.created_by, pv.title, pv.status::text AS status,
         pv.platform, pv.platform_schedules, pv.content
    INTO v_rec
  FROM post_versions pv
  WHERE pv.id = p_version_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deliverable version % not found', p_version_id USING ERRCODE = 'no_data_found';
  END IF;

  v_social := coalesce(cardinality(v_rec.platform), 0) > 0;
  v_per_platform := coalesce(jsonb_typeof(v_rec.platform_schedules) = 'object'
                             AND v_rec.platform_schedules <> '{}'::jsonb, false);

  CASE p_event
    WHEN 'DELIVER' THEN
      v_from := ARRAY['APPROVED']; v_to := 'DELIVERED'; v_action := 'mark delivered';
      v_title := 'Your deliverable was delivered';
    WHEN 'SCHEDULE' THEN
      v_from := ARRAY['DRAFT', 'READY']; v_to := 'SCHEDULED'; v_action := 'schedule';
      v_title := 'Your deliverable was scheduled';
    WHEN 'APPROVE' THEN
      v_from := ARRAY['DRAFT', 'READY']; v_to := 'APPROVED'; v_action := 'approve';
      v_title := 'Your deliverable was approved';
    WHEN 'PUBLISH' THEN
      v_from := ARRAY['SCHEDULED']; v_to := 'PUBLISHED'; v_action := 'publish';
      v_title := 'Your deliverable was published';
    WHEN 'PUBLISH_PLATFORM' THEN
      -- The status moves only when this is the last platform (below).
      v_from := ARRAY['SCHEDULED']; v_to := 'SCHEDULED'; v_action := 'publish';
      v_title := 'Your deliverable was published';
    WHEN 'SEND_FOR_APPROVAL' THEN
      -- DRAFT: an Owner/Admin's own work; READY: a Member's, after internal review.
      v_from := ARRAY['DRAFT', 'READY']; v_to := 'PENDING_APPROVAL'; v_action := 'send for client approval';
      v_title := 'Your deliverable was sent for client approval';
    WHEN 'CLIENT_APPROVE' THEN
      -- The Client's approval: a Social deliverable is then scheduled, a
      -- non-social one is approved and waits to be delivered.
      v_from := ARRAY['PENDING_APPROVAL'];
      v_to := CASE WHEN v_social THEN 'SCHEDULED' ELSE 'APPROVED' END;
      v_action := 'approve';
      v_title := 'Client approved a deliverable';
    WHEN 'CLIENT_REQUEST_REVISIONS' THEN
      v_from := ARRAY['PENDING_APPROVAL']; v_to := 'NEEDS_REVISION'; v_action := 'request revisions on';
      v_title := 'Client requested revisions';
    WHEN 'ARCHIVE' THEN
      -- Who may archive what is archive_deliverable's check; this is the move.
      v_from := ARRAY['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY', 'PENDING_APPROVAL',
                      'NEEDS_REVISION', 'SCHEDULED', 'APPROVED'];
      v_to := 'ARCHIVED'; v_action := 'archive';
      v_title := 'Your deliverable was archived';
    WHEN 'SUPERSEDE' THEN
      -- A new Version replaces this one after the Client asked for revisions
      -- (create_revision_version). A versioning step: nobody is notified.
      v_from := ARRAY['NEEDS_REVISION']; v_to := 'ARCHIVED'; v_action := 'create a new version of';
    ELSE
      RAISE EXCEPTION 'Unknown deliverable event: %', p_event;
  END CASE;

  IF NOT (v_rec.status = ANY (v_from)) THEN
    PERFORM public.refuse('invalid_transition', format('Cannot %s a deliverable that is %s.', v_action, v_rec.status));
  END IF;

  IF p_event = 'SCHEDULE' THEN
    IF NOT v_social THEN
      RAISE EXCEPTION 'Only a Social deliverable can be scheduled; approve this one instead';
    END IF;
    v_date := (p_details ->> 'target_date')::timestamptz;
    IF NOT v_per_platform AND v_date IS NULL THEN
      RAISE EXCEPTION 'Please select a publish date.';
    END IF;
  ELSIF p_event = 'APPROVE' AND v_social THEN
    RAISE EXCEPTION 'Only a non-social deliverable can be approved; schedule this one instead';
  ELSIF p_event = 'PUBLISH_PLATFORM' THEN
    v_platform := p_details ->> 'platform';
    IF NOT v_per_platform THEN
      RAISE EXCEPTION 'This deliverable has one publish date, not per-platform dates; mark the whole deliverable published';
    END IF;
    IF v_platform IS NULL OR NOT (v_rec.platform_schedules ? v_platform) THEN
      RAISE EXCEPTION 'This deliverable is not scheduled on %', coalesce(v_platform, 'that platform');
    END IF;
    IF v_rec.platform_schedules -> v_platform ->> 'published_at' IS NOT NULL THEN
      RAISE EXCEPTION '% is already marked published', v_platform;
    END IF;

    v_schedules := jsonb_set(v_rec.platform_schedules, ARRAY[v_platform, 'published_at'], to_jsonb(v_now));
    v_all_published := NOT EXISTS (
      SELECT 1 FROM jsonb_each(v_schedules) s WHERE s.value ->> 'published_at' IS NULL);
    IF v_all_published THEN
      v_to := 'PUBLISHED';
    END IF;
  ELSIF p_event = 'SEND_FOR_APPROVAL' THEN
    IF nullif(btrim(v_rec.content), '') IS NULL THEN
      RAISE EXCEPTION 'Add content to this deliverable before sending it for approval';
    END IF;
    IF EXISTS (
      SELECT 1 FROM post_versions
      WHERE post_id = v_rec.post_id AND id <> p_version_id
        AND status IN ('PENDING_APPROVAL', 'APPROVED', 'SCHEDULED')
    ) THEN
      RAISE EXCEPTION 'This deliverable already has an active approval lifecycle';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM clients WHERE id = v_rec.client_id AND nullif(btrim(email), '') IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'This client has no email address, so there is nobody to send the approval link to';
    END IF;
  END IF;

  -- The write, with the flag on only for its duration.
  v_prev_flag := current_setting('tercero.deliverable_transition', true);
  PERFORM set_config('tercero.deliverable_transition', 'on', true);

  IF p_event = 'DELIVER' THEN
    v_note := nullif(btrim(p_details ->> 'note'), '');
    UPDATE post_versions
    SET status = v_to,
        admin_notes = coalesce(v_note, admin_notes)
    WHERE id = p_version_id;
  ELSIF p_event = 'SCHEDULE' THEN
    -- A per-platform Deliverable already carries its dates; target_date is
    -- the earliest of them and stays as it is.
    UPDATE post_versions
    SET status = v_to,
        target_date = CASE WHEN v_per_platform THEN target_date ELSE v_date END
    WHERE id = p_version_id;
  ELSIF p_event = 'PUBLISH' THEN
    -- A per-platform Deliverable published as a whole: every platform still
    -- open is published now too.
    UPDATE post_versions
    SET status = v_to,
        published_at = v_now,
        platform_schedules = CASE WHEN v_per_platform THEN (
          SELECT jsonb_object_agg(s.key,
                   CASE WHEN s.value ->> 'published_at' IS NULL
                        THEN s.value || jsonb_build_object('published_at', v_now)
                        ELSE s.value END)
          FROM jsonb_each(platform_schedules) s)
        ELSE platform_schedules END
    WHERE id = p_version_id;
  ELSIF p_event = 'PUBLISH_PLATFORM' THEN
    UPDATE post_versions
    SET platform_schedules = v_schedules,
        status = v_to,
        published_at = CASE WHEN v_all_published THEN v_now ELSE published_at END
    WHERE id = p_version_id;
  ELSIF v_client_decision THEN
    -- The Client's feedback, if any (the approval sends none from the
    -- Campaign review page, and may send some from the single review page).
    UPDATE post_versions
    SET status = v_to,
        client_notes = nullif(btrim(p_details ->> 'feedback'), '')
    WHERE id = p_version_id;
  ELSE
    UPDATE post_versions SET status = v_to WHERE id = p_version_id;
  END IF;

  PERFORM set_config('tercero.deliverable_transition', coalesce(v_prev_flag, ''), true);

  -- Side effects.
  SELECT user_id INTO v_workspace_id FROM clients WHERE id = v_rec.client_id;

  -- The Client hears about every publish, a single platform included. The
  -- edge function skips the internal account and reports a failed send as an
  -- email_failed notification to the Owner/Admins.
  IF p_event IN ('PUBLISH', 'PUBLISH_PLATFORM') THEN
    PERFORM public.queue_edge_function('send-platform-published-email', jsonb_build_object(
      'post_version_id', p_version_id,
      'platform', v_platform,
      'all_published', p_event = 'PUBLISH' OR v_all_published));
  END IF;

  -- SEND_FOR_APPROVAL: the Client gets the review link (the edge function
  -- mints it). A Client decision: the creator gets the agency's email. Either
  -- way the edge function reads the Version from the database.
  IF p_event = 'SEND_FOR_APPROVAL' OR v_client_decision THEN
    PERFORM public.queue_edge_function('send-approval-email', jsonb_build_object(
      'record', jsonb_build_object('id', p_version_id, 'status', v_to)));
  END IF;

  IF v_to = 'ARCHIVED' THEN
    UPDATE share_tokens SET is_active = false
    WHERE post_version_id = p_version_id AND is_active;
  END IF;

  IF p_event = 'SUPERSEDE' THEN
    NULL;
  ELSIF v_client_decision THEN
    -- The Client has no account: no actor. The creator and the Owner hear.
    PERFORM public.emit_notifications(
      v_workspace_id, NULL, ARRAY[v_rec.created_by, v_workspace_id],
      'campaign_reviewed', v_title, v_rec.title,
      'post', v_rec.post_id,
      '/clients/' || v_rec.client_id || '/deliverables/' || v_rec.post_id);
  ELSIF v_to IS DISTINCT FROM v_rec.status THEN
    -- The creator hears when the status moves (emit_notifications drops the actor).
    PERFORM public.emit_notifications(
      v_workspace_id, auth.uid(), ARRAY[v_rec.created_by],
      'post_status_changed', v_title, v_rec.title,
      'post', v_rec.post_id,
      '/clients/' || v_rec.client_id || '/deliverables/' || v_rec.post_id);
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.enforce_post_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_in_transition boolean := coalesce(current_setting('tercero.deliverable_transition', true), '') = 'on';
  allowed text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_in_transition
       AND (NEW.status IS DISTINCT FROM 'DRAFT'
            OR NEW.published_at IS NOT NULL
            OR public.platform_published_at(NEW.platform_schedules) <> '{}'::jsonb) THEN
      PERFORM public.refuse('invalid_transition', format('A new deliverable version starts as an unpublished DRAFT, not %s.', NEW.status));
    END IF;
    RETURN NEW;
  END IF;

  IF NOT v_in_transition
     AND (OLD.status IS DISTINCT FROM NEW.status
          OR OLD.published_at IS DISTINCT FROM NEW.published_at
          OR public.platform_published_at(OLD.platform_schedules)
             IS DISTINCT FROM public.platform_published_at(NEW.platform_schedules)) THEN
    PERFORM public.refuse('not_allowed', 'A deliverable''s status and publish dates change only through its actions (submit, approve, schedule, publish, …), not a direct update.');
  END IF;

  IF OLD.status IS DISTINCT FROM NEW.status THEN
    allowed := CASE OLD.status::text
      WHEN 'DRAFT'             THEN ARRAY['SUBMITTED','PENDING_APPROVAL','SCHEDULED','APPROVED','ARCHIVED']
      WHEN 'SUBMITTED'         THEN ARRAY['READY','CHANGES_REQUESTED','ARCHIVED']
      WHEN 'CHANGES_REQUESTED' THEN ARRAY['SUBMITTED','ARCHIVED']
      WHEN 'READY'             THEN ARRAY['PENDING_APPROVAL','SCHEDULED','APPROVED','ARCHIVED']
      WHEN 'PENDING_APPROVAL'  THEN ARRAY['SCHEDULED','APPROVED','NEEDS_REVISION','ARCHIVED']
      WHEN 'NEEDS_REVISION'    THEN ARRAY['ARCHIVED']
      WHEN 'SCHEDULED'         THEN ARRAY['PUBLISHED','ARCHIVED']
      WHEN 'APPROVED'          THEN ARRAY['DELIVERED','ARCHIVED']
      ELSE                          ARRAY[]::text[]
    END;
    IF NOT (NEW.status::text = ANY (allowed)) THEN
      PERFORM public.refuse('invalid_transition', format('A deliverable can''t move from %s to %s.', OLD.status, NEW.status));
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.request_internal_changes(p_post_version_id uuid, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_post_id uuid; v_workspace_id uuid; v_created_by uuid; v_client_id uuid; v_title text;
  v_prev_flag text;
BEGIN
  PERFORM public.assert_deliverable_admin(p_post_version_id, 'request changes on a deliverable');

  SELECT post_id, created_by, client_id, title
    INTO v_post_id, v_created_by, v_client_id, v_title
  FROM post_versions WHERE id = p_post_version_id;

  v_workspace_id := public.get_my_agency_user_id();

  v_prev_flag := current_setting('tercero.deliverable_transition', true);
  PERFORM set_config('tercero.deliverable_transition', 'on', true);

  UPDATE post_versions SET status = 'CHANGES_REQUESTED', admin_notes = p_notes
  WHERE id = p_post_version_id AND status = 'SUBMITTED';

  IF NOT FOUND THEN
    PERFORM public.refuse('invalid_transition', format('Changes can only be requested on a SUBMITTED deliverable; this one is %s.', (SELECT status FROM post_versions WHERE id = p_post_version_id)));
  END IF;

  PERFORM set_config('tercero.deliverable_transition', coalesce(v_prev_flag, ''), true);

  INSERT INTO approval_events (post_version_id, post_id, actor_id, workspace_user_id, action, notes)
  VALUES (p_post_version_id, v_post_id, auth.uid(), v_workspace_id, 'changes_requested', p_notes);

  PERFORM public.emit_notifications(
    v_workspace_id, auth.uid(), array[v_created_by],
    'post_status_changed', 'Changes requested on your deliverable', coalesce(p_notes, v_title),
    'post', v_post_id, '/clients/' || v_client_id || '/deliverables/' || v_post_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.submit_for_internal_approval(p_post_version_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_post_id uuid; v_workspace_id uuid; v_created_by uuid; v_client_id uuid; v_title text;
  v_prev_flag text;
BEGIN
  SELECT post_id, created_by, client_id, title
    INTO v_post_id, v_created_by, v_client_id, v_title
  FROM post_versions WHERE id = p_post_version_id;

  IF v_created_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only submit your own deliverables';
  END IF;

  v_workspace_id := public.get_my_agency_user_id();

  v_prev_flag := current_setting('tercero.deliverable_transition', true);
  PERFORM set_config('tercero.deliverable_transition', 'on', true);

  UPDATE post_versions SET status = 'SUBMITTED', submitted_by = auth.uid()
  WHERE id = p_post_version_id AND status IN ('DRAFT', 'CHANGES_REQUESTED');

  IF NOT FOUND THEN
    PERFORM public.refuse('invalid_transition', format('Only a DRAFT or CHANGES_REQUESTED deliverable can be submitted; this one is %s.', (SELECT status FROM post_versions WHERE id = p_post_version_id)));
  END IF;

  PERFORM set_config('tercero.deliverable_transition', coalesce(v_prev_flag, ''), true);

  INSERT INTO approval_events (post_version_id, post_id, actor_id, workspace_user_id, action)
  VALUES (p_post_version_id, v_post_id, auth.uid(), v_workspace_id, 'submitted');

  PERFORM public.emit_notifications(
    v_workspace_id, auth.uid(), public.workspace_admin_uids(v_workspace_id),
    'post_status_changed', 'New deliverable submitted for review', v_title,
    'post', v_post_id, '/clients/' || v_client_id || '/deliverables/' || v_post_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.check_client_limit()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  current_plan_limit INTEGER;
  has_subscription BOOLEAN;
  current_client_count INTEGER;
BEGIN
  -- CASE 1: If it's an INTERNAL client, just let it pass.
  IF NEW.is_internal = true THEN
    RETURN NEW;
  END IF;

  -- CASE 2: It's a PAYING CLIENT. Check the limit.

  -- A. Get the user's limit from their Plan (agency_plan), and whether a row exists at all
  -- (distinct from max_clients being NULL, which means "unlimited" on Trial/Quantum).
  SELECT true, max_clients INTO has_subscription, current_plan_limit
  FROM public.agency_plan
  WHERE user_id = NEW.user_id;

  -- B. If no subscription row at all, block everything (Safety Net)
  IF has_subscription IS NULL THEN
    PERFORM public.refuse('plan_locked', 'This workspace has no Plan.');
  END IF;

  -- C. NULL max_clients means unlimited (Trial/Quantum) — skip the count check entirely.
  IF current_plan_limit IS NOT NULL THEN
    SELECT count(*) INTO current_client_count
    FROM public.clients
    WHERE user_id = NEW.user_id
    AND is_internal = false; -- crucial: ignores their internal agency

    IF current_client_count >= current_plan_limit THEN
      PERFORM public.refuse('plan_limit:clients', format('This Plan''s limit is %s Clients.', current_plan_limit));
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

