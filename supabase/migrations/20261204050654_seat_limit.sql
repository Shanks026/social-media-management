-- #256 (ADR 0009): the seat limit holds at both ends.
-- Creating an Invite link is refused with plan_limit:seats when the
-- Workspace's active Members have reached agency_plan.max_team_members (NULL =
-- unlimited; open invites don't count). join_team checks again, to catch the
-- race, and now raises the key instead of returning {error}, which the join
-- page never checked. A Workspace over its limit keeps every Member.

CREATE OR REPLACE FUNCTION public.check_seat_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limit integer;
  v_seats integer;
BEGIN
  SELECT max_team_members INTO v_limit FROM public.agency_plan WHERE user_id = NEW.agency_user_id;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO v_seats
  FROM public.agency_members
  WHERE agency_user_id = NEW.agency_user_id AND is_active = true;
  IF v_seats >= v_limit THEN
    PERFORM public.refuse('plan_limit:seats',
      format('This Plan has %s seats, and all are taken.', v_limit));
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER enforce_seat_limit
  BEFORE INSERT ON public.agency_invites
  FOR EACH ROW EXECUTE FUNCTION public.check_seat_limit();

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

  -- #256: a new seat must fit the Plan. Someone already in the Workspace
  -- re-opening a link takes no new seat. Raised, not returned, so no caller
  -- can mistake a refusal for a join.
  select * into v_sub from agency_plan where user_id = v_invite.agency_user_id;
  if v_sub.max_team_members is not null
     and not exists (select 1 from agency_members
                     where agency_user_id = v_invite.agency_user_id and member_user_id = v_member_uid) then
    select count(*) into v_seat_count from agency_members
    where agency_user_id = v_invite.agency_user_id and is_active = true;
    if v_seat_count >= v_sub.max_team_members then
      perform public.refuse('plan_limit:seats',
        format('This workspace''s Plan has %s seats, and all are taken. Ask the workspace owner to upgrade.', v_sub.max_team_members));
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
