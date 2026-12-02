-- #235 (spec #232, E6): Tercero's database functions use agency_profile,
-- agency_plan and agency_usage instead of the agency_subscriptions
-- compatibility view. Each read or write goes to the table that owns the
-- column; signatures, SECURITY DEFINER/INVOKER, search_path and grants are
-- unchanged (CREATE OR REPLACE keeps them), and so is every caller's result.
--
--   plan:    deletion request/cancel, client limit, recurring-invoice gate,
--            get_my_agency_user_id, storage_workspace_for, chat gating,
--            join_team's seat limit and chat flag, branding flags
--   profile: agency name and logos in the review/proposal/campaign/invite RPCs
--   usage:   the storage counter and the recurring invoice number
--   signup:  handle_new_user_subscription inserts one row per table
--
-- Generated from pg_get_functiondef with one exact replacement per reference;
-- supabase/tests/agency_split.test.sql fails if any public function (other
-- than the view's own write trigger) or policy still names the view.

CREATE OR REPLACE FUNCTION public.cancel_workspace_deletion()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> get_my_agency_user_id() THEN
    RAISE EXCEPTION 'Only the workspace owner can cancel deletion';
  END IF;
  UPDATE public.agency_plan
     SET scheduled_for_deletion_at = NULL, updated_at = now()
   WHERE user_id = auth.uid();
END;
$function$;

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
    RAISE EXCEPTION 'No active subscription found for this user.';
  END IF;

  -- C. NULL max_clients means unlimited (Trial/Quantum) — skip the count check entirely.
  IF current_plan_limit IS NOT NULL THEN
    SELECT count(*) INTO current_client_count
    FROM public.clients
    WHERE user_id = NEW.user_id
    AND is_internal = false; -- crucial: ignores their internal agency

    IF current_client_count >= current_plan_limit THEN
      RAISE EXCEPTION 'Upgrade Required: You have reached the limit of % clients for your plan.', current_plan_limit;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION public.draft_invoice_from_template(p_template_id uuid, p_issue_date date)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_template record;
    v_next_num integer;
    v_invoice_number text;
    v_issue_date date := p_issue_date;
    v_due_date date;
    v_next_billing_date date;
    v_invoice_id UUID;
BEGIN
    SELECT * INTO v_template
    FROM recurring_invoices
    WHERE id = p_template_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Template not found';
    END IF;

    -- Invoice counter (atomic)
    UPDATE agency_usage
    SET next_invoice_number = next_invoice_number + 1
    WHERE user_id = v_template.user_id
    RETURNING (next_invoice_number - 1) INTO v_next_num;

    v_invoice_number := 'INV-' || TO_CHAR(v_issue_date, 'YYYY') || '-' || LPAD(COALESCE(v_next_num, 1)::text, 3, '0');

    -- Due date from the payment terms
    v_due_date := v_issue_date;
    IF v_template.payment_terms = 'Net 15' THEN
        v_due_date := v_issue_date + INTERVAL '15 days';
    ELSIF v_template.payment_terms = 'Net 30' THEN
        v_due_date := v_issue_date + INTERVAL '30 days';
    ELSIF v_template.payment_terms = 'Net 60' THEN
        v_due_date := v_issue_date + INTERVAL '60 days';
    END IF;

    -- Next billing date: one cycle on from the template's current one
    v_next_billing_date := COALESCE(v_template.next_invoice_date, CURRENT_DATE);
    IF v_template.billing_cycle = 'MONTHLY' THEN
        v_next_billing_date := v_next_billing_date + INTERVAL '1 month';
    ELSIF v_template.billing_cycle = 'QUARTERLY' THEN
        v_next_billing_date := v_next_billing_date + INTERVAL '3 months';
    ELSIF v_template.billing_cycle = 'YEARLY' THEN
        v_next_billing_date := v_next_billing_date + INTERVAL '1 year';
    END IF;

    INSERT INTO invoices (
        user_id, client_id, invoice_number, status, issue_date, due_date,
        category, subtotal, total, notes, payment_terms
    ) VALUES (
        v_template.user_id, v_template.client_id, v_invoice_number, 'DRAFT', v_issue_date, v_due_date,
        v_template.category, v_template.amount, v_template.amount, v_template.notes, v_template.payment_terms
    ) RETURNING id INTO v_invoice_id;

    INSERT INTO invoice_items (
        invoice_id, description, quantity, unit_price, total
    ) VALUES (
        v_invoice_id, COALESCE(v_template.description, v_template.category), 1, v_template.amount, v_template.amount
    );

    UPDATE recurring_invoices
    SET next_invoice_date = v_next_billing_date,
        last_generated_at = NOW()
    WHERE id = p_template_id;

    RETURN v_invoice_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_agency_branding_by_token(p_token text)
 RETURNS TABLE(agency_name text, logo_url text, logo_horizontal_url text, primary_color text, branding_agency_sidebar boolean, branding_powered_by boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    s.agency_name,
    s.logo_url,
    s.logo_horizontal_url,
    s.primary_color,
    pl.branding_agency_sidebar,
    pl.branding_powered_by
  FROM public.share_tokens st
  JOIN public.post_versions pv ON pv.id = st.post_version_id
  JOIN public.clients c        ON c.id  = pv.client_id
  JOIN public.agency_profile s ON s.user_id = c.user_id
  JOIN public.agency_plan pl ON pl.user_id = c.user_id
  WHERE st.token = p_token
    AND st.expires_at > now()
    AND st.is_active = true;
$function$;

CREATE OR REPLACE FUNCTION public.get_campaign_by_review_token(p_token uuid)
 RETURNS TABLE(campaign_id uuid, campaign_name text, goal text, agency_name text, logo_url text, branding_agency_sidebar boolean, branding_powered_by boolean, posts jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    c.id,
    c.name,
    c.goal,
    ags.agency_name,
    ags.logo_url,
    pl.branding_agency_sidebar,
    pl.branding_powered_by,
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'post_id',        p.id,
          'title',          pv.title,
          'content',        pv.content,
          'platform',       pv.platform,
          'target_date',    pv.target_date,
          'media_urls',     pv.media_urls,
          'status',         pv.status,
          'version_number', pv.version_number,
          'review_token',   st.token
        ) ORDER BY pv.target_date NULLS LAST
      ) FILTER (WHERE pv.status = 'PENDING_APPROVAL'),
      '[]'::jsonb
    )
  FROM campaigns c
  JOIN agency_profile ags ON ags.user_id = c.user_id
  JOIN agency_plan pl ON pl.user_id = c.user_id
  LEFT JOIN posts p ON p.campaign_id = c.id
  LEFT JOIN post_versions pv ON pv.id = p.current_version_id
  LEFT JOIN LATERAL (
    SELECT token FROM share_tokens
    WHERE post_version_id = pv.id
      AND expires_at > now()
      AND is_active = true
    ORDER BY created_at DESC
    LIMIT 1
  ) st ON true
  WHERE c.review_token = p_token
    AND c.review_token_active = true
  GROUP BY c.id, ags.agency_name, ags.logo_url, pl.branding_agency_sidebar, pl.branding_powered_by;
