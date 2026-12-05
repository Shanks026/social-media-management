-- #282 (ADR 0009): invoice fields lock by status in the database, for every
-- caller. The invoice form greys them out as a mirror (editableFields() in
-- src/lib/domain/invoiceStatus.js; src/tests/domain/invoiceFieldDrift.test.js
-- keeps the two lists in step).
--
--   DRAFT            everything changes, line items included
--   SENT | OVERDUE   client, issue date, totals and line items are fixed;
--                    due date, payment terms, notes, category and Campaign
--                    change; status may move to OVERDUE, PAID or VOID
--   PAID | VOID      nothing changes
--
-- Refusals: field_locked:client, field_locked:issue_date, field_locked:items
-- (line items and the totals they make), field_locked:status, and
-- field_locked:<column> for anything else. updated_at is bookkeeping and never
-- refused. Deleting an invoice stays allowed and takes its items with it.
-- Invoice statuses through functions stay out of scope (spec #274).

-- The form fields that can still change at a status, in the form's terms.
CREATE FUNCTION public.invoice_editable_fields(p_status text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_status = 'DRAFT' THEN
      ARRAY['client', 'issue_date', 'items', 'due_date', 'payment_terms', 'notes', 'category', 'campaign']
    WHEN p_status IN ('SENT', 'OVERDUE') THEN
      ARRAY['due_date', 'payment_terms', 'notes', 'category', 'campaign']
    ELSE ARRAY[]::text[]
  END;
$function$;

-- The form field a column belongs to (the key in field_locked:<field>).
CREATE FUNCTION public.invoice_column_field(p_column text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE p_column
    WHEN 'client_id'   THEN 'client'
    WHEN 'campaign_id' THEN 'campaign'
    WHEN 'subtotal'    THEN 'items'
    WHEN 'total'       THEN 'items'
    ELSE p_column
  END;
$function$;

CREATE FUNCTION public.enforce_invoice_field_locks()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_new jsonb := to_jsonb(NEW);
  v_editable text[];
  v_field text;
  r record;
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN NEW;
  END IF;

  v_editable := public.invoice_editable_fields(OLD.status);

  -- Column order, so the first changed field is the one named.
  FOR r IN
    SELECT a.attname::text AS col
    FROM pg_attribute a
    WHERE a.attrelid = 'public.invoices'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum
  LOOP
    CONTINUE WHEN r.col = 'updated_at';
    CONTINUE WHEN v_old -> r.col IS NOT DISTINCT FROM v_new -> r.col;

    v_field := public.invoice_column_field(r.col);
    IF r.col = 'status' THEN
      IF OLD.status IN ('SENT', 'OVERDUE') AND NEW.status IN ('SENT', 'OVERDUE', 'PAID', 'VOID') THEN
        CONTINUE;
      END IF;
    ELSIF r.col = 'pdf_url' AND OLD.status IN ('SENT', 'OVERDUE') THEN
      CONTINUE; -- a re-rendered PDF of the same invoice
    ELSIF v_field = ANY (v_editable) THEN
      CONTINUE;
    END IF;

    PERFORM public.refuse('field_locked:' || v_field,
      format('A %s invoice''s %s can''t change.', lower(OLD.status), replace(v_field, '_', ' ')));
  END LOOP;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER enforce_invoice_field_locks
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invoice_field_locks();

-- Line items change only while their invoice is a DRAFT. An invoice already
-- gone (its delete cascading to the items) doesn't stop them.
CREATE FUNCTION public.enforce_invoice_item_locks()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM invoices
  WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.invoice_id END,
               CASE WHEN TG_OP <> 'DELETE' THEN NEW.invoice_id END)
    AND status <> 'DRAFT'
  LIMIT 1;
  IF v_status IS NOT NULL THEN
    PERFORM public.refuse('field_locked:items',
      format('A %s invoice''s line items can''t change.', lower(v_status)));
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;

CREATE TRIGGER enforce_invoice_item_locks
  BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invoice_item_locks();
