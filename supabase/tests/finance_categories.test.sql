-- #304 (spec #301, ADR 0014): finance categories come from the workspace's
-- finance_category Vocabulary. Transactions, invoices, Recurring invoices and
-- Recurring expenses store Keys; a trigger refuses (invalid_vocabulary_value)
-- a Key the workspace doesn't have, an archived Key on a new record or a
-- change, and a Key whose Anchor doesn't fit: income for invoices, Recurring
-- invoices and income transactions; expense for expense transactions and
-- Recurring expenses. A record keeping an archived Key still saves other
-- edits, and a used category can't be deleted. The migration rewrote stored
-- display text to Keys (rewrite_finance_categories_to_keys()).
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/finance_categories.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…;
-- its Acme Coffee client c1111111….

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

CREATE FUNCTION pg_temp.value_id(p_key text) RETURNS uuid
LANGUAGE sql AS $$
  SELECT id FROM public.vocabulary_values
  WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'finance_category' AND key = p_key;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.value_id(text) TO authenticated;

-- One record per column, each written by the Owner below.
-- t_tx(kind) = $1: an INSERT of an INCOME or EXPENSE transaction with category $2.
CREATE FUNCTION pg_temp.insert_sql(p_table text, p_category text) RETURNS text
LANGUAGE sql AS $$
  SELECT CASE p_table
    WHEN 'income' THEN format($q$INSERT INTO transactions (user_id, type, amount, category, status)
      VALUES ('11111111-1111-4111-8111-111111111111', 'INCOME', 10, %L, 'PAID')$q$, p_category)
    WHEN 'expense' THEN format($q$INSERT INTO transactions (user_id, type, amount, category, status)
      VALUES ('11111111-1111-4111-8111-111111111111', 'EXPENSE', 10, %L, 'PAID')$q$, p_category)
    WHEN 'invoices' THEN format($q$INSERT INTO invoices (user_id, client_id, invoice_number, due_date, category)
      VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
              'INV-T-' || gen_random_uuid(), CURRENT_DATE + 15, %L)$q$, p_category)
    WHEN 'recurring_invoices' THEN format($q$INSERT INTO recurring_invoices (user_id, client_id, amount, category, billing_cycle, next_invoice_date)
      VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 10, %L, 'MONTHLY', CURRENT_DATE + 30)$q$, p_category)
    WHEN 'expenses' THEN format($q$INSERT INTO expenses (user_id, name, cost, billing_cycle, next_billing_date, category)
      VALUES ('11111111-1111-4111-8111-111111111111', 'Tool', 10, 'MONTHLY', CURRENT_DATE + 30, %L)$q$, p_category)
  END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.insert_sql(text, text) TO authenticated;

-- Another workspace with a category of its own.
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data) VALUES
  ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'delivered+outsider@resend.dev', '{}');
INSERT INTO vocabulary_values (user_id, vocabulary, key, label, anchor)
VALUES ('99999999-9999-4999-8999-999999999999', 'finance_category', 'bank_fees', 'Bank fees', 'expense'),
       ('99999999-9999-4999-8999-999999999999', 'finance_category', 'grants', 'Grants', 'income');

-- ── The columns are registered, and the old CHECKs are gone ───────────────
DO $$ BEGIN
  IF (SELECT count(*) FROM public.vocabulary_references
      WHERE vocabulary = 'finance_category'
        AND (table_name::text, key_column::text) IN (('transactions', 'category'), ('invoices', 'category'),
                                                     ('recurring_invoices', 'category'), ('expenses', 'category'))) <> 4 THEN
    RAISE EXCEPTION 'FAIL: the four finance category columns are not registered in vocabulary_references';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname IN ('invoices_category_check', 'recurring_invoices_category_check')) THEN
    RAISE EXCEPTION 'FAIL: an old category CHECK is still there';
  END IF;
END $$;

