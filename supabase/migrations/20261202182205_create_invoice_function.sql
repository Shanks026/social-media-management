-- Invoice numbering race (follow-up from spec #232). The app read
-- agency_usage.next_invoice_number, inserted the invoice, then wrote the
-- number + 1 back in a third request. Two people creating invoices at once
-- read the same number, so the second hit invoices_user_id_invoice_number_key;
-- and a failed line-item insert left an invoice behind with the counter not
-- advanced, so the next create collided with it.
--
-- create_invoice() does it in one transaction: one UPDATE ... RETURNING takes
-- the number (the row lock queues a concurrent caller until this one commits,
-- then it gets the next number), then the invoice and its items are inserted.
-- Any failure rolls all three back.
--
-- SECURITY INVOKER (ADR 0008): RLS decides who may create an invoice, and the
-- Workspace comes from get_my_agency_user_id(), never from the payload. The
-- caller can't choose the number, status or totals; totals are computed from
-- the items, as the app did. The number keeps the app's format,
-- INV-<current year>-<counter, 3 digits>.

CREATE FUNCTION public.create_invoice(p_invoice jsonb, p_items jsonb DEFAULT '[]'::jsonb)
 RETURNS public.invoices
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_workspace uuid := (SELECT public.get_my_agency_user_id());
  v_items     jsonb := coalesce(p_items, '[]'::jsonb);
  v_subtotal  numeric;
  v_number    integer;
  v_invoice   public.invoices;
BEGIN
  IF v_workspace IS NULL OR NOT (SELECT public.can_access_finance()) THEN
    RAISE EXCEPTION 'Only an Owner or Admin can create invoices'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT coalesce(sum((i->>'quantity')::numeric * (i->>'unit_price')::numeric), 0)
    INTO v_subtotal
    FROM jsonb_array_elements(v_items) i;

  UPDATE public.agency_usage
     SET next_invoice_number = next_invoice_number + 1,
         updated_at = now()
   WHERE user_id = v_workspace
  RETURNING next_invoice_number - 1 INTO v_number;
  IF v_number IS NULL THEN
    RAISE EXCEPTION 'Workspace not found';
  END IF;

  INSERT INTO public.invoices (
    user_id, client_id, invoice_number, status, issue_date, due_date,
    category, subtotal, total, notes, payment_terms, campaign_id
  ) VALUES (
    v_workspace,
    (p_invoice->>'client_id')::uuid,
    'INV-' || to_char(CURRENT_DATE, 'YYYY') || '-' || lpad(v_number::text, 3, '0'),
    'DRAFT',
    coalesce(nullif(p_invoice->>'issue_date', '')::date, CURRENT_DATE),
    nullif(p_invoice->>'due_date', '')::date,
    nullif(p_invoice->>'category', ''),
    v_subtotal,
    v_subtotal,  -- no tax yet
    nullif(p_invoice->>'notes', ''),
    nullif(p_invoice->>'payment_terms', ''),
    nullif(p_invoice->>'campaign_id', '')::uuid
  )
  RETURNING * INTO v_invoice;

  INSERT INTO public.invoice_items (invoice_id, transaction_id, description, quantity, unit_price, total)
  SELECT v_invoice.id,
         nullif(i->>'transaction_id', '')::uuid,
         i->>'description',
         (i->>'quantity')::numeric,
         (i->>'unit_price')::numeric,
         (i->>'quantity')::numeric * (i->>'unit_price')::numeric
    FROM jsonb_array_elements(v_items) i;

  RETURN v_invoice;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_invoice(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invoice(jsonb, jsonb) TO authenticated, service_role;
