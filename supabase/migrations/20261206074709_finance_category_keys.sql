-- #304 (spec #301, ADR 0014): finance categories come from the workspace's
-- finance_category Vocabulary.
--
-- transactions.category, invoices.category, recurring_invoices.category and
-- expenses.category store Keys. check_finance_category() refuses, with
-- invalid_vocabulary_value:
--   * a Key the record's workspace doesn't have (unknown, display text, or
--     another workspace's);
--   * a Key whose Anchor doesn't fit: income for invoices, Recurring invoices
--     and INCOME transactions, expense for EXPENSE transactions and
--     Recurring expenses (transactions are checked again when their type
--     changes);
--   * an archived Key on a new record or a change to it. A record that keeps
--     its archived Key saves other edits; an invoice drafted from a Recurring
--     invoice and the income booked when an invoice is paid carry their
--     source's Key, archived or not.
-- The old category CHECKs go. Stored display text is rewritten to Keys:
-- client-income and agency-income categories are one income list, "Other" is
-- other_income or other_expense by the record's side, and text outside
-- today's lists becomes a value of that workspace's Vocabulary. The four
-- columns register in vocabulary_references, so a used category can't be
-- deleted (vocabulary_value_in_use).
--
-- Ships with the frontend that reads Labels from the Vocabularies.

-- ── The old CHECKs ────────────────────────────────────────────────────────

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_category_check;
ALTER TABLE public.recurring_invoices DROP CONSTRAINT IF EXISTS recurring_invoices_category_check;

-- ── Display text to Keys ──────────────────────────────────────────────────

-- The Key for a stored finance category on one side (income / expense) of a
-- workspace, adding the value when the workspace has none: a Key already
-- fitting stays; "Other" is other_<anchor>; anything else is
-- vocabulary_key_from_label(text), suffixed with the Anchor when that Key is
-- taken by the other side.
CREATE FUNCTION public.finance_category_key_for(p_workspace uuid, p_anchor text, p_stored text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_text text := btrim(coalesce(p_stored, ''));
  v_key text;
  v_anchor text;
BEGIN
  IF v_text = '' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.vocabulary_values v
             WHERE v.user_id = p_workspace AND v.vocabulary = 'finance_category'
               AND v.key = v_text AND v.anchor = p_anchor) THEN
    RETURN v_text;
  END IF;
  IF lower(v_text) = 'other' THEN
    v_key := 'other_' || p_anchor;
  ELSE
    v_key := rtrim(left(public.vocabulary_key_from_label(v_text), 56), '_');
  END IF;

  SELECT v.anchor INTO v_anchor FROM public.vocabulary_values v
  WHERE v.user_id = p_workspace AND v.vocabulary = 'finance_category' AND v.key = v_key;
  IF FOUND AND v_anchor = p_anchor THEN
    RETURN v_key;
  ELSIF FOUND THEN
    v_key := v_key || '_' || p_anchor;
    IF EXISTS (SELECT 1 FROM public.vocabulary_values v
               WHERE v.user_id = p_workspace AND v.vocabulary = 'finance_category' AND v.key = v_key) THEN
      RETURN v_key;
    END IF;
  END IF;

  INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label, anchor)
  VALUES (p_workspace, 'finance_category', v_key, left(v_text, 80), p_anchor);
  RETURN v_key;
END;
$function$;

REVOKE ALL ON FUNCTION public.finance_category_key_for(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- Rewrites every stored finance category to its Key; idempotent. Runs past
-- the tables' own triggers (field locks on paid invoices, plan flags, the Key
-- check), as the data it rewrites predates them. Migration and tests only.
CREATE FUNCTION public.rewrite_finance_categories_to_keys()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  ALTER TABLE public.transactions DISABLE TRIGGER USER;
  ALTER TABLE public.invoices DISABLE TRIGGER USER;
  ALTER TABLE public.recurring_invoices DISABLE TRIGGER USER;
  ALTER TABLE public.expenses DISABLE TRIGGER USER;

  UPDATE public.transactions t
  SET category = coalesce(public.finance_category_key_for(
        t.user_id, CASE WHEN t.type = 'INCOME' THEN 'income' ELSE 'expense' END, t.category),
        CASE WHEN t.type = 'INCOME' THEN 'other_income' ELSE 'other_expense' END)
  WHERE t.category IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                    WHERE v.user_id = t.user_id AND v.vocabulary = 'finance_category' AND v.key = t.category
                      AND v.anchor = CASE WHEN t.type = 'INCOME' THEN 'income' ELSE 'expense' END);

  UPDATE public.invoices i
  SET category = public.finance_category_key_for(i.user_id, 'income', i.category)
  WHERE i.category IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                    WHERE v.user_id = i.user_id AND v.vocabulary = 'finance_category'
                      AND v.key = i.category AND v.anchor = 'income');

  UPDATE public.recurring_invoices ri
  SET category = coalesce(public.finance_category_key_for(ri.user_id, 'income', ri.category), 'other_income')
  WHERE NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                    WHERE v.user_id = ri.user_id AND v.vocabulary = 'finance_category'
                      AND v.key = ri.category AND v.anchor = 'income');

  UPDATE public.expenses e
  SET category = public.finance_category_key_for(e.user_id, 'expense', e.category)
  WHERE e.category IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                    WHERE v.user_id = e.user_id AND v.vocabulary = 'finance_category'
                      AND v.key = e.category AND v.anchor = 'expense');

  ALTER TABLE public.transactions ENABLE TRIGGER USER;
  ALTER TABLE public.invoices ENABLE TRIGGER USER;
  ALTER TABLE public.recurring_invoices ENABLE TRIGGER USER;
  ALTER TABLE public.expenses ENABLE TRIGGER USER;
