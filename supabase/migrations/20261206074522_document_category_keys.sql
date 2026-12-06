-- #305 (spec #301, ADR 0014): document categories come from the workspace's
-- document_category Vocabulary, one list for Client and Prospect documents.
--
-- client_documents.category now stores a Key:
--   * the old CHECK of display strings goes, and the default becomes 'other';
--   * stored display strings are rewritten to Keys (vocabulary_key_from_label),
--     and a stored category the defaults lack becomes a value of that
--     workspace's Vocabulary instead of being lost;
--   * a trigger refuses (invalid_vocabulary_value) a Key the workspace's
--     Vocabulary lacks, and an archived Key on a new document or on a change
--     to a different category; a document already in an archived category
--     still saves other changes;
--   * the column registers in vocabulary_references, so a used category can't
--     be deleted, only archived.
-- Which categories are confidential by default is each value's
-- confidential_by_default, read by the upload dialog.

ALTER TABLE public.client_documents DROP CONSTRAINT client_documents_category_check;
ALTER TABLE public.client_documents ALTER COLUMN category SET DEFAULT 'other';

-- ── The rewrite ───────────────────────────────────────────────────────────
-- Kept as a function so the SQL test can run it on a legacy fixture. Runs
-- with no signed-in caller (the migration), so adding values passes the
-- Owner/Admin check.

CREATE FUNCTION public.rewrite_document_categories_to_keys()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- Stored categories that aren't a value yet become one, labelled as stored.
  INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label)
  SELECT DISTINCT ON (d.user_id, k.key) d.user_id, 'document_category', k.key, left(btrim(d.category), 80)
  FROM public.client_documents d
  CROSS JOIN LATERAL (
    SELECT rtrim(left(public.vocabulary_key_from_label(d.category), 64), '_') AS key
  ) k
  WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabulary_values v
    WHERE v.user_id = d.user_id AND v.vocabulary = 'document_category' AND v.key = k.key)
  ORDER BY d.user_id, k.key, d.category
  ON CONFLICT (user_id, vocabulary, key) DO NOTHING;

  UPDATE public.client_documents d
  SET category = rtrim(left(public.vocabulary_key_from_label(d.category), 64), '_')
  WHERE d.category IS DISTINCT FROM rtrim(left(public.vocabulary_key_from_label(d.category), 64), '_');
END;
$function$;

REVOKE ALL ON FUNCTION public.rewrite_document_categories_to_keys() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rewrite_document_categories_to_keys() IS
  'Rewrites stored document categories to Vocabulary Keys, adding unknown ones as values. The #305 migration; idempotent.';

SELECT public.rewrite_document_categories_to_keys();

-- ── The Key check ─────────────────────────────────────────────────────────
-- Invoker: the caller reads its own workspace's values (RLS), so another
-- workspace's Key is as unknown as a made-up one.

CREATE FUNCTION public.check_document_category()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_archived boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.category IS NOT DISTINCT FROM OLD.category THEN
    RETURN NEW;
  END IF;

  SELECT v.is_archived INTO v_archived
  FROM public.vocabulary_values v
  WHERE v.user_id = NEW.user_id AND v.vocabulary = 'document_category' AND v.key = NEW.category;

  IF NOT FOUND THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" isn''t one of this workspace''s document categories.', NEW.category));
  END IF;
  IF v_archived THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      'This document category is archived. Pick another one.');
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER check_document_category
  BEFORE INSERT OR UPDATE OF category ON public.client_documents
  FOR EACH ROW EXECUTE FUNCTION public.check_document_category();

-- ── Register the column ───────────────────────────────────────────────────

INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column)
VALUES ('document_category', 'public.client_documents', 'category');
