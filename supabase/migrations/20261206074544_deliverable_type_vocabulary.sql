-- #306 (spec #301, ADR 0014): Deliverable types come from the workspace's
-- deliverable_type Vocabulary.
--
-- post_versions.deliverable_type keeps its Key as text (nullable). Today's
-- Keys are already the Vocabulary's Keys (default_vocabulary_values()), so
-- they stay. Free text stored before Vocabularies (the column never had a
-- CHECK) becomes a value of that workspace's Vocabulary, its Key made from the
-- text and the record rewritten to it; blank text becomes NULL.
--
-- A trigger checks the Key: it must be a value of the record's workspace's
-- Vocabulary (invalid_vocabulary_value otherwise), and not archived when a
-- Version is created or its type changes. A Version that already holds an
-- archived type keeps it through other edits, and a revision carries its
-- Deliverable's type on. The approval path is untouched: platforms decide it
-- (ADR 0014); types carry no Anchor.

-- ── Register the column ───────────────────────────────────────────────────
-- vocabulary_usage() now counts it: a type in use can't be deleted.
INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column, workspace_expr)
VALUES ('deliverable_type', 'public.post_versions', 'deliverable_type',
        '(SELECT c.user_id FROM public.clients c WHERE c.id = r.client_id)');

-- ── Adopt stored values the Vocabulary doesn't know ───────────────────────
-- For every record column registered for p_vocabulary: blank text becomes
-- NULL; any other stored value that isn't a Key of its workspace's Vocabulary
-- becomes one (Label = the text, Key from the Label, merged with an existing
-- value of that Key) and the records are rewritten to the Key. Idempotent.
-- Migrations only.
CREATE FUNCTION public.adopt_unknown_vocabulary_values(p_vocabulary text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  ref record;
  v record;
  v_label text;
  v_key text;
BEGIN
  FOR ref IN
    SELECT vr.table_name AS tbl, vr.key_column AS col, vr.workspace_expr AS ws
    FROM public.vocabulary_references vr
    WHERE vr.vocabulary = p_vocabulary
  LOOP
    EXECUTE format('UPDATE %s r SET %I = NULL WHERE btrim(r.%I::text) = %L',
                   ref.tbl, ref.col, ref.col, '');

    FOR v IN EXECUTE format(
      'SELECT DISTINCT (%1$s) AS workspace, r.%2$I::text AS raw FROM %3$s r
       WHERE r.%2$I IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.vocabulary_values vv
                         WHERE vv.user_id = (%1$s) AND vv.vocabulary = %4$L AND vv.key = r.%2$I::text)',
      ref.ws, ref.col, ref.tbl, p_vocabulary)
    LOOP
      CONTINUE WHEN v.workspace IS NULL;
      v_label := left(btrim(v.raw), 80);
      v_key := rtrim(left(public.vocabulary_key_from_label(v_label), 64), '_');

      INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label)
      VALUES (v.workspace, p_vocabulary, v_key, v_label)
      ON CONFLICT (user_id, vocabulary, key) DO NOTHING;

      EXECUTE format('UPDATE %s r SET %I = $1 WHERE r.%I::text = $2 AND (%s) = $3',
                     ref.tbl, ref.col, ref.col, ref.ws)
        USING v_key, v.raw, v.workspace;
    END LOOP;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.adopt_unknown_vocabulary_values(text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.adopt_unknown_vocabulary_values(text) IS
  'Makes stored values a Vocabulary doesn''t know into values of their workspace''s Vocabulary and rewrites the records to the Keys. Migrations only (#306).';

-- ── The Key check ─────────────────────────────────────────────────────────
-- INVOKER: a workspace user reads its own clients and Vocabulary values;
-- definer RPCs (create_revision_version) and server callers see everything.
CREATE FUNCTION public.check_deliverable_type()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_archived boolean;
BEGIN
  IF NEW.deliverable_type IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.deliverable_type IS NOT DISTINCT FROM OLD.deliverable_type
     AND NEW.client_id IS NOT DISTINCT FROM OLD.client_id THEN
    RETURN NEW;
  END IF;

  SELECT vv.is_archived INTO v_archived
  FROM public.clients c
  JOIN public.vocabulary_values vv
    ON vv.user_id = c.user_id AND vv.vocabulary = 'deliverable_type' AND vv.key = NEW.deliverable_type
  WHERE c.id = NEW.client_id;

  IF NOT FOUND THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" isn''t one of this workspace''s Deliverable types.', NEW.deliverable_type));
  END IF;

  IF v_archived THEN
    -- A revision carries its Deliverable's type on, archived or not.
    IF TG_OP = 'INSERT' AND EXISTS (
         SELECT 1 FROM public.post_versions pv
         WHERE pv.post_id = NEW.post_id AND pv.deliverable_type = NEW.deliverable_type) THEN
      RETURN NEW;
    END IF;
    PERFORM public.refuse('invalid_vocabulary_value',
      'This Deliverable type is archived. Pick another one, or restore it in Settings → Lists.');
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.check_deliverable_type() FROM PUBLIC, anon;

COMMENT ON FUNCTION public.check_deliverable_type() IS
  'post_versions.deliverable_type is an active Key of the workspace''s deliverable_type Vocabulary (archived kept on existing records). #306, ADR 0014.';

CREATE TRIGGER check_deliverable_type
  BEFORE INSERT OR UPDATE OF deliverable_type, client_id ON public.post_versions
  FOR EACH ROW EXECUTE FUNCTION public.check_deliverable_type();

-- ── Existing records ──────────────────────────────────────────────────────
SELECT public.adopt_unknown_vocabulary_values('deliverable_type');
