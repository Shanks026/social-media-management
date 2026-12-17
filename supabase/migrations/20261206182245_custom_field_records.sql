-- #322 (spec #317, ADR 0014): Custom field values on Prospects and Deliverables.
--
-- prospects.custom_fields and posts.custom_fields (the Deliverable, not its
-- Version, so a revision keeps them) take the same check as clients, for
-- their own record type. posts has no user_id, so check_custom_fields finds
-- a Deliverable's workspace through its Client. set_custom_field,
-- custom_field_usage and custom_field_option_usage learn both record types;
-- set_custom_field still runs as the caller, so Prospects stay Owner/Admin
-- (their RLS) and any workspace user may fill a Deliverable's fields.

ALTER TABLE public.prospects ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.posts ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;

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
  -- posts has no user_id: a Deliverable's workspace is its Client's.
  v_workspace uuid := CASE TG_TABLE_NAME
    WHEN 'posts' THEN (SELECT c.user_id FROM public.clients c WHERE c.id = (to_jsonb(NEW) ->> 'client_id')::uuid)
    ELSE (to_jsonb(NEW) ->> 'user_id')::uuid END;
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

  IF NOT coalesce((SELECT p.custom_fields FROM public.agency_plan p WHERE p.user_id = v_workspace), false) THEN
    PERFORM public.refuse('plan_feature:custom_fields', 'This Workspace''s Plan doesn''t include this feature.');
  END IF;

  FOR r IN
    SELECT e.key, e.value FROM jsonb_each(NEW.custom_fields) e
    WHERE v_old -> e.key IS DISTINCT FROM e.value
  LOOP
    SELECT * INTO v_field FROM public.custom_field_definitions f
    WHERE f.user_id = v_workspace AND f.record_type = v_record_type AND f.key = r.key;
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

CREATE TRIGGER check_custom_fields
  BEFORE INSERT OR UPDATE OF custom_fields ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.check_custom_fields('prospect');

CREATE TRIGGER check_custom_fields
  BEFORE INSERT OR UPDATE OF custom_fields ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.check_custom_fields('deliverable');

-- ── One value at a time, for every record type ────────────────────────────

CREATE OR REPLACE FUNCTION public.set_custom_field(p_record_type text, p_record_id uuid, p_key text, p_value jsonb)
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
  ELSIF p_record_type = 'prospect' THEN
    UPDATE public.prospects
    SET custom_fields = CASE WHEN v_clear THEN custom_fields - p_key
                             ELSE custom_fields || jsonb_build_object(p_key, p_value) END
    WHERE id = p_record_id;
  ELSIF p_record_type = 'deliverable' THEN
    UPDATE public.posts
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

-- ── Usage across record types ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.custom_field_usage(p_field public.custom_field_definitions)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE p_field.record_type
    WHEN 'client' THEN (SELECT count(*) FROM public.clients c
                        WHERE c.user_id = p_field.user_id AND c.custom_fields ? p_field.key)
    WHEN 'prospect' THEN (SELECT count(*) FROM public.prospects r
                          WHERE r.user_id = p_field.user_id AND r.custom_fields ? p_field.key)
    WHEN 'deliverable' THEN (SELECT count(*) FROM public.posts r JOIN public.clients c ON c.id = r.client_id
                             WHERE c.user_id = p_field.user_id AND r.custom_fields ? p_field.key)
    ELSE 0
  END;
$function$;

CREATE OR REPLACE FUNCTION public.custom_field_option_usage(p_field public.custom_field_definitions, p_key text)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE p_field.record_type
    WHEN 'client' THEN (SELECT count(*) FROM public.clients r
                        WHERE r.user_id = p_field.user_id
                          AND (r.custom_fields -> p_field.key = to_jsonb(p_key)
                               OR r.custom_fields -> p_field.key @> jsonb_build_array(p_key)))
    WHEN 'prospect' THEN (SELECT count(*) FROM public.prospects r
                          WHERE r.user_id = p_field.user_id
                            AND (r.custom_fields -> p_field.key = to_jsonb(p_key)
                                 OR r.custom_fields -> p_field.key @> jsonb_build_array(p_key)))
    WHEN 'deliverable' THEN (SELECT count(*) FROM public.posts r JOIN public.clients c ON c.id = r.client_id
                             WHERE c.user_id = p_field.user_id
                               AND (r.custom_fields -> p_field.key = to_jsonb(p_key)
                                    OR r.custom_fields -> p_field.key @> jsonb_build_array(p_key)))
    ELSE 0
  END;
$function$;
