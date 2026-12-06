-- #319 (spec #317, ADR 0014): Custom field definitions. Each workspace defines
-- its own fields per record type (Clients, Prospects, Deliverables). Members
-- read them; only an Owner or Admin writes them (not_allowed), only on a Plan
-- with the custom_fields flag (plan_feature:custom_fields), never while Locked
-- (plan_locked). A field's Key, record type and type never change; the Key is
-- made from the Label when omitted and de-duplicated. reorder_custom_fields
-- reorders in one statement. Signup (Trial) and the Superadmin's plan change
-- set the flag by Plan.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/custom_field_definitions.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333….

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

CREATE FUNCTION pg_temp.expect_key(p_sql text, p_key text, p_fail text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_state text; v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;
  IF v_state IS NULL THEN RAISE EXCEPTION 'FAIL: % (it went through)', p_fail; END IF;
  IF v_state <> 'P0001' OR v_message <> p_key THEN
    RAISE EXCEPTION 'FAIL: % (refused with % "%" instead of %)', p_fail, v_state, v_message, p_key;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_key(text, text, text) TO authenticated;

-- Start from no fields (a developer may have made some locally).
DELETE FROM custom_field_definitions WHERE user_id = '11111111-1111-4111-8111-111111111111';

CREATE FUNCTION pg_temp.field(p_type text, p_key text) RETURNS public.custom_field_definitions
LANGUAGE sql AS $$
  SELECT * FROM public.custom_field_definitions
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND record_type = p_type AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.field(text, text) TO authenticated;

-- The seeded workspace is on a Trial, so it has the flag.
DO $$ BEGIN
  IF NOT (SELECT custom_fields FROM agency_plan WHERE user_id = '11111111-1111-4111-8111-111111111111') THEN
    RAISE EXCEPTION 'FAIL: a Trial workspace was not backfilled with custom_fields';
  END IF;
END $$;

-- ── The Owner defines fields; Keys come from Labels ───────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
INSERT INTO custom_field_definitions (user_id, record_type, label, type)
VALUES ('11111111-1111-4111-8111-111111111111', 'client', 'Contract value', 'money'),
       ('11111111-1111-4111-8111-111111111111', 'client', 'Renewal date', 'date'),
       ('11111111-1111-4111-8111-111111111111', 'client', 'Contract  Value!', 'number'),
       ('11111111-1111-4111-8111-111111111111', 'prospect', 'Contract value', 'money');
DO $$ BEGIN
  IF (pg_temp.field('client', 'contract_value')).type IS DISTINCT FROM 'money'
     OR (pg_temp.field('client', 'contract_value_2')).type IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'FAIL: Keys were not made from Labels and de-duplicated per record type';
  END IF;
  IF (pg_temp.field('prospect', 'contract_value')).key IS NULL THEN
    RAISE EXCEPTION 'FAIL: the same Key could not be used on another record type';
  END IF;
  IF (pg_temp.field('client', 'contract_value')).position >= (pg_temp.field('client', 'renewal_date')).position THEN
    RAISE EXCEPTION 'FAIL: a new field did not go to the end of its record type';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$INSERT INTO custom_field_definitions (user_id, record_type, label, type)
     VALUES ('11111111-1111-4111-8111-111111111111', 'campaign', 'Budget', 'money')$q$,
  'not_allowed', 'a field was defined for a record type without Custom fields');

-- Label and description change; Key, record type and type don't.
UPDATE custom_field_definitions SET label = 'Annual value', description = 'Signed contract, per year'
WHERE id = (pg_temp.field('client', 'contract_value')).id;
SELECT pg_temp.expect_key(
  $q$UPDATE custom_field_definitions SET type = 'number' WHERE id = (pg_temp.field('client', 'contract_value')).id$q$,
  'not_allowed', 'a field changed type');
SELECT pg_temp.expect_key(
  $q$UPDATE custom_field_definitions SET key = 'value' WHERE id = (pg_temp.field('client', 'contract_value')).id$q$,
  'not_allowed', 'a field changed Key');
SELECT pg_temp.expect_key(
  $q$UPDATE custom_field_definitions SET record_type = 'prospect' WHERE id = (pg_temp.field('client', 'renewal_date')).id$q$,
  'not_allowed', 'a field moved to another record type');

-- Reorder in one statement, within the positions the fields hold.
SELECT public.reorder_custom_fields(ARRAY[
  (pg_temp.field('client', 'renewal_date')).id,
  (pg_temp.field('client', 'contract_value_2')).id,
  (pg_temp.field('client', 'contract_value')).id]);
DO $$ BEGIN
  IF NOT ((pg_temp.field('client', 'renewal_date')).position < (pg_temp.field('client', 'contract_value_2')).position
          AND (pg_temp.field('client', 'contract_value_2')).position < (pg_temp.field('client', 'contract_value')).position) THEN
    RAISE EXCEPTION 'FAIL: reorder_custom_fields did not reorder';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$SELECT public.reorder_custom_fields(ARRAY[(pg_temp.field('client', 'renewal_date')).id, (pg_temp.field('prospect', 'contract_value')).id])$q$,
  'not_allowed', 'fields of two record types were reordered together');

