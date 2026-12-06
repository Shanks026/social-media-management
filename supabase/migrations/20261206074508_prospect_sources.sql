-- #308 (spec #301, ADR 0014): a Prospect's source is a Key of its
-- workspace's prospect_source Vocabulary.
--
-- prospects.source already stores today's Keys (manual, apollo, …), which the
-- #303 backfill gave every workspace. Any other stored text becomes a value
-- of that workspace's Vocabulary (Key from the text, Label the text), so no
-- record loses its source. Then:
--   * a trigger refuses a source that isn't a value of the Prospect's own
--     workspace, or an archived one on a new Prospect or a change of source
--     (invalid_vocabulary_value); a Prospect already holding an archived source still
--     saves other changes;
--   * prospects.source is registered in vocabulary_references, so a source a
--     Prospect uses can't be deleted (vocabulary_value_in_use), only archived.

-- ── Stored values outside the Vocabulary become values of it ──────────────
-- Runs with no signed-in caller, as the #303 backfill does.
INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label)
SELECT DISTINCT ON (p.user_id, public.vocabulary_key_from_label(p.source))
       p.user_id, 'prospect_source', public.vocabulary_key_from_label(p.source), left(btrim(p.source), 80)
FROM public.prospects p
WHERE btrim(p.source) <> ''
  AND NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                  WHERE v.user_id = p.user_id AND v.vocabulary = 'prospect_source'
                    AND v.key = public.vocabulary_key_from_label(p.source))
ORDER BY p.user_id, public.vocabulary_key_from_label(p.source), p.source
ON CONFLICT (user_id, vocabulary, key) DO NOTHING;

UPDATE public.prospects p
SET source = CASE WHEN btrim(p.source) = '' THEN 'manual' ELSE public.vocabulary_key_from_label(p.source) END
WHERE p.source IS DISTINCT FROM
      CASE WHEN btrim(p.source) = '' THEN 'manual' ELSE public.vocabulary_key_from_label(p.source) END;

-- ── The Key check ─────────────────────────────────────────────────────────
-- INVOKER: a caller writes Prospects only in its own workspace, whose
-- Vocabulary it reads.
CREATE FUNCTION public.check_prospect_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.source IS NOT DISTINCT FROM OLD.source
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                 WHERE v.user_id = NEW.user_id AND v.vocabulary = 'prospect_source'
                   AND v.key = NEW.source AND NOT v.is_archived) THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" isn''t one of this workspace''s Prospect sources. Pick a source from Settings → Lists.', NEW.source));
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.check_prospect_source() IS
  'prospects.source must be an active Key of the workspace''s prospect_source Vocabulary (archived kept on unchanged rows). #308.';

CREATE TRIGGER check_prospect_source
  BEFORE INSERT OR UPDATE OF source, user_id ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.check_prospect_source();

-- ── A used source is archived, not deleted ────────────────────────────────
INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column)
VALUES ('prospect_source', 'public.prospects', 'source');
