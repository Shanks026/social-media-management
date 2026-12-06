-- #321 (spec #317, ADR 0014): single and multi select Custom fields.
--
-- Options are Vocabulary values (ADR 0014) of the custom_field_option
-- Vocabulary, each tied to its field by vocabulary_values.custom_field_id:
--   * custom_field_id is required for custom_field_option and only for it;
--     the field must be a single or multi select of the same workspace, and
--     an option never moves to another field (not_allowed);
--   * Keys stay unique per workspace and Vocabulary, as for every Vocabulary,
--     so an option's Key is unique across the workspace's fields (a second
--     "Bold" becomes bold_2); options are placed at the end of their field;
--   * Owner/Admin write them (the table's Role check) and only on a Plan with
--     Custom fields (plan_feature:custom_fields); other Vocabularies stay on
--     every Plan;
--   * one a record holds is archived, not deleted (vocabulary_value_in_use);
--     get_custom_field_option_usage() says which options records hold.
--
-- Values: a single select holds one option Key, a multi select a non-empty
-- array of distinct option Keys. A newly picked option must be an active
-- option of the field (invalid_vocabulary_value); an archived option a
-- record already holds may stay.

-- ── Options on the Vocabulary table ───────────────────────────────────────

ALTER TABLE public.vocabulary_values
  ADD COLUMN custom_field_id uuid REFERENCES public.custom_field_definitions (id) ON DELETE CASCADE;

CREATE INDEX vocabulary_values_custom_field_id_idx ON public.vocabulary_values (custom_field_id);

ALTER TABLE public.vocabulary_values
  DROP CONSTRAINT vocabulary_values_vocabulary_check,
  ADD CONSTRAINT vocabulary_values_vocabulary_check CHECK (vocabulary = ANY (ARRAY[
    'finance_category', 'document_category', 'deliverable_type',
    'industry', 'client_tier', 'prospect_source', 'prospect_stage', 'custom_field_option'])),
  ADD CONSTRAINT vocabulary_values_custom_field_check CHECK (
    (vocabulary = 'custom_field_option') = (custom_field_id IS NOT NULL));

-- Positions per field for options; per Vocabulary for the rest.
CREATE OR REPLACE FUNCTION public.vocabulary_value_defaults()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_base text;
  v_key text;
  v_n int := 1;
BEGIN
  IF NEW.is_system AND auth.uid() IS NOT NULL THEN
    PERFORM public.refuse('not_allowed', 'System values come with Tercero and can''t be added.');
  END IF;

  IF NEW.key IS NULL THEN
    v_base := public.vocabulary_key_from_label(NEW.label);
    v_key := v_base;
    WHILE EXISTS (SELECT 1 FROM public.vocabulary_values v
                  WHERE v.user_id = NEW.user_id AND v.vocabulary = NEW.vocabulary AND v.key = v_key) LOOP
      v_n := v_n + 1;
      v_key := v_base || '_' || v_n;
    END LOOP;
    NEW.key := v_key;
  END IF;

  IF NEW.position IS NULL THEN
    SELECT coalesce(max(v.position) + 1, 0) INTO NEW.position
    FROM public.vocabulary_values v
    WHERE v.user_id = NEW.user_id AND v.vocabulary = NEW.vocabulary
      AND v.custom_field_id IS NOT DISTINCT FROM NEW.custom_field_id;
  END IF;

  RETURN NEW;
END;
$function$;

-- An option belongs to a select field of its workspace, for good.
CREATE FUNCTION public.custom_field_option_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.custom_field_id IS DISTINCT FROM OLD.custom_field_id THEN
      PERFORM public.refuse('not_allowed', 'An option stays with its field. Add it to the other field instead.');
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.vocabulary = 'custom_field_option' AND NOT EXISTS (
    SELECT 1 FROM public.custom_field_definitions f
    WHERE f.id = NEW.custom_field_id AND f.user_id = NEW.user_id
      AND f.type IN ('single_select', 'multi_select')) THEN
    PERFORM public.refuse('not_allowed', 'Options belong to single and multi select fields.');
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER custom_field_option_rules
  BEFORE INSERT OR UPDATE ON public.vocabulary_values
  FOR EACH ROW EXECUTE FUNCTION public.custom_field_option_rules();

CREATE TRIGGER require_custom_fields
  BEFORE INSERT OR UPDATE ON public.vocabulary_values
  FOR EACH ROW WHEN (NEW.vocabulary = 'custom_field_option')
  EXECUTE FUNCTION public.refuse_without_plan_feature('custom_fields');

-- ── Which options records hold ────────────────────────────────────────────

CREATE FUNCTION public.custom_field_option_usage(p_field public.custom_field_definitions, p_key text)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE p_field.record_type
    WHEN 'client' THEN (SELECT count(*) FROM public.clients c
                        WHERE c.user_id = p_field.user_id
                          AND (c.custom_fields -> p_field.key = to_jsonb(p_key)
                               OR c.custom_fields -> p_field.key @> jsonb_build_array(p_key)))
    ELSE 0
  END;
$function$;

REVOKE ALL ON FUNCTION public.custom_field_option_usage(public.custom_field_definitions, text) FROM PUBLIC, anon, authenticated;

-- DEFINER so the answer covers records the caller's RLS hides; it answers
-- for the caller's own workspace only.
CREATE FUNCTION public.get_custom_field_option_usage()
 RETURNS TABLE (field_id uuid, key text)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT f.id, v.key
  FROM public.custom_field_definitions f
  JOIN public.vocabulary_values v ON v.custom_field_id = f.id
  WHERE f.user_id = public.get_my_agency_user_id()
    AND public.custom_field_option_usage(f, v.key) > 0;
$function$;

REVOKE ALL ON FUNCTION public.get_custom_field_option_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_custom_field_option_usage() TO authenticated;

COMMENT ON FUNCTION public.get_custom_field_option_usage() IS
  'Which select options of the caller''s workspace''s Custom fields records hold. #321.';

CREATE FUNCTION public.custom_field_option_delete_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_field public.custom_field_definitions;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN OLD;
  END IF;
  SELECT * INTO v_field FROM public.custom_field_definitions f WHERE f.id = OLD.custom_field_id;
  IF FOUND AND public.custom_field_option_usage(v_field, OLD.key) > 0 THEN
    PERFORM public.refuse('vocabulary_value_in_use',
      format('Records still use "%s". Archive it instead.', OLD.label));
  END IF;
  RETURN OLD;
END;
$function$;

CREATE TRIGGER custom_field_option_delete_guard
  BEFORE DELETE ON public.vocabulary_values
  FOR EACH ROW WHEN (OLD.vocabulary = 'custom_field_option')
  EXECUTE FUNCTION public.custom_field_option_delete_guard();

-- ── Select values ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.custom_field_value_error(p_type text, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_kind constant text := jsonb_typeof(p_value);
  v_text text;
BEGIN
  IF v_kind = 'string' THEN
    v_text := p_value #>> '{}';
  END IF;
  CASE p_type
    WHEN 'text' THEN
      IF v_kind <> 'string' OR length(v_text) > 500 THEN RETURN 'text of up to 500 characters'; END IF;
    WHEN 'long_text' THEN
      IF v_kind <> 'string' OR length(v_text) > 10000 THEN RETURN 'text of up to 10,000 characters'; END IF;
    WHEN 'url' THEN
      IF v_kind <> 'string' OR length(v_text) > 2000 OR v_text !~* '^https?://\S+$' THEN
        RETURN 'a link starting with http:// or https://';
      END IF;
    WHEN 'number', 'money' THEN
      IF v_kind <> 'number' THEN RETURN 'a number'; END IF;
    WHEN 'date' THEN
      IF v_kind <> 'string' OR v_text !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN 'a date (YYYY-MM-DD)'; END IF;
      BEGIN
        PERFORM v_text::date;
      EXCEPTION WHEN OTHERS THEN
        RETURN 'a date (YYYY-MM-DD)';
      END;
    WHEN 'checkbox' THEN
      IF p_value <> 'true'::jsonb THEN RETURN 'true or nothing'; END IF;
    WHEN 'single_select' THEN
      IF v_kind <> 'string' THEN RETURN 'one of its options'; END IF;
    WHEN 'multi_select' THEN
      IF v_kind <> 'array'
         OR jsonb_array_length(p_value) = 0
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_value) e WHERE jsonb_typeof(e) <> 'string')
         OR (SELECT count(DISTINCT e) FROM jsonb_array_elements(p_value) e) <> jsonb_array_length(p_value) THEN
        RETURN 'some of its options, each once';
      END IF;
    ELSE
      RETURN 'a value of a type this workspace can''t store';
  END CASE;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_custom_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_record_type constant text := TG_ARGV[0];
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN OLD.custom_fields ELSE '{}'::jsonb END;
  v_field public.custom_field_definitions;
  v_problem text;
  v_keys text[];
  v_kept text[];
  v_bad text;
  r record;