-- ── Each column takes a fitting Key and refuses the rest ──────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('income',             'monthly_retainer', 'ad_spend_media_buying', 'grants'),
    ('expense',            'ad_spend_media_buying', 'monthly_retainer', 'bank_fees'),
    ('invoices',           'retainer', 'other_expense', 'grants'),
    ('recurring_invoices', 'project_fee', 'taxes_legal', 'grants'),
    ('expenses',           'saas_marketing_tools', 'other_income', 'bank_fees')
  ) AS t(tbl, fits, wrong_anchor, elsewhere)
  LOOP
    EXECUTE pg_temp.insert_sql(c.tbl, c.fits);
    PERFORM pg_temp.expect_key(pg_temp.insert_sql(c.tbl, 'not_a_category'),
      'invalid_vocabulary_value', c.tbl || ': an unknown Key went in');
    PERFORM pg_temp.expect_key(pg_temp.insert_sql(c.tbl, 'Monthly Retainer'),
      'invalid_vocabulary_value', c.tbl || ': a display string went in');
    PERFORM pg_temp.expect_key(pg_temp.insert_sql(c.tbl, c.elsewhere),
      'invalid_vocabulary_value', c.tbl || ': another workspace''s Key went in');
    PERFORM pg_temp.expect_key(pg_temp.insert_sql(c.tbl, c.wrong_anchor),
      'invalid_vocabulary_value', c.tbl || ': a Key of the other Anchor went in');
  END LOOP;
END $$;

-- Changing to a Key that doesn't fit is refused too, and so is flipping a
-- transaction to the other type under the same category.
SELECT pg_temp.expect_key(
  $q$UPDATE transactions SET category = 'taxes_legal' WHERE category = 'monthly_retainer'$q$,
  'invalid_vocabulary_value', 'an income transaction was moved to an expense category');
SELECT pg_temp.expect_key(
  $q$UPDATE transactions SET type = 'EXPENSE' WHERE category = 'monthly_retainer'$q$,
  'invalid_vocabulary_value', 'an income transaction became an expense under an income category');
UPDATE transactions SET category = 'setup_onboarding' WHERE category = 'monthly_retainer';
UPDATE transactions SET category = 'monthly_retainer' WHERE category = 'setup_onboarding';

-- ── Archived Keys: kept on old records, refused on new ones ───────────────
UPDATE vocabulary_values SET is_archived = true
WHERE id IN (pg_temp.value_id('monthly_retainer'), pg_temp.value_id('ad_spend_media_buying'),
             pg_temp.value_id('retainer'), pg_temp.value_id('project_fee'), pg_temp.value_id('saas_marketing_tools'));

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('income', 'monthly_retainer'), ('expense', 'ad_spend_media_buying'), ('invoices', 'retainer'),
    ('recurring_invoices', 'project_fee'), ('expenses', 'saas_marketing_tools')
  ) AS t(tbl, archived)
  LOOP
    PERFORM pg_temp.expect_key(pg_temp.insert_sql(c.tbl, c.archived),
      'invalid_vocabulary_value', c.tbl || ': an archived Key went on a new record');
  END LOOP;
END $$;

UPDATE transactions SET amount = 20 WHERE category IN ('monthly_retainer', 'ad_spend_media_buying');
UPDATE invoices SET notes = 'Kept' WHERE category = 'retainer';
UPDATE recurring_invoices SET amount = 20 WHERE category = 'project_fee';
UPDATE expenses SET cost = 20 WHERE category = 'saas_marketing_tools';
DO $$ BEGIN
  IF (SELECT count(*) FROM transactions WHERE amount = 20 AND category IN ('monthly_retainer', 'ad_spend_media_buying')) <> 2
     OR NOT EXISTS (SELECT 1 FROM invoices WHERE notes = 'Kept' AND category = 'retainer')
     OR NOT EXISTS (SELECT 1 FROM recurring_invoices WHERE amount = 20 AND category = 'project_fee')
     OR NOT EXISTS (SELECT 1 FROM expenses WHERE cost = 20 AND category = 'saas_marketing_tools') THEN
    RAISE EXCEPTION 'FAIL: a record with an archived Key could not save other edits';
  END IF;