-- Archive, restore, delete.
UPDATE custom_field_definitions SET is_archived = true WHERE id = (pg_temp.field('client', 'renewal_date')).id;
UPDATE custom_field_definitions SET is_archived = false WHERE id = (pg_temp.field('client', 'renewal_date')).id;
DELETE FROM custom_field_definitions WHERE id = (pg_temp.field('client', 'contract_value_2')).id;
RESET ROLE;

-- ── The Admin writes too; a Member reads only ─────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO custom_field_definitions (user_id, record_type, label, type)
VALUES ('11111111-1111-4111-8111-111111111111', 'deliverable', 'Brief', 'url');
RESET ROLE;

SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF (SELECT count(*) FROM custom_field_definitions) <> 4 THEN
    RAISE EXCEPTION 'FAIL: a Member does not read the workspace''s fields';
  END IF;
END $$;
SELECT pg_temp.expect_key(
  $q$INSERT INTO custom_field_definitions (user_id, record_type, label, type)
     VALUES ('11111111-1111-4111-8111-111111111111', 'prospect', 'Budget', 'money')$q$,
  'not_allowed', 'a Member defined a field');
SELECT pg_temp.expect_key(
  $q$UPDATE custom_field_definitions SET label = 'X' WHERE id = (pg_temp.field('deliverable', 'brief')).id$q$,
  'not_allowed', 'a Member renamed a field');
RESET ROLE;

-- ── Without the Plan flag ─────────────────────────────────────────────────
UPDATE agency_plan SET custom_fields = false WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO custom_field_definitions (user_id, record_type, label, type)
     VALUES ('11111111-1111-4111-8111-111111111111', 'client', 'Budget', 'money')$q$,
  'plan_feature:custom_fields', 'a field was defined without the Plan flag');
SELECT pg_temp.expect_key(
  $q$UPDATE custom_field_definitions SET label = 'Y' WHERE id = (pg_temp.field('deliverable', 'brief')).id$q$,
  'plan_feature:custom_fields', 'a field was renamed without the Plan flag');
DO $$ BEGIN
  IF (SELECT count(*) FROM custom_field_definitions) <> 4 THEN
    RAISE EXCEPTION 'FAIL: fields stopped being readable without the Plan flag';
  END IF;
END $$;
RESET ROLE;
UPDATE agency_plan SET custom_fields = true WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- ── A Locked workspace can't write ────────────────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO custom_field_definitions (user_id, record_type, label, type)
     VALUES ('11111111-1111-4111-8111-111111111111', 'client', 'Budget', 'money')$q$,
  'plan_locked', 'a Locked workspace defined a field');
RESET ROLE;
UPDATE agency_plan SET trial_ends_at = now() + interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- ── Signup and the Superadmin set the flag by Plan ────────────────────────
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
VALUES ('77777777-7777-4777-8777-777777777777', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+cf319@resend.dev', '{}'::jsonb);
DO $$ BEGIN
  IF NOT (SELECT custom_fields FROM agency_plan WHERE user_id = '77777777-7777-4777-8777-777777777777') THEN
    RAISE EXCEPTION 'FAIL: a new Trial workspace has no custom_fields';
  END IF;
END $$;

INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('88888888-8888-4888-8888-888888888888', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+superadmin@resend.dev');
UPDATE agency_members SET system_role = 'superadmin'
WHERE member_user_id = '88888888-8888-4888-8888-888888888888';
INSERT INTO agency_members (agency_user_id, member_user_id, system_role)
SELECT '88888888-8888-4888-8888-888888888888', '88888888-8888-4888-8888-888888888888', 'superadmin'
WHERE NOT EXISTS (SELECT 1 FROM agency_members WHERE member_user_id = '88888888-8888-4888-8888-888888888888');

SELECT pg_temp.act_as('88888888-8888-4888-8888-888888888888');
SET LOCAL ROLE authenticated;
DO $$
DECLARE w constant uuid := '77777777-7777-4777-8777-777777777777'; r agency_plan;
BEGIN
  r := admin.admin_update_subscription(w, '{"plan_name": "ignite"}');
  IF r.custom_fields THEN
    RAISE EXCEPTION 'FAIL: moving to Ignite kept custom_fields';
  END IF;
  r := admin.admin_update_subscription(w, '{"custom_fields": true}');
  IF NOT r.custom_fields THEN
    RAISE EXCEPTION 'FAIL: the Superadmin could not turn custom_fields on for one agency';
  END IF;
  r := admin.admin_update_subscription(w, '{"plan_name": "ignite"}');
  r := admin.admin_update_subscription(w, '{"plan_name": "velocity"}');
  IF NOT r.custom_fields THEN
    RAISE EXCEPTION 'FAIL: moving to Velocity did not turn custom_fields on';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
