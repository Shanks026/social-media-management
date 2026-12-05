-- #275 (ADR 0009): every Role capability holds in the database. Each
-- capability that resolveCapabilities() (src/lib/permissions.js) returns has a
-- case here, marked "-- capability: <name>", where a Member is refused and an
-- Owner or Admin succeeds, by the policy, trigger or function that enforces it.
-- src/tests/lib/capabilityContract.test.js fails when a capability has no
-- marker. The other markers:
--   "-- known gap: <name> (#n)"      not yet enforced; that ticket closes it
--   "-- outside sql: <name> — <why>" enforced somewhere SQL can't reach
--   "-- role identifier: <name>"     names a Role, isn't a rule
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/capability_contract.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…
-- (documents: view), client c1111111…; e1…0001 is a DRAFT Deliverable.

-- role identifier: isOwner
-- role identifier: isAdmin
-- role identifier: isTeamMember
-- outside sql: canBilling — the agency's own Tercero subscription: the renewal-request edge function, Owner-only screens; it writes nothing in public

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Runs p_sql as p_uid and says whether it went through. A refusal of any kind
-- (RLS, a trigger, a function's check) counts as refused.
CREATE FUNCTION pg_temp.allowed(p_uid uuid, p_sql text) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act_as(p_uid);
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql;
    EXECUTE 'RESET ROLE';
    RETURN true;
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RETURN false;
  END;
END $$;

-- The capability: refused for the Member, allowed for p_allowed_uid.
CREATE FUNCTION pg_temp.capability(p_name text, p_sql text,
  p_allowed_uid uuid DEFAULT '22222222-2222-4222-8222-222222222222') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp.allowed('33333333-3333-4333-8333-333333333333', p_sql) THEN
    RAISE EXCEPTION 'FAIL: % — a Member did it: %', p_name, p_sql;
  END IF;
  IF NOT pg_temp.allowed(p_allowed_uid, p_sql) THEN
    RAISE EXCEPTION 'FAIL: % — the Owner/Admin was refused: %', p_name, p_sql;
  END IF;
END $$;

-- ── The shared refusal (refuse_unless_role) ───────────────────────────────
-- Statement triggers on two scratch tables: one Owner/Admin, one Owner-only.
CREATE TABLE public.t275_admin_only (x int);
CREATE TABLE public.t275_owner_only (x int);
GRANT ALL ON public.t275_admin_only, public.t275_owner_only TO authenticated;
CREATE TRIGGER t BEFORE INSERT ON public.t275_admin_only
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('admin');
CREATE TRIGGER t BEFORE INSERT ON public.t275_owner_only
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('owner');

DO $$
DECLARE v_state text; v_message text;
BEGIN
  PERFORM pg_temp.act_as('33333333-3333-4333-8333-333333333333');
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.t275_admin_only VALUES (1);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;
  RESET ROLE;
  IF v_state IS DISTINCT FROM 'P0001' OR v_message IS DISTINCT FROM 'not_allowed' THEN
    RAISE EXCEPTION 'FAIL: refuse_unless_role(admin) let a Member through or refused oddly (% %)', v_state, v_message;
  END IF;
END $$;
SELECT pg_temp.capability('refuse_unless_role(admin)', 'INSERT INTO public.t275_admin_only VALUES (1)');
DO $$ BEGIN
  IF pg_temp.allowed('22222222-2222-4222-8222-222222222222', 'INSERT INTO public.t275_owner_only VALUES (1)') THEN
    RAISE EXCEPTION 'FAIL: refuse_unless_role(owner) let an Admin through';
  END IF;
END $$;
SELECT pg_temp.capability('refuse_unless_role(owner)', 'INSERT INTO public.t275_owner_only VALUES (1)',
  '11111111-1111-4111-8111-111111111111');
-- No signed-in caller (cron, service role): not this trigger's call.
SELECT set_config('request.jwt.claims', '', true);
INSERT INTO public.t275_owner_only VALUES (1);
DROP TABLE public.t275_admin_only, public.t275_owner_only;

-- ── The capabilities ──────────────────────────────────────────────────────

-- capability: canCreateClients
SELECT pg_temp.capability('canCreateClients',
  $q$INSERT INTO clients (name, status, user_id, email)
     VALUES ('Contract client', 'ACTIVE', '11111111-1111-4111-8111-111111111111', 'c@example.com')$q$);

-- capability: canCreateCampaigns
SELECT pg_temp.capability('canCreateCampaigns',
  $q$INSERT INTO campaigns (user_id, client_id, name)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'Contract campaign')$q$);

-- capability: finance
SELECT pg_temp.capability('finance',
  $q$INSERT INTO expenses (user_id, name, cost, billing_cycle, next_billing_date)
     VALUES ('11111111-1111-4111-8111-111111111111', 'Contract tool', 5, 'MONTHLY', CURRENT_DATE)$q$);

