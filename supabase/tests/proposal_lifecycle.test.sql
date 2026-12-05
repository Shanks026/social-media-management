-- #281 (ADR 0004, ADR 0009): Proposal statuses move only through database
-- functions. A raw status write is refused with not_allowed, a move outside
-- the transition table with invalid_transition, and a new Proposal starts as
-- DRAFT. mark_proposal_sent and archive_proposal are Owner/Admin; the four
-- Client link functions record the Client's decisions.
--
--   DRAFT | CHANGES_REQUESTED → SENT          mark_proposal_sent
--   SENT → VIEWED                             mark_proposal_viewed (link)
--   SENT | VIEWED → ACCEPTED | DECLINED | CHANGES_REQUESTED   (link)
--   any but ARCHIVED → ARCHIVED               archive_proposal
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/proposal_lifecycle.test.sql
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
GRANT EXECUTE ON FUNCTION pg_temp.expect_key(text, text, text) TO authenticated, anon;

CREATE FUNCTION pg_temp.status_of(p_id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT status FROM public.proposals WHERE id = p_id;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.status_of(uuid) TO authenticated, anon;

CREATE FUNCTION pg_temp.expect_status(p_id uuid, p_status text, p_fail text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp.status_of(p_id) IS DISTINCT FROM p_status THEN
    RAISE EXCEPTION 'FAIL: % (status is %, expected %)', p_fail, pg_temp.status_of(p_id), p_status;
  END IF;
END $$;

-- A fixture in any status (the transition flag, as the seed does).
CREATE FUNCTION pg_temp.fixture(p_id uuid, p_status text, p_token text DEFAULT NULL,
                                p_prospect uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('tercero.proposal_transition', 'on', true);
  INSERT INTO public.proposals (id, agency_user_id, title, status, share_token, prospect_id)
  VALUES (p_id, '11111111-1111-4111-8111-111111111111', 'Proposal ' || p_status, p_status, p_token, p_prospect);
  PERFORM set_config('tercero.proposal_transition', '', true);
END $$;

UPDATE agency_plan SET proposals_limit = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';

INSERT INTO prospects (id, user_id, business_name, status) VALUES
  ('a2810000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Early lead', 'DISCOVERY_CALL'),
  ('a2810000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Late lead',  'CONTRACT_SENT');

SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000001', 'DRAFT', 'tok-281-a', 'a2810000-0000-4000-8000-000000000001');
SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000002', 'DRAFT', 'tok-281-b', 'a2810000-0000-4000-8000-000000000002');
SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000003', 'SENT',  'tok-281-c');
SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000004', 'SENT',  'tok-281-d');
SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000005', 'ARCHIVED');
SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000006', 'DRAFT');

-- ── New Proposals start as DRAFT ──────────────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO proposals (agency_user_id, title, status) VALUES ('11111111-1111-4111-8111-111111111111', 'Born sent', 'SENT')$q$,
  'invalid_transition', 'a Proposal was created as SENT');
INSERT INTO proposals (id, agency_user_id, title, status)
VALUES ('b2810000-0000-4000-8000-000000000099', '11111111-1111-4111-8111-111111111111', 'Born draft', 'DRAFT');

-- ── Raw status writes are refused, for every Role ─────────────────────────
SELECT pg_temp.expect_key(
  $q$UPDATE proposals SET status = 'SENT' WHERE id = 'b2810000-0000-4000-8000-000000000006'$q$,
  'not_allowed', 'an Admin wrote a status directly');
SELECT pg_temp.expect_key(
  $q$UPDATE proposals SET status = 'ACCEPTED' WHERE id = 'b2810000-0000-4000-8000-000000000003'$q$,
  'not_allowed', 'an Admin marked a Proposal accepted directly');
-- Content stays editable with a plain update.
UPDATE proposals SET title = 'Retitled', notes = 'edited' WHERE id = 'b2810000-0000-4000-8000-000000000006';
RESET ROLE;
SELECT pg_temp.expect_key(
  $q$UPDATE proposals SET status = 'ARCHIVED' WHERE id = 'b2810000-0000-4000-8000-000000000006'$q$,
  'not_allowed', 'a status was written directly with no signed-in caller');

-- ── A Member can't send or archive ────────────────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.mark_proposal_sent('b2810000-0000-4000-8000-000000000006')$q$,
  'not_allowed', 'a Member sent a Proposal');
SELECT pg_temp.expect_key(
  $q$SELECT public.archive_proposal('b2810000-0000-4000-8000-000000000006')$q$,
  'not_allowed', 'a Member archived a Proposal');
RESET ROLE;

-- ── Sending: one step with the Prospect ───────────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
DO $$
DECLARE r jsonb;
BEGIN
  r := public.mark_proposal_sent('b2810000-0000-4000-8000-000000000001');
  IF NOT (r ->> 'advanced')::boolean OR r ->> 'prospect_id' <> 'a2810000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'FAIL: sending didn''t report the Prospect advance: %', r;
  END IF;
  r := public.mark_proposal_sent('b2810000-0000-4000-8000-000000000002');
  IF (r ->> 'advanced')::boolean THEN
    RAISE EXCEPTION 'FAIL: a Prospect further along was reported advanced: %', r;
  END IF;
END $$;
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000001', 'SENT', 'DRAFT → SENT');
RESET ROLE;
DO $$ BEGIN
  IF (SELECT status FROM prospects WHERE id = 'a2810000-0000-4000-8000-000000000001') <> 'PROPOSAL_SENT' THEN
    RAISE EXCEPTION 'FAIL: sending didn''t move an early Prospect to PROPOSAL_SENT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM prospect_activities
                 WHERE prospect_id = 'a2810000-0000-4000-8000-000000000001' AND type = 'status_change'
                   AND metadata ->> 'from_status' = 'DISCOVERY_CALL' AND metadata ->> 'to_status' = 'PROPOSAL_SENT') THEN
    RAISE EXCEPTION 'FAIL: the Prospect move wasn''t logged';
  END IF;
  IF (SELECT status FROM prospects WHERE id = 'a2810000-0000-4000-8000-000000000002') <> 'CONTRACT_SENT' THEN
    RAISE EXCEPTION 'FAIL: sending moved a Prospect that was further along';
  END IF;
  IF (SELECT sent_at FROM proposals WHERE id = 'b2810000-0000-4000-8000-000000000001') IS NULL THEN
    RAISE EXCEPTION 'FAIL: sending didn''t stamp sent_at';
  END IF;
