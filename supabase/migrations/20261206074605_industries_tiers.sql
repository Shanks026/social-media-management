-- #307 (spec #301, ADR 0014): industries and Client tiers come from the
-- workspace's `industry` and `client_tier` Vocabularies.
--
--   * clients.industry and prospects.industry (one list) and clients.tier
--     store Keys. clients.tier changes from the client_tier enum to text and
--     the enum is dropped.
--   * Stored values are rewritten to Keys: today's short values (SaaS,
--     E-Commerce, Real Estate…) and today's labels (Food & Beverage) map to
--     their Key; anything else (General, Healthcare…) becomes a value of that
--     workspace's industry Vocabulary rather than being lost.
--   * A trigger checks each Key against the record's workspace Vocabulary:
--     an unknown Key, another workspace's Key, or an archived Key on a new
--     record or a changed value is refused (invalid_vocabulary_value); a
--     record keeping an archived Key still saves other changes.
--   * Only the Internal client holds the Internal industry and tier
--     (not_allowed); a Prospect never does.
--   * The three columns register in vocabulary_references, so a used value
--     can't be deleted.
--
-- get_clients_with_pipeline needs no change: it compares the columns as text
-- with the filter, which is now a Key.

-- ── Is this Key one of the workspace's active values? ─────────────────────
-- Shared by the per-column triggers. NULL passes (the column decides whether
-- it may be empty). Invoker rights: the caller reads its own workspace's
-- values under RLS; service-role writers read every workspace's.
CREATE FUNCTION public.assert_vocabulary_key(p_workspace uuid, p_vocabulary text, p_key text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_key IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.vocabulary_values v
    WHERE v.user_id = p_workspace AND v.vocabulary = p_vocabulary
      AND v.key = p_key AND NOT v.is_archived
  ) THEN
    PERFORM public.refuse('invalid_vocabulary_value',
      format('"%s" isn''t one of this workspace''s %s.', p_key, CASE p_vocabulary
        WHEN 'industry' THEN 'industries'
        WHEN 'client_tier' THEN 'Client tiers'
        ELSE 'values' END));
  END IF;
END;
$function$;

COMMENT ON FUNCTION public.assert_vocabulary_key(uuid, text, text) IS
  'Refuses invalid_vocabulary_value unless the Key is an active value of the workspace''s Vocabulary (ADR 0014).';

-- ── Legacy text to Keys ───────────────────────────────────────────────────
-- A stored industry as a Key of the workspace: by Key (SaaS -> saas), then by
-- Label (Food & Beverage -> food); otherwise a new value of the workspace
-- keeps the text as its Label. Blank is NULL. Migrations only.
CREATE FUNCTION public.industry_key_from_legacy(p_workspace uuid, p_value text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_text text := nullif(btrim(p_value), '');
  v_key text;
BEGIN
  IF v_text IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT v.key INTO v_key
  FROM public.vocabulary_values v
  WHERE v.user_id = p_workspace AND v.vocabulary = 'industry'
    AND (v.key = public.vocabulary_key_from_label(v_text) OR lower(v.label) = lower(v_text))
  ORDER BY (v.key = public.vocabulary_key_from_label(v_text)) DESC
  LIMIT 1;
  IF v_key IS NOT NULL THEN
    RETURN v_key;
  END IF;

  v_key := rtrim(left(public.vocabulary_key_from_label(v_text), 64), '_');
  INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label, color)
  VALUES (p_workspace, 'industry', v_key, left(v_text, 80), 'slate')
  ON CONFLICT (user_id, vocabulary, key) DO NOTHING;
  RETURN v_key;
END;
$function$;

