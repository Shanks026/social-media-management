-- #282 (ADR 0009): invoice fields lock by status, for every caller.
--   DRAFT            everything changes, line items included
--   SENT | OVERDUE   client, issue date, totals and line items are fixed
--                    (field_locked:client, :issue_date, :items); due date,
--                    payment terms, notes, category, Campaign and the move to
--                    PAID or VOID stay open
--   PAID | VOID      every change refused (field_locked:<first changed field>)
-- invoice_editable_fields(status) is the list the trigger reads; the invoice
-- form's editableFields() mirrors it (src/tests/domain/invoiceFieldDrift.test.js).
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/invoice_field_locks.test.sql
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

CREATE TEMP TABLE inv (k text PRIMARY KEY, id uuid);
GRANT ALL ON inv TO authenticated;

-- ── create_invoice still makes a DRAFT with its items, in one go ──────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO inv SELECT 'a', (public.create_invoice(
  jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'category', 'Retainer', 'due_date', (CURRENT_DATE + 15)::text),
  '[{"description": "Posts", "quantity": 2, "unit_price": 100}]'::jsonb)).id;
INSERT INTO inv SELECT 'b', (public.create_invoice(
  jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'category', 'Retainer', 'due_date', (CURRENT_DATE + 15)::text),
  '[{"description": "Reels", "quantity": 1, "unit_price": 50}]'::jsonb)).id;
DO $$ BEGIN
  IF (SELECT count(*) FROM invoice_items WHERE invoice_id = (SELECT id FROM inv WHERE k = 'a')) <> 1 THEN
    RAISE EXCEPTION 'FAIL: create_invoice didn''t store its line item';
  END IF;
END $$;

-- ── DRAFT: everything changes ─────────────────────────────────────────────
UPDATE invoices SET issue_date = CURRENT_DATE - 1, client_id = client_id, subtotal = 250, total = 250,
                    due_date = CURRENT_DATE + 30, notes = 'draft notes'
WHERE id = (SELECT id FROM inv WHERE k = 'a');
DELETE FROM invoice_items WHERE invoice_id = (SELECT id FROM inv WHERE k = 'a');
INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, total)
SELECT id, 'Posts', 2, 125, 250 FROM inv WHERE k = 'a';
UPDATE invoice_items SET description = 'Posts (edited)' WHERE invoice_id = (SELECT id FROM inv WHERE k = 'a');

-- ── SENT ──────────────────────────────────────────────────────────────────
UPDATE invoices SET status = 'SENT' WHERE id IN (SELECT id FROM inv);

SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET client_id = 'c2222222-2222-4222-8222-222222222222' WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:client', 'a Sent invoice changed client');
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET issue_date = CURRENT_DATE - 7 WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:issue_date', 'a Sent invoice changed issue date');
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET total = 1 WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:items', 'a Sent invoice changed its total');
SELECT pg_temp.expect_key(
  $q$INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, total)
     SELECT id, 'Extra', 1, 1, 1 FROM inv WHERE k = 'a'$q$,
  'field_locked:items', 'a line item was added to a Sent invoice');
SELECT pg_temp.expect_key(
  $q$UPDATE invoice_items SET unit_price = 1 WHERE invoice_id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:items', 'a Sent invoice''s line item was changed');
SELECT pg_temp.expect_key(
  $q$DELETE FROM invoice_items WHERE invoice_id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:items', 'a Sent invoice''s line item was removed');
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET status = 'DRAFT' WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:status', 'a Sent invoice went back to DRAFT');

-- What stays open after sending.
UPDATE invoices
SET due_date = CURRENT_DATE + 45, payment_terms = 'Net 45', notes = 'sent notes',
    category = 'Project Fee', campaign_id = NULL, updated_at = now()
WHERE id = (SELECT id FROM inv WHERE k = 'a');
UPDATE invoices SET status = 'OVERDUE' WHERE id = (SELECT id FROM inv WHERE k = 'a');
UPDATE invoices SET notes = 'overdue notes' WHERE id = (SELECT id FROM inv WHERE k = 'a');
UPDATE invoices SET status = 'PAID', updated_at = now() WHERE id = (SELECT id FROM inv WHERE k = 'a');
UPDATE invoices SET status = 'VOID' WHERE id = (SELECT id FROM inv WHERE k = 'b');

-- ── PAID and VOID: nothing changes ────────────────────────────────────────
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET notes = 'rewrite' WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:notes', 'a Paid invoice changed notes');
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET status = 'SENT' WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:status', 'a Paid invoice changed status');
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET due_date = CURRENT_DATE WHERE id = (SELECT id FROM inv WHERE k = 'b')$q$,
  'field_locked:due_date', 'a Void invoice changed due date');
SELECT pg_temp.expect_key(
  $q$UPDATE invoice_items SET description = 'x' WHERE invoice_id = (SELECT id FROM inv WHERE k = 'b')$q$,
  'field_locked:items', 'a Void invoice''s line item was changed');
RESET ROLE;

-- Every caller: no signed-in user either.
SELECT set_config('request.jwt.claims', '', true);
SELECT pg_temp.expect_key(
  $q$UPDATE invoices SET client_id = 'c2222222-2222-4222-8222-222222222222' WHERE id = (SELECT id FROM inv WHERE k = 'a')$q$,
  'field_locked:client', 'the service role rewrote a Paid invoice');

-- Deleting a Sent invoice takes its items with it.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO inv SELECT 'c', (public.create_invoice(
  jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'category', 'Retainer', 'due_date', (CURRENT_DATE + 15)::text),
  '[{"description": "One", "quantity": 1, "unit_price": 1}]'::jsonb)).id;
UPDATE invoices SET status = 'SENT' WHERE id = (SELECT id FROM inv WHERE k = 'c');
DELETE FROM invoices WHERE id = (SELECT id FROM inv WHERE k = 'c');
RESET ROLE;

ROLLBACK;
\echo 'invoice_field_locks: all assertions passed'
