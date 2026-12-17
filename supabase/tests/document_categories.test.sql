-- #305 (spec #301, ADR 0014): document categories come from the workspace's
-- document_category Vocabulary, one list for Client and Prospect documents.
-- client_documents.category stores a Key, checked by a trigger: an unknown Key,
-- another workspace's Key, or an archived Key on a new document (or a change
-- to one) is refused with invalid_vocabulary_value; a document that already
-- holds an archived Key still saves other changes. Stored display text was
-- rewritten to Keys, and a used category can't be deleted.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/document_categories.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…;
-- Client c111…, Prospect created below.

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

-- A document of the seeded Client with the given category.
CREATE FUNCTION pg_temp.doc_sql(p_category text) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    $q$INSERT INTO client_documents (user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type, category)
       VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
               'Doc', 'a.pdf', '11111111-1111-4111-8111-111111111111/a.pdf', 10, 'application/pdf', %L)$q$,
    p_category);
$$;
GRANT EXECUTE ON FUNCTION pg_temp.doc_sql(text) TO authenticated;

-- ── The column is registered and has no CHECK left ────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE vocabulary = 'document_category' AND table_name = 'public.client_documents'::regclass
                   AND key_column = 'category') THEN
    RAISE EXCEPTION 'FAIL: client_documents.category is not registered in vocabulary_references';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_documents_category_check') THEN
    RAISE EXCEPTION 'FAIL: the old category CHECK is still there';
  END IF;
  IF (SELECT column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'client_documents' AND column_name = 'category')
     IS DISTINCT FROM '''other''::text' THEN
    RAISE EXCEPTION 'FAIL: a document without a category does not default to the other Key';
  END IF;
END $$;

-- ── The rewrite: display text becomes Keys; unknown text becomes a value ──
-- A fixture of legacy rows, written past the Key check as the migration found them.
ALTER TABLE public.client_documents DISABLE TRIGGER check_document_category;
INSERT INTO client_documents (id, user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type, category)
VALUES
  ('d0305000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
   'Old contract', 'a.pdf', 'x/a.pdf', 10, 'application/pdf', 'Contract'),
  ('d0305000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
   'Old finance', 'b.pdf', 'x/b.pdf', 10, 'application/pdf', 'Invoice / Finance'),
  ('d0305000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
   'Old shot list', 'c.pdf', 'x/c.pdf', 10, 'application/pdf', 'Shot Lists'),
  ('d0305000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
   'Already a Key', 'd.pdf', 'x/d.pdf', 10, 'application/pdf', 'other');
ALTER TABLE public.client_documents ENABLE TRIGGER check_document_category;

SELECT public.rewrite_document_categories_to_keys();

DO $$ BEGIN
  IF (SELECT string_agg(category, ',' ORDER BY id) FROM client_documents WHERE id::text LIKE 'd0305000-%')
     IS DISTINCT FROM 'contract,invoice_finance,shot_lists,other' THEN
    RAISE EXCEPTION 'FAIL: stored categories were not rewritten to Keys (got %)',
      (SELECT string_agg(category, ',' ORDER BY id) FROM client_documents WHERE id::text LIKE 'd0305000-%');
  END IF;
  IF (SELECT label || '/' || is_archived FROM vocabulary_values
      WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'document_category' AND key = 'shot_lists')
     IS DISTINCT FROM 'Shot Lists/false' THEN
    RAISE EXCEPTION 'FAIL: a stored category outside the defaults did not become a value of the workspace';
  END IF;
  IF EXISTS (SELECT 1 FROM client_documents d
             WHERE NOT EXISTS (SELECT 1 FROM vocabulary_values v
                               WHERE v.user_id = d.user_id AND v.vocabulary = 'document_category' AND v.key = d.category)) THEN
    RAISE EXCEPTION 'FAIL: a document holds a category its workspace''s Vocabulary lacks';
  END IF;
END $$;

-- A foreign workspace's value (the Admin's own id stands in for another workspace).
INSERT INTO vocabulary_values (user_id, vocabulary, key, label)
VALUES ('22222222-2222-4222-8222-222222222222', 'document_category', 'secret_plans', 'Secret Plans');

-- A Prospect to file documents under.
INSERT INTO prospects (id, user_id, business_name)
VALUES ('f0305000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Initech');

-- ── As the Owner: Keys are checked ────────────────────────────────────────
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;

-- A known Key, and no category at all (Other), both go in, for a Client and a Prospect.
DO $$ BEGIN EXECUTE pg_temp.doc_sql('nda'); END $$;
INSERT INTO client_documents (user_id, prospect_id, display_name, original_filename, storage_path, file_size_bytes, mime_type, category)
VALUES ('11111111-1111-4111-8111-111111111111', 'f0305000-0000-4000-8000-000000000001',
        'Deck', 'deck.pdf', 'x/deck.pdf', 10, 'application/pdf', 'brand_guidelines');
INSERT INTO client_documents (user_id, client_id, display_name, original_filename, storage_path, file_size_bytes, mime_type)
VALUES ('11111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111',
        'Plain', 'p.pdf', 'x/p.pdf', 10, 'application/pdf');

SELECT pg_temp.expect_key(pg_temp.doc_sql('Contract'), 'invalid_vocabulary_value',
  'a display string went in as a category');
SELECT pg_temp.expect_key(pg_temp.doc_sql('made_up'), 'invalid_vocabulary_value',
  'an unknown Key went in as a category');
SELECT pg_temp.expect_key(pg_temp.doc_sql('secret_plans'), 'invalid_vocabulary_value',
  'another workspace''s Key went in as a category');
SELECT pg_temp.expect_key(
  $q$UPDATE client_documents SET category = 'made_up' WHERE id = 'd0305000-0000-4000-8000-000000000001'$q$,
  'invalid_vocabulary_value', 'a document was moved to an unknown category');

-- An archived category: refused on new documents and on a change to it, but a
-- document that already has it still saves other changes.
UPDATE vocabulary_values SET is_archived = true
WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'document_category' AND key = 'contract';

SELECT pg_temp.expect_key(pg_temp.doc_sql('contract'), 'invalid_vocabulary_value',
  'a new document went into an archived category');
SELECT pg_temp.expect_key(
  $q$UPDATE client_documents SET category = 'contract' WHERE id = 'd0305000-0000-4000-8000-000000000002'$q$,
  'invalid_vocabulary_value', 'a document was moved into an archived category');
UPDATE client_documents SET display_name = 'Old contract, renamed' WHERE id = 'd0305000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF (SELECT display_name || '/' || category FROM client_documents WHERE id = 'd0305000-0000-4000-8000-000000000001')
     IS DISTINCT FROM 'Old contract, renamed/contract' THEN
    RAISE EXCEPTION 'FAIL: a document in an archived category could not save another change';
  END IF;
END $$;

-- ── A used category can't be deleted, only archived ───────────────────────
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
       AND vocabulary = 'document_category' AND key = 'shot_lists'$q$,
  'vocabulary_value_in_use', 'a category a document uses was deleted');
DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
  AND vocabulary = 'document_category' AND key = 'sop';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
             AND vocabulary = 'document_category' AND key = 'sop') THEN
    RAISE EXCEPTION 'FAIL: an unused category could not be deleted';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
\echo 'document_categories.test.sql: all assertions passed'