-- capability: proposals
SELECT pg_temp.capability('proposals',
  $q$INSERT INTO proposals (agency_user_id, title) VALUES ('11111111-1111-4111-8111-111111111111', 'Contract proposal')$q$);

-- capability: prospects
SELECT pg_temp.capability('prospects',
  $q$INSERT INTO prospects (user_id, business_name) VALUES ('11111111-1111-4111-8111-111111111111', 'Contract lead')$q$);

-- capability: canManageTeam
SELECT pg_temp.capability('canManageTeam',
  $q$INSERT INTO agency_invites (agency_user_id, expires_at) VALUES ('11111111-1111-4111-8111-111111111111', now() + interval '7 days')$q$,
  '11111111-1111-4111-8111-111111111111');

-- capability: canSendDeliverables
SELECT pg_temp.capability('canSendDeliverables',
  $q$SELECT public.send_post_for_approval('e1000000-0000-4000-8000-000000000001')$q$);

-- capability: canAssignTasks
-- Assigning someone else on create is Owner/Admin. (Handing off a Task you
-- already have a hand in is a separate rule, reassign_task's participant check.)
SELECT pg_temp.capability('canAssignTasks',
  format($q$INSERT INTO tasks (workspace_id, created_by, title, assigned_to)
            VALUES ('11111111-1111-4111-8111-111111111111', %L, 'Contract task', '33333333-3333-4333-8333-333333333333')$q$,
         '22222222-2222-4222-8222-222222222222'));
-- (created_by must be the caller, so the Member's attempt uses their own id.)
DO $$ BEGIN
  IF pg_temp.allowed('33333333-3333-4333-8333-333333333333',
       $q$INSERT INTO tasks (workspace_id, created_by, title, assigned_to)
          VALUES ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333',
                  'Contract task', '22222222-2222-4222-8222-222222222222')$q$) THEN
    RAISE EXCEPTION 'FAIL: canAssignTasks — a Member assigned a Task to someone else';
  END IF;
END $$;

-- capability: documents
SELECT pg_temp.capability('documents',
  $q$INSERT INTO client_documents (user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
             'Contract doc', 'x.pdf', '11111111-1111-4111-8111-111111111111/x.pdf', 10, 'application/pdf')$q$);

-- capability: viewConfidentialDocs
INSERT INTO client_documents (id, user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type, is_confidential)
VALUES ('d0275000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
        'Secret', 's.pdf', '11111111-1111-4111-8111-111111111111/s.pdf', 10, 'application/pdf', true);
SELECT pg_temp.capability('viewConfidentialDocs',
  $q$DO $d$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM client_documents WHERE id = 'd0275000-0000-4000-8000-000000000001') THEN
         RAISE EXCEPTION 'hidden';
       END IF;
     END $d$$q$);

-- capability: hasDocuments
-- A Member whose document level is 'none' sees no documents at all.
UPDATE agency_members SET permissions = '{"documents": "none"}'
WHERE member_user_id = '33333333-3333-4333-8333-333333333333';
INSERT INTO client_documents (id, user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type)
VALUES ('d0275000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
        'Open', 'o.pdf', '11111111-1111-4111-8111-111111111111/o.pdf', 10, 'application/pdf');
SELECT pg_temp.capability('hasDocuments',
  $q$DO $d$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM client_documents WHERE id = 'd0275000-0000-4000-8000-000000000002') THEN
         RAISE EXCEPTION 'hidden';
       END IF;
     END $d$$q$);
UPDATE agency_members SET permissions = '{"documents": "view"}'
WHERE member_user_id = '33333333-3333-4333-8333-333333333333';

-- capability: reports
UPDATE agency_plan SET reports = true WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.capability('reports',
  $q$SELECT public.get_client_report('c1111111-1111-4111-8111-111111111111')$q$);

-- capability: canEditWorkspace
SELECT pg_temp.capability('canEditWorkspace',
  $q$UPDATE agency_profile SET description = 'Contract' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  '11111111-1111-4111-8111-111111111111');
-- An Admin is refused too: the Agency profile is the Owner's.
DO $$ BEGIN
  IF pg_temp.allowed('22222222-2222-4222-8222-222222222222',
       $q$UPDATE agency_profile SET description = 'Contract' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$) THEN
    RAISE EXCEPTION 'FAIL: canEditWorkspace — an Admin edited the Agency profile';
  END IF;
END $$;

-- capability: canEditInvoiceSignatory
SELECT pg_temp.capability('canEditInvoiceSignatory',
  $q$UPDATE agency_profile SET signatory_name = 'Someone' WHERE user_id = '11111111-1111-4111-8111-111111111111'$q$,
  '11111111-1111-4111-8111-111111111111');

ROLLBACK;
\echo 'capability_contract: all assertions passed'
