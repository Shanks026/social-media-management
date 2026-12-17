-- #314 (spec #311, ADR 0014 "Prospect Stages"): the database records every
-- Stage change in the Prospect's history, whoever makes it, and the Proposal
-- functions move a Prospect by the workspace's own Stage order.
--
--   * a change of prospects.stage writes one status_change activity: the
--     from / to Keys in its metadata, the workspace's Labels in its text, and
--     the reason a Proposal function gave;
--   * sending moves an open Stage or Changes requested to Proposal sent;
--     changes requested and accepted move a Prospect only from before that
--     Stage and not from Won or Lost; declined moves to Lost unless Won or
--     Lost already.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/prospect_stage_history.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222… (Prospects are
-- Owner/Admin by RLS).

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- A Proposal fixture in any status (the transition flag, as the seed does).
CREATE FUNCTION pg_temp.proposal(p_id uuid, p_status text, p_token text, p_prospect uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('tercero.proposal_transition', 'on', true);
  INSERT INTO public.proposals (id, agency_user_id, title, status, share_token, prospect_id)
  VALUES (p_id, '11111111-1111-4111-8111-111111111111', 'Proposal', p_status, p_token, p_prospect);
  PERFORM set_config('tercero.proposal_transition', '', true);
END $$;

CREATE FUNCTION pg_temp.stage_of(p_id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT stage FROM public.prospects WHERE id = p_id;
$$;

CREATE FUNCTION pg_temp.entries(p_id uuid) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.prospect_activities WHERE prospect_id = p_id AND type = 'status_change';
$$;
GRANT EXECUTE ON FUNCTION pg_temp.entries(uuid) TO authenticated;

-- The only history entry of a Prospect, as "from>to|body".
CREATE FUNCTION pg_temp.last_entry(p_id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT (metadata->>'from_status') || '>' || (metadata->>'to_status') || '|' || body
  FROM public.prospect_activities WHERE prospect_id = p_id AND type = 'status_change'
  ORDER BY occurred_at DESC LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.last_entry(uuid) TO authenticated;

CREATE FUNCTION pg_temp.expect(p_ok boolean, p_fail text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(p_ok, false) THEN RAISE EXCEPTION 'FAIL: %', p_fail; END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect(boolean, text) TO authenticated;

-- The workspace renames a Stage and adds its own: Pitch meeting (Open) and
-- Negotiation (In proposal, after Proposal accepted).
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE vocabulary_values SET label = 'Intro call'
WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'prospect_stage' AND key = 'discovery_call';
INSERT INTO vocabulary_values (user_id, vocabulary, label, anchor) VALUES
  ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Pitch meeting', 'open'),
  ('11111111-1111-4111-8111-111111111111', 'prospect_stage', 'Negotiation', 'proposal');
RESET ROLE;

-- Prospects: p1 manual moves; p2 custom open; p3 Negotiation; p4 Won; p5 Contract sent.
INSERT INTO prospects (id, user_id, business_name, stage) VALUES
  ('a3140000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Manual', 'new'),
  ('a3140000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Pitched', 'pitch_meeting'),
  ('a3140000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Negotiating', 'negotiation'),
  ('a3140000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Signed', 'won'),
  ('a3140000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'Contracted', 'contract_sent');

SELECT pg_temp.expect(pg_temp.entries('a3140000-0000-4000-8000-000000000001') = 0,
  'inserting a Prospect wrote a Stage change');

-- ── Manual moves are recorded by the database ─────────────────────────────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
UPDATE prospects SET stage = 'discovery_call' WHERE id = 'a3140000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(pg_temp.entries('a3140000-0000-4000-8000-000000000001') = 1,
  'a manual move did not write exactly one entry');
SELECT pg_temp.expect(pg_temp.last_entry('a3140000-0000-4000-8000-000000000001')
  = 'new>discovery_call|Stage changed from New to Intro call',
  'a manual move was not recorded with Keys and the renamed Label: ' || pg_temp.last_entry('a3140000-0000-4000-8000-000000000001'));
-- Other edits write nothing; backwards moves are allowed and recorded.
UPDATE prospects SET notes = 'called' WHERE id = 'a3140000-0000-4000-8000-000000000001';
UPDATE prospects SET stage = 'new' WHERE id = 'a3140000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(pg_temp.entries('a3140000-0000-4000-8000-000000000001') = 2,
  'an edit wrote an entry, or a backwards move did not');
RESET ROLE;

-- Even with no signed-in caller (a script), the move is recorded.
UPDATE prospects SET stage = 'lost' WHERE id = 'a3140000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(pg_temp.entries('a3140000-0000-4000-8000-000000000001') = 3,
  'a move with no signed-in caller was not recorded');

-- ── Sending ───────────────────────────────────────────────────────────────
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000002', 'DRAFT', 'tok-314-2', 'a3140000-0000-4000-8000-000000000002');
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000003', 'DRAFT', 'tok-314-3', 'a3140000-0000-4000-8000-000000000003');
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT public.mark_proposal_sent('b3140000-0000-4000-8000-000000000002');
SELECT public.mark_proposal_sent('b3140000-0000-4000-8000-000000000003');
RESET ROLE;
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000002') = 'proposal_sent',
  'sending did not move a Prospect in an agency open Stage');
SELECT pg_temp.expect(pg_temp.entries('a3140000-0000-4000-8000-000000000002') = 1,
  'sending did not write exactly one entry');
SELECT pg_temp.expect(pg_temp.last_entry('a3140000-0000-4000-8000-000000000002')
  = 'pitch_meeting>proposal_sent|Stage changed from Pitch meeting to Proposal sent (proposal sent)',
  'sending was not recorded with its reason: ' || pg_temp.last_entry('a3140000-0000-4000-8000-000000000002'));
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000003') = 'negotiation'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000003') = 0,
  'sending moved a Prospect in Negotiation backwards');

