-- #262 (ADR 0009): public links and background jobs respect a Locked
-- workspace. Review links (single Deliverable and Campaign) and Proposal links
-- refuse every decision with plan_locked while the link's Workspace is Locked;
-- recurring-invoice drafting skips it; overdue notices still go out.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/locked_public_links.test.sql
--
-- Seeded Northwind Social workspace (owner 1111…). e1…0003 is PENDING_APPROVAL.

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.expect_locked(p_sql text, p_fail text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_state text; v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;
  IF v_state IS NULL THEN RAISE EXCEPTION 'FAIL: % (it went through)', p_fail; END IF;
  IF v_state <> 'P0001' OR v_message <> 'plan_locked' THEN
    RAISE EXCEPTION 'FAIL: % (refused with % "%" instead of plan_locked)', p_fail, v_state, v_message;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_locked(text, text) TO anon;

-- Links to act on.
INSERT INTO share_tokens (post_version_id, token) VALUES
  ('e1000000-0000-4000-8000-000000000003', 'tok-262-review');
SELECT set_config('tercero.proposal_transition', 'on', true); -- fixture in a non-DRAFT status (#281)
INSERT INTO proposals (agency_user_id, title, status, share_token) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Accept me', 'SENT', 'prop-262-accept'),
  ('11111111-1111-4111-8111-111111111111', 'Decline me', 'SENT', 'prop-262-decline'),
  ('11111111-1111-4111-8111-111111111111', 'Change me', 'SENT', 'prop-262-change');
SELECT set_config('tercero.proposal_transition', '', true);

-- A recurring invoice due today, and a sent invoice past its due date.
UPDATE agency_plan SET finance_recurring_invoices = true
WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO recurring_invoices (user_id, client_id, amount, category, description, billing_cycle, next_invoice_date, payment_terms)
VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 1000, 'Retainer', 'Monthly retainer', 'MONTHLY', CURRENT_DATE, 'Net 15');
WITH x AS (
  INSERT INTO invoices (user_id, client_id, invoice_number, due_date, status)
  VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'INV-262', CURRENT_DATE - 5, 'SENT')
  RETURNING id)
SELECT set_config('tercero.overdue_invoice', id::text, true) FROM x;

-- ── Locked ────────────────────────────────────────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';

SET LOCAL ROLE anon;
SELECT pg_temp.expect_locked($q$SELECT public.submit_review_decision('tok-262-review', 'APPROVE', NULL)$q$,
  'a Client approved through a review link');
SELECT pg_temp.expect_locked($q$SELECT public.submit_review_decision('tok-262-review', 'REQUEST_REVISIONS', 'x')$q$,
  'a Client asked for revisions through a review link');
SELECT pg_temp.expect_locked($q$SELECT public.mark_proposal_viewed('prop-262-accept')$q$,
  'a Proposal was marked viewed');
SELECT pg_temp.expect_locked($q$SELECT public.accept_proposal('prop-262-accept')$q$,
  'a Proposal was accepted');
SELECT pg_temp.expect_locked($q$SELECT public.decline_proposal('prop-262-decline', 'no')$q$,
  'a Proposal was declined');
SELECT pg_temp.expect_locked($q$SELECT public.request_proposal_changes('prop-262-change', 'more')$q$,
  'changes were requested on a Proposal');
RESET ROLE;

-- Nothing moved, and the review link still works once the Plan is renewed.
DO $$ BEGIN
  IF (SELECT status FROM post_versions WHERE id = 'e1000000-0000-4000-8000-000000000003') <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'FAIL: the Deliverable moved while Locked';
  END IF;
  IF NOT (SELECT is_active FROM share_tokens WHERE token = 'tok-262-review') THEN
    RAISE EXCEPTION 'FAIL: the refused decision used up the review link';
  END IF;
  IF EXISTS (SELECT 1 FROM proposals WHERE share_token LIKE 'prop-262-%' AND status <> 'SENT') THEN
    RAISE EXCEPTION 'FAIL: a Proposal moved while Locked';
  END IF;
END $$;

-- Jobs: drafting skips the Locked workspace; overdue notices still go out.
DO $$
DECLARE v_before int := (SELECT count(*) FROM invoices WHERE user_id = '11111111-1111-4111-8111-111111111111');
BEGIN
  PERFORM public.draft_due_recurring_invoices();
  IF (SELECT count(*) FROM invoices WHERE user_id = '11111111-1111-4111-8111-111111111111') <> v_before THEN
    RAISE EXCEPTION 'FAIL: a recurring invoice was drafted for a Locked workspace';
  END IF;
  PERFORM public.notify_overdue_invoices();
  IF NOT EXISTS (SELECT 1 FROM notifications WHERE type = 'invoice_overdue'
                   AND entity_id = current_setting('tercero.overdue_invoice')::uuid) THEN
    RAISE EXCEPTION 'FAIL: no overdue notice for a Locked workspace';
  END IF;
END $$;

-- ── Renewed: the same links and job work ─────────────────────────────────
UPDATE agency_plan SET trial_ends_at = now() + interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SET LOCAL ROLE anon;
SELECT public.mark_proposal_viewed('prop-262-accept');
SELECT public.accept_proposal('prop-262-accept');
SELECT public.submit_review_decision('tok-262-review', 'APPROVE', NULL);
RESET ROLE;
DO $$ BEGIN
  IF (SELECT status FROM proposals WHERE share_token = 'prop-262-accept') <> 'ACCEPTED' THEN
    RAISE EXCEPTION 'FAIL: an active workspace''s Proposal could not be accepted';
  END IF;
  IF (SELECT status FROM post_versions WHERE id = 'e1000000-0000-4000-8000-000000000003') = 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'FAIL: an active workspace''s Client could not approve';
  END IF;
  IF public.draft_due_recurring_invoices() < 1 THEN
    RAISE EXCEPTION 'FAIL: drafting skipped an active workspace';
  END IF;
END $$;

ROLLBACK;
\echo 'locked_public_links: all assertions passed'