END $$;
-- A record in an active category moved to an archived one is refused.
INSERT INTO transactions (user_id, type, amount, category, status, description)
VALUES ('11111111-1111-4111-8111-111111111111', 'EXPENSE', 10, 'other_expense', 'PAID', 'To be moved');
SELECT pg_temp.expect_key(
  $q$UPDATE transactions SET category = 'ad_spend_media_buying' WHERE description = 'To be moved'$q$,
  'invalid_vocabulary_value', 'a record was changed to an archived Key');

-- Marking an invoice with an archived category paid books its income under
-- that category (the transaction carries the invoice's Key).
INSERT INTO transactions (user_id, client_id, invoice_id, type, amount, category, status)
SELECT user_id, client_id, id, 'INCOME', 20, category, 'PAID' FROM invoices WHERE notes = 'Kept';

-- ── A used category can't be deleted, only archived ───────────────────────
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = pg_temp.value_id('project_fee')$q$,
  'vocabulary_value_in_use', 'a category a Recurring invoice uses was deleted');
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE id = pg_temp.value_id('saas_marketing_tools')$q$,
  'vocabulary_value_in_use', 'a category a Recurring expense uses was deleted');
DELETE FROM vocabulary_values WHERE id = pg_temp.value_id('stock_assets');
RESET ROLE;

-- ── Drafting from a template with an archived category ────────────────────
-- The template keeps its Key, so the drafted invoice does too, and its line
-- item reads the Label, not the Key.
DO $$
DECLARE v_invoice uuid;
BEGIN
  v_invoice := public.draft_invoice_from_template(
    (SELECT id FROM recurring_invoices WHERE category = 'project_fee' AND user_id = '11111111-1111-4111-8111-111111111111' LIMIT 1),
    CURRENT_DATE);
  IF (SELECT category FROM invoices WHERE id = v_invoice) IS DISTINCT FROM 'project_fee' THEN
    RAISE EXCEPTION 'FAIL: a drafted invoice lost its template''s category';
  END IF;
  IF (SELECT description FROM invoice_items WHERE invoice_id = v_invoice) IS DISTINCT FROM 'Project Fee' THEN
    RAISE EXCEPTION 'FAIL: a drafted line item without a description shows % instead of the Label',
      (SELECT description FROM invoice_items WHERE invoice_id = v_invoice);
  END IF;
END $$;

-- ── The rewrite: display text becomes Keys ────────────────────────────────
-- Legacy rows go in past the triggers, as they sat before the migration.
ALTER TABLE transactions DISABLE TRIGGER USER;
ALTER TABLE invoices DISABLE TRIGGER USER;
ALTER TABLE recurring_invoices DISABLE TRIGGER USER;
ALTER TABLE expenses DISABLE TRIGGER USER;
INSERT INTO transactions (user_id, type, amount, category, description) VALUES
  ('11111111-1111-4111-8111-111111111111', 'INCOME',  1, 'Monthly Retainer',        'legacy-1'),
  ('11111111-1111-4111-8111-111111111111', 'INCOME',  1, 'Other',                   'legacy-2'),
  ('11111111-1111-4111-8111-111111111111', 'EXPENSE', 1, 'Other',                   'legacy-3'),
  ('11111111-1111-4111-8111-111111111111', 'EXPENSE', 1, 'Ad Spend / Media Buying', 'legacy-4'),
  ('11111111-1111-4111-8111-111111111111', 'INCOME',  1, 'Referral / Commission',   'legacy-5'),
  ('11111111-1111-4111-8111-111111111111', 'EXPENSE', 1, 'Bank Charges',            'legacy-6'),
  ('11111111-1111-4111-8111-111111111111', 'INCOME',  1, 'Ad Spend / Media Buying', 'legacy-7');