-- ── The Client asks for changes ───────────────────────────────────────────
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000012', 'SENT', 'tok-314-12', 'a3140000-0000-4000-8000-000000000002');
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000013', 'SENT', 'tok-314-13', 'a3140000-0000-4000-8000-000000000003');
SELECT public.request_proposal_changes('tok-314-12', 'smaller scope');
SELECT public.request_proposal_changes('tok-314-13', 'smaller scope');
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000002') = 'changes_requested'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000002') = 2,
  'changes requested did not move a Prospect from Proposal sent');
SELECT pg_temp.expect(pg_temp.last_entry('a3140000-0000-4000-8000-000000000002')
  = 'proposal_sent>changes_requested|Stage changed from Proposal sent to Changes requested (client requested changes to the proposal)',
  'changes requested was not recorded with its reason: ' || pg_temp.last_entry('a3140000-0000-4000-8000-000000000002'));
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000003') = 'negotiation',
  'changes requested moved a Prospect in Negotiation backwards');

-- A resend from Changes requested moves it to Proposal sent again.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT public.mark_proposal_sent('b3140000-0000-4000-8000-000000000012');
RESET ROLE;
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000002') = 'proposal_sent'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000002') = 3,
  'a resend did not move a Prospect from Changes requested');

-- ── The Client accepts ────────────────────────────────────────────────────
SELECT public.accept_proposal('tok-314-12');
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000023', 'SENT', 'tok-314-23', 'a3140000-0000-4000-8000-000000000003');
SELECT public.accept_proposal('tok-314-23');
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000002') = 'proposal_accepted'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000002') = 4,
  'accepting did not move a Prospect from Proposal sent');
SELECT pg_temp.expect(pg_temp.last_entry('a3140000-0000-4000-8000-000000000002') LIKE '%(client accepted the proposal)',
  'accepting was not recorded with its reason');
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000003') = 'negotiation'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000003') = 0,
  'accepting moved a Prospect in Negotiation backwards');

-- ── The Client declines ───────────────────────────────────────────────────
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000034', 'SENT', 'tok-314-34', 'a3140000-0000-4000-8000-000000000004');
SELECT pg_temp.proposal('b3140000-0000-4000-8000-000000000035', 'SENT', 'tok-314-35', 'a3140000-0000-4000-8000-000000000005');
SELECT public.decline_proposal('tok-314-34', 'too pricey');
SELECT public.decline_proposal('tok-314-35', 'too pricey');
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000004') = 'won'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000004') = 0,
  'a decline moved a won Prospect');
SELECT pg_temp.expect(pg_temp.stage_of('a3140000-0000-4000-8000-000000000005') = 'lost'
  AND pg_temp.entries('a3140000-0000-4000-8000-000000000005') = 1,
  'a decline did not move a Prospect to Lost');
SELECT pg_temp.expect(pg_temp.last_entry('a3140000-0000-4000-8000-000000000005')
  = 'contract_sent>lost|Stage changed from Contract sent to Lost (client declined the proposal: too pricey)',
  'a decline was not recorded with its reason: ' || pg_temp.last_entry('a3140000-0000-4000-8000-000000000005'));

-- The reason doesn't leak into a later manual move in the same transaction.
UPDATE prospects SET stage = 'negotiation' WHERE id = 'a3140000-0000-4000-8000-000000000005';
SELECT pg_temp.expect(pg_temp.last_entry('a3140000-0000-4000-8000-000000000005')
  = 'lost>negotiation|Stage changed from Lost to Negotiation',
  'a Proposal reason leaked into a manual move: ' || pg_temp.last_entry('a3140000-0000-4000-8000-000000000005'));

ROLLBACK;
\echo 'prospect_stage_history: all assertions passed'
