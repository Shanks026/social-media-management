-- #259 (ADR 0009): document collections and the Reports page need their Plan
-- flags in the database. Without documents_collections, creating a collection
-- or moving a document into one is refused; existing collections stay
-- readable and documents can still leave them. Without reports, the client
-- report is refused. Campaign analytics stays on every Plan.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/collections_reports_flags.test.sql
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

-- A collection with one document in it, and one loose document, made while
-- the Plan had collections.
UPDATE agency_plan SET documents_collections = true, reports = true
WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO document_collections (id, user_id, client_id, name)
VALUES ('dc259000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        'c1111111-1111-4111-8111-111111111111', 'Contracts');
INSERT INTO client_documents (id, user_id, client_id, display_name, original_filename, storage_path, collection_id, file_size_bytes, mime_type)
VALUES ('d0259000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
        'In it', 'a.pdf', '11111111-1111-4111-8111-111111111111/a.pdf', 'dc259000-0000-4000-8000-000000000001', 10, 'application/pdf'),
       ('d0259000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
        'Loose', 'b.pdf', '11111111-1111-4111-8111-111111111111/b.pdf', NULL, 10, 'application/pdf');

-- With both features, the Admin can use both.
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.get_client_report('c1111111-1111-4111-8111-111111111111') IS NULL THEN
    RAISE EXCEPTION 'FAIL: no client report with the reports feature';
  END IF;
END $$;
RESET ROLE;

-- ── Downgraded: neither feature ───────────────────────────────────────────
UPDATE agency_plan SET documents_collections = false, reports = false
WHERE user_id = '11111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$INSERT INTO document_collections (user_id, client_id, name)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'New')$q$,
  'plan_feature:documents_collections', 'a collection was created without the feature');
SELECT pg_temp.expect_key(
  $q$UPDATE client_documents SET collection_id = 'dc259000-0000-4000-8000-000000000001'
     WHERE id = 'd0259000-0000-4000-8000-000000000002'$q$,
  'plan_feature:documents_collections', 'a document was moved into a collection without the feature');
SELECT pg_temp.expect_key(
  $q$INSERT INTO client_documents (user_id, client_id, display_name, original_filename, storage_path, collection_id, file_size_bytes, mime_type)
     VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
             'Straight in', 'c.pdf', '11111111-1111-4111-8111-111111111111/c.pdf', 'dc259000-0000-4000-8000-000000000001', 10, 'application/pdf')$q$,
  'plan_feature:documents_collections', 'a document was uploaded into a collection without the feature');
-- Collections stay readable; documents can leave them and be edited; loose
-- uploads still work.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM document_collections WHERE id = 'dc259000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL: a collection isn''t readable after a downgrade';
  END IF;
END $$;
UPDATE client_documents SET display_name = 'Renamed' WHERE id = 'd0259000-0000-4000-8000-000000000001';
UPDATE client_documents SET collection_id = NULL WHERE id = 'd0259000-0000-4000-8000-000000000001';
INSERT INTO client_documents (user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type)
VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
        'Loose upload', 'd.pdf', '11111111-1111-4111-8111-111111111111/d.pdf', 10, 'application/pdf');

-- Reports: the client report is refused; campaign analytics isn't.
SELECT pg_temp.expect_key(
  $q$SELECT public.get_client_report('c1111111-1111-4111-8111-111111111111')$q$,
  'plan_feature:reports', 'a client report was read without the feature');
RESET ROLE;

INSERT INTO campaigns (id, user_id, client_id, name)
VALUES ('ca259000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        'c1111111-1111-4111-8111-111111111111', 'Analytics check');
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT public.get_campaign_analytics('ca259000-0000-4000-8000-000000000001');
RESET ROLE;

ROLLBACK;
\echo 'collections_reports_flags: all assertions passed'