REVOKE ALL ON FUNCTION public.industry_key_from_legacy(uuid, text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.industry_key_from_legacy(uuid, text) IS
  'Maps a pre-#307 industry string to a workspace Key, adding a value for unknown text. Migrations only.';

-- Workspaces without their Vocabularies yet (none expected) get them first.
SELECT public.seed_default_vocabularies(w.user_id)
FROM (SELECT DISTINCT user_id FROM public.clients
      UNION SELECT DISTINCT user_id FROM public.prospects) w
WHERE NOT EXISTS (SELECT 1 FROM public.vocabulary_values v WHERE v.user_id = w.user_id);

-- ── Rewrite the stored values ─────────────────────────────────────────────

ALTER TABLE public.clients ALTER COLUMN industry DROP DEFAULT;

UPDATE public.clients SET industry = public.industry_key_from_legacy(user_id, industry)
WHERE industry IS NOT NULL;
UPDATE public.prospects SET industry = public.industry_key_from_legacy(user_id, industry)
WHERE industry IS NOT NULL;

ALTER TABLE public.clients ALTER COLUMN tier DROP DEFAULT;
ALTER TABLE public.clients ALTER COLUMN tier TYPE text USING lower(tier::text);
ALTER TABLE public.clients ALTER COLUMN tier SET DEFAULT 'basic';
DROP TYPE public.client_tier;

COMMENT ON COLUMN public.clients.tier IS
  'Key of the workspace''s client_tier Vocabulary (ADR 0014); internal only on the Internal client.';
COMMENT ON COLUMN public.clients.industry IS
  'Key of the workspace''s industry Vocabulary (ADR 0014); internal only on the Internal client.';
COMMENT ON COLUMN public.prospects.industry IS
  'Key of the workspace''s industry Vocabulary (ADR 0014); never internal.';

-- Internal belongs to the Internal client alone.
UPDATE public.clients SET industry = 'other'
WHERE industry = 'internal' AND NOT coalesce(is_internal, false);
UPDATE public.clients SET tier = 'basic'
WHERE tier = 'internal' AND NOT coalesce(is_internal, false);
UPDATE public.prospects SET industry = 'other' WHERE industry = 'internal';

-- ── Checks on write ───────────────────────────────────────────────────────

CREATE FUNCTION public.check_client_vocabulary_keys()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.industry IS DISTINCT FROM OLD.industry THEN
    PERFORM public.assert_vocabulary_key(NEW.user_id, 'industry', NEW.industry);
  END IF;
  IF TG_OP = 'INSERT' OR NEW.tier IS DISTINCT FROM OLD.tier THEN
    PERFORM public.assert_vocabulary_key(NEW.user_id, 'client_tier', NEW.tier);
  END IF;
  IF (NEW.industry = 'internal' OR NEW.tier = 'internal') AND NOT coalesce(NEW.is_internal, false) THEN
    PERFORM public.refuse('not_allowed', 'Only the Internal client is Internal.');
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER check_client_vocabulary_keys
  BEFORE INSERT OR UPDATE OF industry, tier, is_internal ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.check_client_vocabulary_keys();

CREATE FUNCTION public.check_prospect_industry_key()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.industry IS DISTINCT FROM OLD.industry THEN
    IF NEW.industry = 'internal' THEN
      PERFORM public.refuse('not_allowed', 'Only the Internal client is Internal.');
    END IF;
    PERFORM public.assert_vocabulary_key(NEW.user_id, 'industry', NEW.industry);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER check_prospect_industry_key
  BEFORE INSERT OR UPDATE OF industry ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.check_prospect_industry_key();

-- ── A used value can't be deleted ─────────────────────────────────────────

INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column) VALUES
  ('industry', 'public.clients', 'industry'),
  ('client_tier', 'public.clients', 'tier'),
  ('industry', 'public.prospects', 'industry');

-- ── The public review link shows the industry's Label ─────────────────────
-- The Client reviewing a Deliverable has no session to read Vocabularies, so
-- the link's own read resolves the Key (archived values included).
CREATE OR REPLACE FUNCTION public.get_post_by_token(p_token text)
 RETURNS TABLE(id uuid, title text, content text, media_urls text[], platform text[], version_number integer, created_at timestamp with time zone, client_name text, client_id uuid, user_id uuid, target_date timestamp with time zone, platform_schedules jsonb, client_logo_url text, client_industry text, client_social_links jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    pv.id,
    pv.title,
    pv.content,
    pv.media_urls,
    pv.platform,
    pv.version_number,
    pv.created_at,
    c.name          AS client_name,
    c.id            AS client_id,
    c.user_id       AS user_id,
    pv.target_date,
    pv.platform_schedules,
    c.logo_url      AS client_logo_url,
    coalesce(vv.label, c.industry) AS client_industry,
    c.social_links  AS client_social_links
  FROM public.share_tokens st
  JOIN public.post_versions pv ON st.post_version_id = pv.id
  JOIN public.clients c ON pv.client_id = c.id
  LEFT JOIN public.vocabulary_values vv
    ON vv.user_id = c.user_id AND vv.vocabulary = 'industry' AND vv.key = c.industry
  WHERE st.token = p_token
    AND st.expires_at > now()
    AND st.is_active = true;
END;
$function$;
