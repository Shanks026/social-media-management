-- Invoice numbering race: the app read agency_usage.next_invoice_number,
-- inserted the invoice, then wrote the number + 1 back. Two people creating
-- invoices at once read the same number, and a failed item insert left the
-- counter behind. create_invoice() takes the number with one atomic UPDATE
-- and inserts the invoice and its items in the same transaction.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/create_invoice.test.sql

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Fixture: the counter starts at 41.
UPDATE agency_usage SET next_invoice_number = 41
WHERE user_id = '11111111-1111-4111-8111-111111111111';

-- ── The shape of the function ──────────────────────────────────────────────
DO $$
DECLARE f regprocedure := to_regprocedure('public.create_invoice(jsonb, jsonb)');
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'FAIL: public.create_invoice(jsonb, jsonb) does not exist'; END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = f) THEN
    RAISE EXCEPTION 'FAIL: create_invoice must be SECURITY INVOKER (ADR 0008), so RLS decides';
  END IF;
  IF has_function_privilege('anon', f, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute create_invoice';
  END IF;
  IF NOT has_function_privilege('authenticated', f, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated cannot execute create_invoice';
  END IF;
END $$;

-- ── An Admin creates two invoices: consecutive numbers, in the Workspace ──
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE made ON COMMIT DROP AS
SELECT * FROM public.create_invoice(
  jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'due_date', '2027-01-15',
                     'notes', 'Thanks', 'category', '', 'user_id', '99999999-9999-4999-8999-999999999999',
                     'invoice_number', 'INV-HACK-001', 'status', 'PAID', 'subtotal', 1),
  jsonb_build_array(
    jsonb_build_object('description', 'Retainer', 'quantity', 2, 'unit_price', 500),
    jsonb_build_object('description', 'Reels', 'quantity', 3, 'unit_price', 120.5, 'transaction_id', '')));
INSERT INTO made
SELECT * FROM public.create_invoice(
  jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'due_date', '2027-01-15'),
  '[]'::jsonb);
RESET ROLE;

DO $$
DECLARE a record; b record; yr text := to_char(CURRENT_DATE, 'YYYY');
BEGIN
  SELECT * INTO a FROM made WHERE notes = 'Thanks';
  SELECT * INTO b FROM made WHERE notes IS NULL;
  IF a.invoice_number <> 'INV-' || yr || '-041' OR b.invoice_number <> 'INV-' || yr || '-042' THEN
    RAISE EXCEPTION 'FAIL: numbers were % and %, expected INV-%-041 and -042', a.invoice_number, b.invoice_number, yr;
  END IF;
  IF (SELECT next_invoice_number FROM agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 43 THEN
    RAISE EXCEPTION 'FAIL: the counter did not advance to 43';
  END IF;
  -- The caller can't choose the workspace, the number, the status or the totals.
  IF a.user_id <> '11111111-1111-4111-8111-111111111111' OR a.status <> 'DRAFT'
     OR a.subtotal <> 1361.5 OR a.total <> 1361.5 OR a.category IS NOT NULL
     OR a.issue_date <> CURRENT_DATE OR a.due_date <> '2027-01-15' THEN
    RAISE EXCEPTION 'FAIL: the invoice row is wrong: %', row_to_json(a);
  END IF;
  IF (SELECT count(*) FROM invoice_items WHERE invoice_id = a.id) <> 2
     OR (SELECT sum(total) FROM invoice_items WHERE invoice_id = a.id) <> 1361.5
     OR EXISTS (SELECT 1 FROM invoice_items WHERE invoice_id = a.id AND transaction_id IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL: the line items were not inserted as given';
  END IF;
  IF b.total <> 0 OR EXISTS (SELECT 1 FROM invoice_items WHERE invoice_id = b.id) THEN
    RAISE EXCEPTION 'FAIL: an invoice with no items should total 0 and have none';
  END IF;
END $$;

-- ── A failed item insert takes nothing: no invoice, counter unchanged ──────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$
DECLARE failed boolean := false;
BEGIN
  BEGIN
    PERFORM public.create_invoice(
      jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'due_date', '2027-01-15', 'notes', 'broken'),
      jsonb_build_array(jsonb_build_object('description', NULL, 'quantity', 1, 'unit_price', 10)));
  EXCEPTION WHEN not_null_violation THEN failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: an item with no description was accepted'; END IF;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM invoices WHERE notes = 'broken') THEN
    RAISE EXCEPTION 'FAIL: a failed create left its invoice behind';
  END IF;
  IF (SELECT next_invoice_number FROM agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 43 THEN
    RAISE EXCEPTION 'FAIL: a failed create advanced the counter';
  END IF;
END $$;

-- ── A Member without finance access is refused and burns no number ────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$
DECLARE refused boolean := false;
BEGIN
  BEGIN
    PERFORM public.create_invoice(
      jsonb_build_object('client_id', 'c1111111-1111-4111-8111-111111111111', 'due_date', '2027-01-15'),
      '[]'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN refused := true;
  END;
  IF NOT refused THEN RAISE EXCEPTION 'FAIL: a Member without finance access created an invoice'; END IF;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT next_invoice_number FROM agency_usage WHERE user_id = '11111111-1111-4111-8111-111111111111') <> 43 THEN
    RAISE EXCEPTION 'FAIL: a refused create advanced the counter';
  END IF;
END $$;

\echo 'create_invoice: all assertions passed'
ROLLBACK;
