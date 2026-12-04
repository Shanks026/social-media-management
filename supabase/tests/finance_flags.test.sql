-- #258 (ADR 0009): Recurring invoices and Recurring expenses need their Plan
-- flags in the database. Without finance_recurring_invoices, creating or
-- editing a Recurring invoice is refused with
-- plan_feature:finance_recurring_invoices; without finance_subscriptions, the
-- same for Recurring expenses. Existing rows stay readable (and deletable)
-- after a downgrade, and the drafting job skips a Workspace without the flag.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/finance_flags.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, client c1111111….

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

-- One of each while the Plan has both features.
UPDATE agency_plan SET finance_recurring_invoices = true, finance_subscriptions = true
WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO recurring_invoices (user_id, client_id, amount, category, description, billing_cycle, next_invoice_date, payment_terms)
VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 1000, 'Retainer', 'Kept', 'MONTHLY', CURRENT_DATE, 'Net 15');
INSERT INTO expenses (user_id, name, cost, billing_cycle, next_billing_date)
VALUES ('11111111-1111-4111-8111-111111111111', 'Kept tool', 20, 'MONTHLY', CURRENT_DATE + 10);

-- With the flags, the Admin can create and edit both.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
UPDATE recurring_invoices SET amount = 1100 WHERE description = 'Kept';
INSERT INTO expenses (user_id, name, cost, billing_cycle, next_billing_date)
VALUES ('11111111-1111-4111-8111-111111111111', 'Second tool', 5, 'MONTHLY', CURRENT_DATE + 5);
RESET ROLE;

-- ── Downgraded: neither feature ───────────────────────────────────────────
UPDATE agency_plan SET finance_recurring_invoices = false, finance_subscriptions = false
WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO recurring_invoices (user_id, client_id, amount, category, description, billing_cycle, next_invoice_date, payment_terms)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 500, 'Retainer', 'New', 'MONTHLY', CURRENT_DATE, 'Net 15')$q$,
  'plan_feature:finance_recurring_invoices', 'a Recurring invoice was created without the feature');
SELECT pg_temp.expect_key(
  $q$UPDATE recurring_invoices SET amount = 1 WHERE description = 'Kept'$q$,
  'plan_feature:finance_recurring_invoices', 'a Recurring invoice was edited without the feature');
SELECT pg_temp.expect_key(
  $q$INSERT INTO expenses (user_id, name, cost, billing_cycle, next_billing_date)
     VALUES ('11111111-1111-4111-8111-111111111111', 'New tool', 9, 'MONTHLY', CURRENT_DATE)$q$,
  'plan_feature:finance_subscriptions', 'a Recurring expense was created without the feature');
SELECT pg_temp.expect_key(
  $q$UPDATE expenses SET cost = 1 WHERE name = 'Kept tool'$q$,
  'plan_feature:finance_subscriptions', 'a Recurring expense was edited without the feature');
-- Reads still work, and deleting is allowed.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM recurring_invoices WHERE description = 'Kept')
     OR NOT EXISTS (SELECT 1 FROM expenses WHERE name = 'Kept tool') THEN
    RAISE EXCEPTION 'FAIL: existing rows aren''t readable after a downgrade';
  END IF;
END $$;
DELETE FROM expenses WHERE name = 'Second tool';
RESET ROLE;

-- The drafting job creates nothing for a Workspace without the feature.
DO $$
DECLARE v_before int := (SELECT count(*) FROM invoices WHERE user_id = '11111111-1111-4111-8111-111111111111');
BEGIN
  PERFORM public.draft_due_recurring_invoices();
  IF (SELECT count(*) FROM invoices WHERE user_id = '11111111-1111-4111-8111-111111111111') <> v_before THEN
    RAISE EXCEPTION 'FAIL: the drafting job billed a Workspace without the feature';
  END IF;
END $$;

ROLLBACK;
\echo 'finance_flags: all assertions passed'
