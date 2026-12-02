-- Who may change a Deliverable's content and media, and when (decided
-- 2026-12-03): before the Client sees it. Owner/Admin edit content in DRAFT,
-- SUBMITTED, CHANGES_REQUESTED and READY; a Member in DRAFT and
-- CHANGES_REQUESTED (to address the changes an Owner/Admin asked for). From
-- PENDING_APPROVAL on, content is locked: a Client's revisions go through a
-- new Version. Other fields (title, dates, platforms, notes) are not covered.
-- The same rule is canEditContent() in src/lib/domain/deliverableStatus.js.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/content_edit_rule.test.sql

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Fixtures, one Version per status (the transition flag lets SQL set them).
SELECT set_config('tercero.deliverable_transition', 'on', true);
UPDATE post_versions SET status = 'SUBMITTED' WHERE id IN ('e1000000-0000-4000-8000-000000000007', 'e1000000-0000-4000-8000-000000000009');
UPDATE post_versions SET status = 'CHANGES_REQUESTED' WHERE id = 'e1000000-0000-4000-8000-000000000007';
UPDATE post_versions SET status = 'READY' WHERE id = 'e1000000-0000-4000-8000-000000000009';
SELECT set_config('tercero.deliverable_transition', '', true);

CREATE TEMP TABLE v (status text PRIMARY KEY, id uuid);
INSERT INTO v VALUES
  ('DRAFT',             'e1000000-0000-4000-8000-000000000001'),
  ('SUBMITTED',         'e1000000-0000-4000-8000-000000000002'),
  ('CHANGES_REQUESTED', 'e1000000-0000-4000-8000-000000000007'),
  ('READY',             'e1000000-0000-4000-8000-000000000009'),
  ('PENDING_APPROVAL',  'e1000000-0000-4000-8000-000000000003'),
  ('NEEDS_REVISION',    'e1000000-0000-4000-8000-000000000004'),
  ('SCHEDULED',         'e1000000-0000-4000-8000-000000000005'),
  ('PUBLISHED',         'e1000000-0000-4000-8000-000000000006');
GRANT SELECT ON v TO authenticated;

-- Tries a content edit and a media edit; true when both land, false when both
-- are refused with the rule's error. Anything else fails the test.
CREATE FUNCTION pg_temp.can_edit(p_status text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE vid uuid := (SELECT id FROM v WHERE status = p_status); n int; refused int := 0;
BEGIN
  BEGIN
    UPDATE post_versions SET content = coalesce(content, '') || ' (edited)' WHERE id = vid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % content update touched % rows', p_status, n; END IF;
  EXCEPTION WHEN check_violation THEN refused := refused + 1;
  END;
  BEGIN
    UPDATE post_versions SET media_urls = coalesce(media_urls, '{}') || ARRAY['https://cdn/new.png'] WHERE id = vid;
  EXCEPTION WHEN check_violation THEN refused := refused + 1;
  END;
  IF refused = 1 THEN RAISE EXCEPTION 'FAIL: % allowed one of content/media but not the other', p_status; END IF;
  RETURN refused = 0;
END $$;

CREATE FUNCTION pg_temp.assert_rule(p_who text, p_editable text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE s text; ok boolean;
BEGIN
  FOR s IN SELECT status FROM v LOOP
    ok := pg_temp.can_edit(s);
    IF ok AND NOT s = ANY (p_editable) THEN
      RAISE EXCEPTION 'FAIL: % could change content in %', p_who, s;
    ELSIF NOT ok AND s = ANY (p_editable) THEN
      RAISE EXCEPTION 'FAIL: % could not change content in %', p_who, s;
    END IF;
  END LOOP;
END $$;

-- ── Owner and Admin: until it goes to the Client ───────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_rule('the Owner', ARRAY['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY']);
RESET ROLE;

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_rule('an Admin', ARRAY['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY']);
RESET ROLE;

-- ── A Member: drafting, and addressing requested changes ───────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_rule('a Member', ARRAY['DRAFT', 'CHANGES_REQUESTED']);

-- Other fields stay editable after content locks (dates, title).
DO $$
DECLARE n int;
BEGIN
  UPDATE post_versions SET title = 'Retitled while pending', target_date = now() + interval '3 days'
  WHERE id = 'e1000000-0000-4000-8000-000000000003';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: a title/date change in PENDING_APPROVAL was refused'; END IF;
END $$;
RESET ROLE;

-- ── Server-side callers (no JWT) follow the status rule ────────────────────
SELECT set_config('request.jwt.claims', '', true);
SELECT pg_temp.assert_rule('a server-side caller', ARRAY['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY']);

\echo 'content_edit_rule: all assertions passed'
ROLLBACK;