$function$;

CREATE OR REPLACE FUNCTION public.get_invite_by_token(p_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_invite              agency_invites%rowtype;
  v_agency_name         text;
  v_logo_url            text;
  v_logo_horizontal_url text;
begin
  select * into v_invite
  from agency_invites
  where token = p_token
    and expires_at > now();

  if not found then
    return json_build_object('valid', false, 'error', 'This invite link is invalid or has expired.');
  end if;

  select agency_name, logo_url, logo_horizontal_url
  into v_agency_name, v_logo_url, v_logo_horizontal_url
  from agency_profile where user_id = v_invite.agency_user_id;

  return json_build_object(
    'valid',               true,
    'agency_name',         v_agency_name,
    'logo_url',            v_logo_url,
    'logo_horizontal_url', v_logo_horizontal_url,
    'system_role',         coalesce(v_invite.system_role, 'member')
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_agency_user_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(
    (SELECT user_id FROM agency_plan WHERE user_id = auth.uid()),
    (SELECT agency_user_id FROM agency_members
     WHERE member_user_id = auth.uid() AND is_active = true
     LIMIT 1)
  )
$function$;

CREATE OR REPLACE FUNCTION public.get_proposal_by_token(p_token text)
 RETURNS TABLE(id uuid, agency_user_id uuid, client_id uuid, prospect_name text, prospect_email text, title text, status text, introduction text, scope_notes text, notes text, payment_terms text, contract_duration text, valid_until date, share_token text, first_viewed_at timestamp with time zone, sent_at timestamp with time zone, accepted_at timestamp with time zone, declined_at timestamp with time zone, decline_reason text, created_at timestamp with time zone, updated_at timestamp with time zone, agency_name text, logo_url text, logo_horizontal_url text, branding_agency_sidebar boolean, branding_powered_by boolean, client_name text, line_items jsonb, proposal_type text, file_url text, total_value numeric)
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
    ) AS total_value
  FROM proposals p
  JOIN  agency_profile sub ON sub.user_id = p.agency_user_id
  JOIN  agency_plan pl ON pl.user_id = p.agency_user_id
  LEFT JOIN clients c            ON c.id = p.client_id
  WHERE p.share_token = p_token;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user_subscription()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF (NEW.raw_user_meta_data->>'invite_token') IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- One row per table for the new Workspace (spec #232); the profile and
  -- usage start from their defaults.
  INSERT INTO public.agency_plan (
    user_id, plan_name, trial_ends_at, max_clients, max_storage_bytes,
    max_team_members, branding_agency_sidebar, branding_powered_by,
    finance_recurring_invoices, finance_subscriptions, finance_accrual,
    calendar_export, documents_collections, campaigns, reports, chat,
    proposals_limit, extra_client_price_inr, extra_seat_price_inr, billing_cycle
  )
  VALUES (
    NEW.id, 'trial', NOW() + INTERVAL '14 days', NULL, 214748364800,
    NULL, TRUE, FALSE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE,
    NULL, NULL, NULL, 'monthly'
  );
  INSERT INTO public.agency_profile (user_id) VALUES (NEW.id);
  INSERT INTO public.agency_usage (user_id) VALUES (NEW.id);

  INSERT INTO public.agency_members (agency_user_id, member_user_id, system_role, permissions)
  VALUES (NEW.id, NEW.id, 'owner', '{"documents":"manage"}'::jsonb)
  ON CONFLICT (agency_user_id, member_user_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_chat_enabled_for_workspace(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(chat, false)
  from public.agency_plan
  where user_id = p_workspace_id;
$function$;

CREATE OR REPLACE FUNCTION public.join_team(p_token text, p_first_name text, p_last_name text, p_mobile_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_invite      agency_invites%rowtype;
  v_member_uid  uuid := auth.uid();
  v_system_role text;
  v_permissions jsonb;
  v_sub         agency_plan%rowtype;
  v_seat_count  int;
  v_inserted    int;
  v_first_name  text := trim(p_first_name);
  v_last_name   text := trim(p_last_name);
  v_mobile      text := nullif(trim(coalesce(p_mobile_number, '')), '');
begin
  if v_member_uid is null then
    return jsonb_build_object('error', 'Not authenticated');
  end if;

  select * into v_invite from agency_invites
  where token = p_token and expires_at > now();

  if not found then
    return jsonb_build_object('error', 'This invite link is no longer valid. Ask your workspace owner for a new one.');
  end if;

  v_system_role := coalesce(v_invite.system_role, 'member');
  v_permissions := case v_system_role
    when 'admin' then '{"documents":"manage"}'::jsonb
    else              coalesce(v_invite.permissions, '{"documents":"view"}'::jsonb)
  end;

  select * into v_sub from agency_plan where user_id = v_invite.agency_user_id;
  if v_sub.max_team_members is not null then
    select count(*) into v_seat_count from agency_members
    where agency_user_id = v_invite.agency_user_id and is_active = true;
    if v_seat_count >= v_sub.max_team_members then
      return jsonb_build_object('error', 'TEAM_SEAT_LIMIT_REACHED');
    end if;
  end if;

  insert into agency_members (agency_user_id, member_user_id, system_role, permissions)
  values (v_invite.agency_user_id, v_member_uid, v_system_role, v_permissions)
  on conflict (agency_user_id, member_user_id) do nothing;

  get diagnostics v_inserted = row_count;

  -- Best-effort: never let chat block someone joining the team.
  if coalesce(v_sub.chat, false) then
    begin
      perform public.ensure_workspace_channel();
    exception when others then
      null;  -- self-heals on the member's first visit to /chat
    end;
  end if;

  update auth.users
  set raw_user_meta_data = raw_user_meta_data || jsonb_build_object(
    'first_name', v_first_name, 'last_name', v_last_name,
    'full_name', v_first_name || ' ' || v_last_name)
    -- Only written when supplied: the field is optional, and a blank retry
    -- must not wipe a number the person already has.
    || case when v_mobile is null then '{}'::jsonb
            else jsonb_build_object('mobile_number', v_mobile) end
  where id = v_member_uid;

  if v_inserted = 1 then
    update agency_invites
    set use_count   = use_count + 1,
        accepted_at = coalesce(accepted_at, now())
    where id = v_invite.id;

    perform public.emit_notifications(
      v_invite.agency_user_id, v_member_uid,
      public.workspace_admin_uids(v_invite.agency_user_id),
      'team_member_joined', 'New team member joined',
      trim(v_first_name || ' ' || v_last_name) || ' joined your workspace',
      'team', null, '/team');
  end if;

  return jsonb_build_object(
    'success', true,
    'agency_user_id', v_invite.agency_user_id,
    -- false when the person had already joined on this link before, so the
    -- caller can skip the welcome email.
    'is_new_member', v_inserted = 1
  );
end $function$;

CREATE OR REPLACE FUNCTION public.request_workspace_deletion()
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_when timestamptz;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> get_my_agency_user_id() THEN
    RAISE EXCEPTION 'Only the workspace owner can schedule deletion';
  END IF;
  v_when := now() + interval '14 days';
  UPDATE public.agency_plan
     SET scheduled_for_deletion_at = v_when, updated_at = now()
   WHERE user_id = auth.uid();
  RETURN v_when;
END;
$function$;

CREATE OR REPLACE FUNCTION public.storage_workspace_for(p_owner uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    (select s.user_id from public.agency_plan s where s.user_id = p_owner),
    (select m.agency_user_id from public.agency_members m
      where m.member_user_id = p_owner
      order by m.is_active desc, m.joined_at desc
      limit 1)
  )
$function$;

CREATE OR REPLACE FUNCTION public.update_storage_usage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_ws uuid;
begin
  if TG_OP in ('DELETE', 'UPDATE') and OLD.owner is not null then
    v_ws := public.storage_workspace_for(OLD.owner);
    if v_ws is not null then
      update public.agency_usage
      set current_storage_used = greatest(0, coalesce(current_storage_used, 0)
                                 - coalesce((OLD.metadata->>'size')::bigint, 0))
      where user_id = v_ws;
    end if;
  end if;

  if TG_OP in ('INSERT', 'UPDATE') and NEW.owner is not null then
    v_ws := public.storage_workspace_for(NEW.owner);
    if v_ws is not null then
      update public.agency_usage
      set current_storage_used = coalesce(current_storage_used, 0)
                                 + coalesce((NEW.metadata->>'size')::bigint, 0)
      where user_id = v_ws;
    end if;
  end if;

  return null;
end;
$function$;

-- The client-limit policy on clients reads the Plan's max_clients.
ALTER POLICY clients_enforce_limit ON public.clients
  WITH CHECK ((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT count(*) AS count
   FROM clients c
  WHERE (c.user_id = (SELECT get_my_agency_user_id()))) < (SELECT agency_plan.max_clients
   FROM agency_plan
  WHERE (agency_plan.user_id = (SELECT get_my_agency_user_id())))));