END $$;

-- Atomic: when the Prospect update fails, the Proposal stays unsent.
INSERT INTO prospects (id, user_id, business_name, status)
VALUES ('a2810000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Fragile lead', 'NEW');
SELECT pg_temp.fixture('b2810000-0000-4000-8000-000000000007', 'DRAFT', NULL, 'a2810000-0000-4000-8000-000000000003');
CREATE FUNCTION pg_temp.fail_prospect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'prospect write failed'; END $$;
CREATE TRIGGER t281_fail BEFORE UPDATE ON public.prospects
  FOR EACH ROW WHEN (OLD.id = 'a2810000-0000-4000-8000-000000000003') EXECUTE FUNCTION pg_temp.fail_prospect();
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.mark_proposal_sent('b2810000-0000-4000-8000-000000000007');
    RAISE EXCEPTION 'FAIL: sending went through although the Prospect update failed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
  END;
END $$;
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000007', 'DRAFT', 'a failed send left the Proposal sent');
RESET ROLE;
DROP TRIGGER t281_fail ON public.prospects;

-- ── The Client, through the link ──────────────────────────────────────────
SET LOCAL ROLE anon;
SELECT public.mark_proposal_viewed('tok-281-c');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000003', 'VIEWED', 'SENT → VIEWED');
SELECT public.request_proposal_changes('tok-281-c', 'cheaper please');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000003', 'CHANGES_REQUESTED', 'VIEWED → CHANGES_REQUESTED');
-- The link takes no decision on a Proposal waiting for a resend.
SELECT public.accept_proposal('tok-281-c');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000003', 'CHANGES_REQUESTED', 'a Proposal awaiting a resend was accepted');
SELECT public.accept_proposal('tok-281-a');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000001', 'ACCEPTED', 'SENT → ACCEPTED');
SELECT public.decline_proposal('tok-281-d', 'not now');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000004', 'DECLINED', 'SENT → DECLINED');
-- A decided Proposal stays decided.
SELECT public.decline_proposal('tok-281-a', 'changed my mind');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000001', 'ACCEPTED', 'an accepted Proposal was declined');
RESET ROLE;

-- Resend after changes: CHANGES_REQUESTED → SENT.
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT public.mark_proposal_sent('b2810000-0000-4000-8000-000000000003');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000003', 'SENT', 'CHANGES_REQUESTED → SENT');

-- ── Archiving is one-way ──────────────────────────────────────────────────
SELECT public.archive_proposal('b2810000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_status('b2810000-0000-4000-8000-000000000001', 'ARCHIVED', 'ACCEPTED → ARCHIVED');
SELECT pg_temp.expect_key(
  $q$SELECT public.archive_proposal('b2810000-0000-4000-8000-000000000005')$q$,
  'invalid_transition', 'an archived Proposal was archived again');
SELECT pg_temp.expect_key(
  $q$SELECT public.mark_proposal_sent('b2810000-0000-4000-8000-000000000005')$q$,
  'invalid_transition', 'an archived Proposal was sent');
RESET ROLE;

-- ── Illegal moves, even inside a transition ───────────────────────────────
SELECT set_config('tercero.proposal_transition', 'on', true);
SELECT pg_temp.expect_key(
  $q$UPDATE proposals SET status = 'DRAFT' WHERE id = 'b2810000-0000-4000-8000-000000000005'$q$,
  'invalid_transition', 'ARCHIVED → DRAFT');
SELECT pg_temp.expect_key(
  $q$UPDATE proposals SET status = 'ACCEPTED' WHERE id = 'b2810000-0000-4000-8000-000000000006'$q$,
  'invalid_transition', 'DRAFT → ACCEPTED');
SELECT pg_temp.expect_key(
  $q$UPDATE proposals SET status = 'VIEWED' WHERE id = 'b2810000-0000-4000-8000-000000000006'$q$,
  'invalid_transition', 'DRAFT → VIEWED');
SELECT set_config('tercero.proposal_transition', '', true);

-- ── Locked: the lock wins ─────────────────────────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.mark_proposal_sent('b2810000-0000-4000-8000-000000000006')$q$,
  'plan_locked', 'a Locked workspace sent a Proposal');
SELECT pg_temp.expect_key(
  $q$SELECT public.archive_proposal('b2810000-0000-4000-8000-000000000006')$q$,
  'plan_locked', 'a Locked workspace archived a Proposal');
RESET ROLE;

ROLLBACK;
\echo 'proposal_lifecycle: all assertions passed'