INSERT INTO invoices (user_id, client_id, invoice_number, due_date, category, notes) VALUES
  ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'INV-L-1', CURRENT_DATE, 'Ad Management', 'legacy-1'),
  ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'INV-L-2', CURRENT_DATE, 'Other',         'legacy-2');
UPDATE invoices SET status = 'PAID' WHERE notes = 'legacy-1';
INSERT INTO recurring_invoices (user_id, client_id, amount, category, description, billing_cycle, next_invoice_date) VALUES
  ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 1, 'Project Fee', 'legacy-1', 'MONTHLY', CURRENT_DATE + 30);
INSERT INTO expenses (user_id, name, cost, billing_cycle, next_billing_date, category) VALUES
  ('11111111-1111-4111-8111-111111111111', 'legacy-1', 1, 'MONTHLY', CURRENT_DATE + 30, 'Software Subscription'),
  ('11111111-1111-4111-8111-111111111111', 'legacy-2', 1, 'MONTHLY', CURRENT_DATE + 30, 'Freelancer / Contractor');
ALTER TABLE transactions ENABLE TRIGGER USER;
ALTER TABLE invoices ENABLE TRIGGER USER;
ALTER TABLE recurring_invoices ENABLE TRIGGER USER;
ALTER TABLE expenses ENABLE TRIGGER USER;

SELECT public.rewrite_finance_categories_to_keys();
SELECT public.rewrite_finance_categories_to_keys(); -- re-running changes nothing

DO $$
DECLARE v_got text;
BEGIN
  SELECT string_agg(category, ',' ORDER BY description) INTO v_got FROM transactions WHERE description LIKE 'legacy-%';
  IF v_got IS DISTINCT FROM
     'monthly_retainer,other_income,other_expense,ad_spend_media_buying,referral_commission,bank_charges,ad_spend_media_buying_income' THEN
    RAISE EXCEPTION 'FAIL: transactions were rewritten to %', v_got;
  END IF;
  SELECT string_agg(category, ',' ORDER BY notes) INTO v_got FROM invoices WHERE notes LIKE 'legacy-%';
  IF v_got IS DISTINCT FROM 'ad_management,other_income' THEN
    RAISE EXCEPTION 'FAIL: invoices (a paid one included) were rewritten to %', v_got;
  END IF;
  IF (SELECT category FROM recurring_invoices WHERE description = 'legacy-1') IS DISTINCT FROM 'project_fee' THEN
    RAISE EXCEPTION 'FAIL: a Recurring invoice was not rewritten';
  END IF;
  SELECT string_agg(category, ',' ORDER BY name) INTO v_got FROM expenses WHERE name LIKE 'legacy-%';
  IF v_got IS DISTINCT FROM 'software_subscription,freelancer_contractor' THEN
    RAISE EXCEPTION 'FAIL: Recurring expenses were rewritten to %', v_got;
  END IF;

  -- Text outside today's lists became a value of the workspace, not lost.
  IF (SELECT label || '/' || anchor FROM vocabulary_values
      WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'finance_category' AND key = 'bank_charges')
     IS DISTINCT FROM 'Bank Charges/expense'
     OR (SELECT label || '/' || anchor FROM vocabulary_values
         WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'finance_category' AND key = 'software_subscription')
     IS DISTINCT FROM 'Software Subscription/expense'
     OR (SELECT label || '/' || anchor FROM vocabulary_values
         WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'finance_category' AND key = 'ad_spend_media_buying_income')
     IS DISTINCT FROM 'Ad Spend / Media Buying/income' THEN
    RAISE EXCEPTION 'FAIL: unknown stored categories did not become values with the right Anchor';
  END IF;
  IF (SELECT count(*) FROM vocabulary_values
      WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'finance_category' AND key LIKE 'bank_charges%') <> 1 THEN
    RAISE EXCEPTION 'FAIL: re-running the rewrite added duplicate values';
  END IF;
END $$;

ROLLBACK;
\echo 'finance_categories: all assertions passed'