END;
$function$;

REVOKE ALL ON FUNCTION public.rewrite_finance_categories_to_keys() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rewrite_finance_categories_to_keys() IS
  'Rewrites stored finance categories (display text) to Vocabulary Keys; idempotent. #304 migration and its test.';

SELECT public.rewrite_finance_categories_to_keys();

-- Defaults that always exist: Other is a System value.
ALTER TABLE public.recurring_invoices ALTER COLUMN category SET DEFAULT 'other_income';
ALTER TABLE public.expenses ALTER COLUMN category SET DEFAULT 'other_expense';

-- ── The Key check ─────────────────────────────────────────────────────────

CREATE FUNCTION public.check_finance_category()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  v_anchor text;
  v_kept boolean;
  v_value public.vocabulary_values;
BEGIN
  IF NEW.category IS NULL THEN
    RETURN NEW;
  END IF;

  v_anchor := CASE
    WHEN TG_TABLE_NAME = 'transactions' THEN CASE WHEN v_new ->> 'type' = 'INCOME' THEN 'income' ELSE 'expense' END
    WHEN TG_TABLE_NAME = 'expenses' THEN 'expense'
    ELSE 'income'
  END;

  -- The record keeps its category: only a type change can make it not fit.
  v_kept := TG_OP = 'UPDATE'
    AND NEW.category IS NOT DISTINCT FROM OLD.category
    AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id;
  IF v_kept AND (v_new ->> 'type') IS NOT DISTINCT FROM (v_old ->> 'type') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_value FROM public.vocabulary_values v
  WHERE v.user_id = NEW.user_id AND v.vocabulary = 'finance_category' AND v.key = NEW.category;

  IF NOT FOUND THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" isn''t one of this workspace''s finance categories.', NEW.category));
  END IF;
  IF v_value.anchor <> v_anchor THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" is an %s category; this needs an %s one.', v_value.label, v_value.anchor, v_anchor));
  END IF;
  IF v_value.is_archived AND NOT v_kept
     -- An invoice drafted from a Recurring invoice keeps the template's Key.
     AND coalesce(current_setting('tercero.finance_category_carry', true), '') <> 'on'
     -- Income booked for a paid invoice keeps the invoice's Key.
     AND NOT (TG_TABLE_NAME = 'transactions' AND TG_OP = 'INSERT' AND EXISTS (
           SELECT 1 FROM public.invoices i
           WHERE i.id = (v_new ->> 'invoice_id')::uuid AND i.user_id = NEW.user_id AND i.category = NEW.category)) THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" is archived. Pick another category.', v_value.label));
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.check_finance_category() IS
  'Row trigger: the finance category is a Key of the workspace''s finance_category Vocabulary with a fitting Anchor, not archived on a new or changed value. #304.';

CREATE TRIGGER check_finance_category
  BEFORE INSERT OR UPDATE OF category, type, user_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.check_finance_category();
CREATE TRIGGER check_finance_category
  BEFORE INSERT OR UPDATE OF category, user_id ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.check_finance_category();
CREATE TRIGGER check_finance_category
  BEFORE INSERT OR UPDATE OF category, user_id ON public.recurring_invoices
  FOR EACH ROW EXECUTE FUNCTION public.check_finance_category();
CREATE TRIGGER check_finance_category
  BEFORE INSERT OR UPDATE OF category, user_id ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.check_finance_category();

-- ── Used categories can't be deleted ──────────────────────────────────────

INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column) VALUES
  ('finance_category', 'public.transactions', 'category'),
  ('finance_category', 'public.invoices', 'category'),
  ('finance_category', 'public.recurring_invoices', 'category'),
  ('finance_category', 'public.expenses', 'category');

-- ── Drafting from a Recurring invoice ─────────────────────────────────────
-- The drafted invoice carries the template's Key even when it is archived,
-- and a line item without a description reads the category's Label.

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
    v_category_label text;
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

    SELECT v.label INTO v_category_label
    FROM vocabulary_values v
    WHERE v.user_id = v_template.user_id AND v.vocabulary = 'finance_category' AND v.key = v_template.category;

    PERFORM set_config('tercero.finance_category_carry', 'on', true);
    INSERT INTO invoices (
        user_id, client_id, invoice_number, status, issue_date, due_date,
        category, subtotal, total, notes, payment_terms
    ) VALUES (
        v_template.user_id, v_template.client_id, v_invoice_number, 'DRAFT', v_issue_date, v_due_date,
        v_template.category, v_template.amount, v_template.amount, v_template.notes, v_template.payment_terms
    ) RETURNING id INTO v_invoice_id;
    PERFORM set_config('tercero.finance_category_carry', '', true);

    INSERT INTO invoice_items (
        invoice_id, description, quantity, unit_price, total
    ) VALUES (
        v_invoice_id, COALESCE(v_template.description, v_category_label, v_template.category),
        1, v_template.amount, v_template.amount
    );

    UPDATE recurring_invoices
    SET next_invoice_date = v_next_billing_date,
        last_generated_at = NOW()
    WHERE id = p_template_id;

    RETURN v_invoice_id;
END;
$function$;