BEGIN
  IF NEW.custom_fields IS NULL OR jsonb_typeof(NEW.custom_fields) <> 'object' THEN
    PERFORM public.refuse('invalid_custom_field_value', 'Custom fields must be an object of field Keys and values.');
  END IF;

  -- Empty values are never stored.
  SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO NEW.custom_fields
  FROM jsonb_each(NEW.custom_fields) e
  WHERE e.value NOT IN ('null'::jsonb, '""'::jsonb, 'false'::jsonb, '[]'::jsonb);

  IF NEW.custom_fields = v_old THEN
    RETURN NEW;
  END IF;

  IF NOT coalesce((SELECT p.custom_fields FROM public.agency_plan p WHERE p.user_id = NEW.user_id), false) THEN
    PERFORM public.refuse('plan_feature:custom_fields', 'This Workspace''s Plan doesn''t include this feature.');
  END IF;

  FOR r IN
    SELECT e.key, e.value FROM jsonb_each(NEW.custom_fields) e
    WHERE v_old -> e.key IS DISTINCT FROM e.value
  LOOP
    SELECT * INTO v_field FROM public.custom_field_definitions f
    WHERE f.user_id = NEW.user_id AND f.record_type = v_record_type AND f.key = r.key;
    IF NOT FOUND OR v_field.is_archived THEN
      PERFORM public.refuse('invalid_vocabulary_value',
        format('"%s" isn''t an active field of this workspace''s %ss.', r.key, v_record_type));
    END IF;
    v_problem := public.custom_field_value_error(v_field.type, r.value);
    IF v_problem IS NOT NULL THEN
      PERFORM public.refuse('invalid_custom_field_value', format('%s needs %s.', v_field.label, v_problem));
    END IF;

    -- Select options: every Key must be an option of the field; one the
    -- record didn't hold before must be active.
    IF v_field.type IN ('single_select', 'multi_select') THEN
      v_keys := CASE WHEN v_field.type = 'single_select' THEN ARRAY[r.value #>> '{}']
                     ELSE ARRAY(SELECT jsonb_array_elements_text(r.value)) END;
      v_kept := CASE jsonb_typeof(v_old -> r.key)
                  WHEN 'string' THEN ARRAY[v_old ->> r.key]
                  WHEN 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_old -> r.key))
                  ELSE ARRAY[]::text[] END;
      SELECT k INTO v_bad FROM unnest(v_keys) k
      WHERE NOT EXISTS (
        SELECT 1 FROM public.vocabulary_values o
        WHERE o.custom_field_id = v_field.id AND o.key = k
          AND (NOT o.is_archived OR k = ANY (v_kept)))
      LIMIT 1;
      IF v_bad IS NOT NULL THEN
        PERFORM public.refuse('invalid_vocabulary_value',
          format('"%s" isn''t an active option of %s.', v_bad, v_field.label));
      END IF;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;
