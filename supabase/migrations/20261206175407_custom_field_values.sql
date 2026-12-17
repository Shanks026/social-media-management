-- #320 (spec #317, ADR 0014): Custom field values on Clients.
--
-- A Client holds its values in clients.custom_fields, an object from field
-- Key to value. check_custom_fields(record_type), a BEFORE INSERT OR UPDATE
-- row trigger, runs when the object changes:
--   * empty values (null, "", false, []) are dropped: never stored;
--   * the object must be a JSON object (invalid_custom_field_value);
--   * the workspace's Plan must include Custom fields (plan_feature:custom_fields);
--   * each new or changed Key must be an active field of the record's
--     workspace and record type (invalid_vocabulary_value); an untouched
--     value of an archived field stays;
--   * each new or changed value must have its type's shape
--     (invalid_custom_field_value): text up to 500 characters, long text up
--     to 10,000, a URL starting http(s):// up to 2,000, a JSON number for
--     number and money, a real YYYY-MM-DD date, true for a checkbox. Select
--     values arrive with #321 and are refused until then.
--
-- set_custom_field(record_type, record_id, key, value) changes one Key in one
-- UPDATE (an empty value removes it), as the caller (INVOKER), so the
-- record's own RLS and write triggers decide who may fill it: Client writes
-- stay Owner/Admin (refuse_writes_unless_admin: not_allowed).
--
-- custom_field_usage(field) counts the records that hold a field's value;
-- get_custom_field_usage() answers for the caller's workspace (Settings shows
-- "filled on"); a field any record holds can't be deleted
-- (custom_field_in_use), only archived. #322 extends these to Prospects and
-- Deliverables.

ALTER TABLE public.clients ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ── The value check ───────────────────────────────────────────────────────

CREATE FUNCTION public.custom_field_value_error(p_type text, p_value jsonb)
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
    ELSE
      RETURN 'a value of a type this workspace can''t store yet';
  END CASE;
  RETURN NULL;
END;
$function$;

COMMENT ON FUNCTION public.custom_field_value_error(text, jsonb) IS
  'What a Custom field value of the given type should be, or NULL when it is valid. #320.';

CREATE FUNCTION public.check_custom_fields()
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
  END LOOP;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.check_custom_fields() IS
  'Checks a record''s changed Custom field values against its workspace''s fields of TG_ARGV[0]. #320.';

CREATE TRIGGER check_custom_fields
  BEFORE INSERT OR UPDATE OF custom_fields ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.check_custom_fields('client');

-- ── One value at a time ───────────────────────────────────────────────────

CREATE FUNCTION public.set_custom_field(p_record_type text, p_record_id uuid, p_key text, p_value jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_clear constant boolean := p_value IS NULL OR p_value IN ('null'::jsonb, '""'::jsonb, 'false'::jsonb, '[]'::jsonb);
BEGIN
  IF p_record_type = 'client' THEN
    UPDATE public.clients
    SET custom_fields = CASE WHEN v_clear THEN custom_fields - p_key
                             ELSE custom_fields || jsonb_build_object(p_key, p_value) END
    WHERE id = p_record_id;
  ELSE
    PERFORM public.refuse('not_allowed', 'Custom fields are for Clients, Prospects and Deliverables.');
  END IF;

  IF NOT FOUND THEN
    PERFORM public.refuse('not_allowed', 'You can''t change this record.');
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_custom_field(text, uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_custom_field(text, uuid, text, jsonb) TO authenticated;

COMMENT ON FUNCTION public.set_custom_field(text, uuid, text, jsonb) IS
  'Sets (or, for an empty value, removes) one Custom field value of a record, as the caller. #320.';

-- ── Usage ─────────────────────────────────────────────────────────────────

CREATE FUNCTION public.custom_field_usage(p_field public.custom_field_definitions)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE p_field.record_type
    WHEN 'client' THEN (SELECT count(*) FROM public.clients c
                        WHERE c.user_id = p_field.user_id AND c.custom_fields ? p_field.key)
    ELSE 0
  END;
$function$;

REVOKE ALL ON FUNCTION public.custom_field_usage(public.custom_field_definitions) FROM PUBLIC, anon, authenticated;

-- DEFINER so the count covers records the caller's RLS hides; it answers for
-- the caller's own workspace only.
CREATE FUNCTION public.get_custom_field_usage()
 RETURNS TABLE (field_id uuid, records bigint)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT f.id, public.custom_field_usage(f)
  FROM public.custom_field_definitions f
  WHERE f.user_id = public.get_my_agency_user_id()
    AND public.custom_field_usage(f) > 0;
$function$;

REVOKE ALL ON FUNCTION public.get_custom_field_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_custom_field_usage() TO authenticated;

COMMENT ON FUNCTION public.get_custom_field_usage() IS
  'How many records hold each Custom field of the caller''s workspace (fields held by none are left out). #320.';

-- A field a record holds is archived, not deleted. Deletes without a
-- signed-in caller (purging a workspace) pass.
CREATE FUNCTION public.custom_field_delete_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND public.custom_field_usage(OLD) > 0 THEN
    PERFORM public.refuse('custom_field_in_use',
      format('Records still hold "%s". Archive it instead.', OLD.label));
  END IF;
  RETURN OLD;
END;
$function$;

CREATE TRIGGER custom_field_delete_guard
  BEFORE DELETE ON public.custom_field_definitions
  FOR EACH ROW EXECUTE FUNCTION public.custom_field_delete_guard();
