-- #303 (spec #301, ADR 0014): workspace Vocabularies.
--
-- One shared table holds every Vocabulary value of every workspace: the
-- workspace (the Owner's user id, ADR 0001), the Vocabulary name, a Key that
-- never changes, a Label the workspace renames, an optional badge colour, an
-- Anchor (income / expense for finance categories, nothing for the others),
-- position, archived, System, and the one per-Vocabulary setting so far
-- (document categories: confidential by default).
--
-- Rules, all in the database (ADR 0009):
--   * every workspace user reads its workspace's values; only an Owner or
--     Admin writes them (refuse_writes_unless_admin: not_allowed), and a
--     Locked workspace can't write (refuse_when_locked: plan_locked);
--   * Key, Anchor, Vocabulary, workspace and the System flag never change;
--   * a System value can't be archived or deleted, and the Internal industry
--     and tier can't be renamed;
--   * a value a record still uses can't be deleted (vocabulary_value_in_use),
--     only archived.
--
-- "Uses" is answered by vocabulary_usage(), which reads the registry
-- vocabulary_references: one row per record column that stores a Key. This
-- migration registers none, because records still hold today's display text.
-- Each ticket that rewrites a column to Keys (#304-#308) registers it there
-- with one INSERT.
--
-- default_vocabulary_values() is the one list of defaults: signup seeds a new
-- workspace from it and this migration backfills every existing one. Records
-- are not touched here; their Keys are rewritten by the later tickets.

-- ── Keys from Labels ──────────────────────────────────────────────────────

CREATE FUNCTION public.vocabulary_key_from_label(p_label text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(
    nullif(btrim(regexp_replace(lower(coalesce(p_label, '')), '[^a-z0-9]+', '_', 'g'), '_'), ''),
    'value');
$function$;

COMMENT ON FUNCTION public.vocabulary_key_from_label(text) IS
  'Lowercase snake_case Key from a Label ("Ad Spend / Media Buying" -> ad_spend_media_buying). ADR 0014.';

-- ── The table ─────────────────────────────────────────────────────────────

CREATE TABLE public.vocabulary_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  vocabulary text NOT NULL
    CONSTRAINT vocabulary_values_vocabulary_check CHECK (vocabulary = ANY (ARRAY[
      'finance_category', 'document_category', 'deliverable_type',
      'industry', 'client_tier', 'prospect_source'])),
  key text NOT NULL
    CONSTRAINT vocabulary_values_key_check CHECK (key ~ '^[a-z0-9]+(_[a-z0-9]+)*$' AND length(key) <= 64),
  label text NOT NULL
    CONSTRAINT vocabulary_values_label_check CHECK (btrim(label) <> '' AND length(label) <= 80),
  -- A badge tone family from src/lib/statusTone.js.
  color text
    CONSTRAINT vocabulary_values_color_check CHECK (color = ANY (ARRAY[
      'blue', 'amber', 'rose', 'violet', 'orange', 'green', 'pink', 'purple',
      'teal', 'lime', 'emerald', 'indigo', 'red', 'sky', 'cyan', 'slate'])),
  anchor text,
  position integer NOT NULL,
  is_archived boolean NOT NULL DEFAULT false,
  is_system boolean NOT NULL DEFAULT false,
  confidential_by_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vocabulary_values_anchor_check CHECK (
    CASE vocabulary
      WHEN 'finance_category' THEN anchor IS NOT NULL AND anchor = ANY (ARRAY['income', 'expense'])
      ELSE anchor IS NULL
    END),
  CONSTRAINT vocabulary_values_setting_check CHECK (
    NOT confidential_by_default OR vocabulary = 'document_category'),
  CONSTRAINT vocabulary_values_workspace_key UNIQUE (user_id, vocabulary, key)
);

COMMENT ON TABLE public.vocabulary_values IS
  'Each workspace''s Vocabulary values (ADR 0014). Records store the Key; Owner/Admin edit.';

ALTER TABLE public.vocabulary_values ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.vocabulary_values FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vocabulary_values TO authenticated;

CREATE POLICY "Workspace reads its vocabulary values" ON public.vocabulary_values
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.get_my_agency_user_id()));

CREATE POLICY "Owner and Admin add vocabulary values" ON public.vocabulary_values
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()));

CREATE POLICY "Owner and Admin edit vocabulary values" ON public.vocabulary_values
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()))
  WITH CHECK (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()));

CREATE POLICY "Owner and Admin delete vocabulary values" ON public.vocabulary_values
  FOR DELETE TO authenticated
  USING (user_id = (SELECT public.get_my_agency_user_id()) AND (SELECT public.is_workspace_admin()));

-- Same-timing triggers fire in name order: the lock wins over the Role check.
CREATE TRIGGER refuse_when_locked
  BEFORE INSERT OR UPDATE OR DELETE ON public.vocabulary_values
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_when_locked();

CREATE TRIGGER refuse_writes_unless_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.vocabulary_values
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_unless_role('admin');

-- ── Which record columns store Keys ───────────────────────────────────────
-- One row per record column holding a Vocabulary Key. workspace_expr is a SQL
-- expression over the record, aliased r, that gives its workspace; a table
-- without its own user_id reaches it through a join, e.g. for post_versions:
--   (SELECT c.user_id FROM public.clients c WHERE c.id = r.client_id)
-- Written by migrations only.

CREATE TABLE public.vocabulary_references (
  vocabulary text NOT NULL,
  table_name regclass NOT NULL,
  key_column name NOT NULL,
  workspace_expr text NOT NULL DEFAULT 'r.user_id',
  PRIMARY KEY (table_name, key_column)
);

COMMENT ON TABLE public.vocabulary_references IS
  'Record columns that store a Vocabulary Key; vocabulary_usage() reads them. Migrations only (#303).';

ALTER TABLE public.vocabulary_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vocabulary_references FROM anon, authenticated;

-- The Keys a workspace's records use, optionally narrowed to one Vocabulary
-- and Key. DEFINER so a value used by a record the caller can't see (a
-- confidential document) still counts.
CREATE FUNCTION public.vocabulary_usage(p_workspace uuid, p_vocabulary text DEFAULT NULL, p_key text DEFAULT NULL)
 RETURNS TABLE (vocabulary text, key text)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  ref record;
BEGIN
  FOR ref IN
    SELECT vr.vocabulary AS voc, vr.table_name AS tbl, vr.key_column AS col, vr.workspace_expr AS ws
    FROM public.vocabulary_references vr
    WHERE p_vocabulary IS NULL OR vr.vocabulary = p_vocabulary
  LOOP
    RETURN QUERY EXECUTE format(
      'SELECT DISTINCT %L::text, r.%I::text FROM %s r
       WHERE r.%I IS NOT NULL AND (%s) = $1 AND ($2::text IS NULL OR r.%I::text = $2)',
      ref.voc, ref.col, ref.tbl, ref.col, ref.ws, ref.col)
    USING p_workspace, p_key;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.vocabulary_usage(uuid, text, text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.vocabulary_usage(uuid, text, text) IS
  'Keys a workspace''s records use, from vocabulary_references. Internal: triggers and get_vocabulary_usage(). #303.';

-- The Lists tab's question: which of my workspace's values are in use?
CREATE FUNCTION public.get_vocabulary_usage()
 RETURNS TABLE (vocabulary text, key text)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT u.vocabulary, u.key FROM public.vocabulary_usage(public.get_my_agency_user_id()) u;
$function$;

REVOKE ALL ON FUNCTION public.get_vocabulary_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vocabulary_usage() TO authenticated;

-- ── Row rules ─────────────────────────────────────────────────────────────

-- On insert: a workspace user can't add a System value; a missing Key comes
-- from the Label, de-duplicated within the Vocabulary; a missing position
-- puts the value last.
CREATE FUNCTION public.vocabulary_value_defaults()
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
    WHERE v.user_id = NEW.user_id AND v.vocabulary = NEW.vocabulary;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER vocabulary_value_defaults
  BEFORE INSERT ON public.vocabulary_values
  FOR EACH ROW EXECUTE FUNCTION public.vocabulary_value_defaults();

-- On update and delete: what never changes, what System values keep, and
-- that a value in use is archived, not deleted. Deletes without a signed-in
-- caller (purging a workspace) pass.
CREATE FUNCTION public.vocabulary_value_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.vocabulary IS DISTINCT FROM OLD.vocabulary
       OR NEW.key IS DISTINCT FROM OLD.key
       OR NEW.anchor IS DISTINCT FROM OLD.anchor
       OR NEW.is_system IS DISTINCT FROM OLD.is_system THEN
      PERFORM public.refuse('not_allowed', 'A value''s Key and Anchor never change. Add a new value instead.');
    END IF;
    IF OLD.is_system AND NEW.is_archived AND NOT OLD.is_archived THEN
      PERFORM public.refuse('not_allowed', 'This value comes with Tercero and can''t be archived.');
    END IF;
    IF OLD.key = 'internal' AND OLD.vocabulary IN ('industry', 'client_tier')
       AND NEW.label IS DISTINCT FROM OLD.label THEN
      PERFORM public.refuse('not_allowed', 'The Internal industry and tier can''t be renamed.');
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN OLD;
  END IF;
  IF OLD.is_system THEN
    PERFORM public.refuse('not_allowed', 'This value comes with Tercero and can''t be deleted.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.vocabulary_usage(OLD.user_id, OLD.vocabulary, OLD.key)) THEN
    PERFORM public.refuse('vocabulary_value_in_use',
      format('Records still use "%s". Archive it instead.', OLD.label));
  END IF;
  RETURN OLD;
END;
$function$;

CREATE TRIGGER vocabulary_value_rules
  BEFORE UPDATE OR DELETE ON public.vocabulary_values
  FOR EACH ROW EXECUTE FUNCTION public.vocabulary_value_rules();

-- ── Defaults: today's lists ───────────────────────────────────────────────
-- Labels are today's labels. Keys are vocabulary_key_from_label() of what
-- records store today (finance and document categories store the label;
-- industries a short value; tiers the enum; sources and Deliverable types
-- already store these Keys). Other exists for income and expense, so its
-- Keys say which. Industry colours are today's, with fuchsia -> purple and
-- gray -> slate (badge tone families).

CREATE FUNCTION public.default_vocabulary_values()
 RETURNS TABLE (vocabulary text, key text, label text, color text, anchor text,
                "position" integer, is_system boolean, confidential_by_default boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT d.vocabulary, d.key, d.label, d.color, d.anchor,
         (row_number() OVER (PARTITION BY d.vocabulary ORDER BY d.ord) - 1)::int,
         d.is_system, d.confidential_by_default
  FROM (VALUES
    -- Finance categories: income (client and agency income and invoices), then expense.
    ( 1, 'finance_category', 'monthly_retainer',         'Monthly Retainer',          NULL::text, 'income'::text,  false, false),
    ( 2, 'finance_category', 'setup_onboarding',         'Setup / Onboarding',        NULL, 'income',  false, false),
    ( 3, 'finance_category', 'performance_success_fee',  'Performance / Success Fee', NULL, 'income',  false, false),
    ( 4, 'finance_category', 'ad_budget_reimbursement',  'Ad Budget Reimbursement',   NULL, 'income',  false, false),
    ( 5, 'finance_category', 'creative_project',         'Creative Project',          NULL, 'income',  false, false),
    ( 6, 'finance_category', 'consulting_audit',         'Consulting / Audit',        NULL, 'income',  false, false),
    ( 7, 'finance_category', 'referral_commission',      'Referral / Commission',     NULL, 'income',  false, false),
    ( 8, 'finance_category', 'workshop_training_fee',    'Workshop / Training Fee',   NULL, 'income',  false, false),
    ( 9, 'finance_category', 'retainer',                 'Retainer',                  NULL, 'income',  false, false),
    (10, 'finance_category', 'project_fee',              'Project Fee',               NULL, 'income',  false, false),
    (11, 'finance_category', 'ad_management',            'Ad Management',             NULL, 'income',  false, false),
    (12, 'finance_category', 'other_income',             'Other',                     NULL, 'income',  true,  false),
    (13, 'finance_category', 'ad_spend_media_buying',    'Ad Spend / Media Buying',   NULL, 'expense', false, false),
    (14, 'finance_category', 'freelancer_contractor',    'Freelancer / Contractor',   NULL, 'expense', false, false),
    (15, 'finance_category', 'saas_marketing_tools',     'SaaS / Marketing Tools',    NULL, 'expense', false, false),
    (16, 'finance_category', 'content_production',       'Content Production',        NULL, 'expense', false, false),
    (17, 'finance_category', 'stock_assets',             'Stock / Assets',            NULL, 'expense', false, false),
    (18, 'finance_category', 'travel_meetings',          'Travel & Meetings',         NULL, 'expense', false, false),
    (19, 'finance_category', 'training_courses',         'Training / Courses',        NULL, 'expense', false, false),
    (20, 'finance_category', 'office_rent',              'Office / Rent',             NULL, 'expense', false, false),
    (21, 'finance_category', 'taxes_legal',              'Taxes / Legal',             NULL, 'expense', false, false),
    (22, 'finance_category', 'other_expense',            'Other',                     NULL, 'expense', true,  false),

    -- Document categories: the Client list, then the Prospect-only ones.
    (30, 'document_category', 'contract',         'Contract',          NULL, NULL, false, true),
    (31, 'document_category', 'nda',              'NDA',               NULL, NULL, false, true),
    (32, 'document_category', 'brand_guidelines', 'Brand Guidelines',  NULL, NULL, false, false),
    (33, 'document_category', 'creative_brief',   'Creative Brief',    NULL, NULL, false, false),
    (34, 'document_category', 'brand_assets',     'Brand Assets',      NULL, NULL, false, false),
    (35, 'document_category', 'meeting_notes',    'Meeting Notes',     NULL, NULL, false, false),
    (36, 'document_category', 'invoice_finance',  'Invoice / Finance', NULL, NULL, false, true),
    (37, 'document_category', 'sop',              'SOP',               NULL, NULL, false, false),
    (38, 'document_category', 'pitch_deck',       'Pitch Deck',        NULL, NULL, false, false),
    (39, 'document_category', 'case_study',       'Case Study',        NULL, NULL, false, false),
    (40, 'document_category', 'discovery_notes',  'Discovery Notes',   NULL, NULL, false, false),
    (41, 'document_category', 'other',            'Other',             NULL, NULL, true,  false),

    -- Deliverable types (no Anchor: platforms decide the approval path).
    (50, 'deliverable_type', 'reel_short_video', 'Reel / Short-form Video',      NULL, NULL, false, false),
    (51, 'deliverable_type', 'long_form_video',  'Long-form Video',              NULL, NULL, false, false),
    (52, 'deliverable_type', 'video_editing',    'Video Edit / Post-Production', NULL, NULL, false, false),
    (53, 'deliverable_type', 'ad_creative',      'Ad Creative',                  NULL, NULL, false, false),
    (54, 'deliverable_type', 'motion_graphic',   'Motion Graphic / Animation',   NULL, NULL, false, false),
    (55, 'deliverable_type', 'static_graphic',   'Static Graphic',               NULL, NULL, false, false),
    (56, 'deliverable_type', 'carousel',         'Carousel',                     NULL, NULL, false, false),
    (57, 'deliverable_type', 'story',            'Story / Ephemeral',            NULL, NULL, false, false),
    (58, 'deliverable_type', 'photography',      'Photography',                  NULL, NULL, false, false),
    (59, 'deliverable_type', 'brand_identity',   'Brand Identity',               NULL, NULL, false, false),
    (60, 'deliverable_type', 'infographic',      'Infographic',                  NULL, NULL, false, false),
    (61, 'deliverable_type', 'website_design',   'Website / UI Design',          NULL, NULL, false, false),
    (62, 'deliverable_type', 'blog_copy',        'Blog Post / Copy',             NULL, NULL, false, false),
    (63, 'deliverable_type', 'email_campaign',   'Email Campaign',               NULL, NULL, false, false),
    (64, 'deliverable_type', 'podcast',          'Podcast Production',           NULL, NULL, false, false),
    (65, 'deliverable_type', 'ugc',              'UGC Content',                  NULL, NULL, false, false),
    (66, 'deliverable_type', 'presentation',     'Presentation / Deck',          NULL, NULL, false, false),
    (67, 'deliverable_type', 'other',            'Other',                        NULL, NULL, false, false),

    -- Industries (Clients and Prospects).
    (70, 'industry', 'saas',        'SaaS & Tech',              'blue',    NULL, false, false),
    (71, 'industry', 'fintech',     'Fintech & Crypto',         'indigo',  NULL, false, false),
    (72, 'industry', 'agency',      'Agency & Services',        'slate',   NULL, false, false),
    (73, 'industry', 'e_commerce',  'E-Commerce',               'emerald', NULL, false, false),
    (74, 'industry', 'fashion',     'Fashion & Apparel',        'pink',    NULL, false, false),
    (75, 'industry', 'beauty',      'Beauty & Personal Care',   'rose',    NULL, false, false),
    (76, 'industry', 'real_estate', 'Real Estate',              'amber',   NULL, false, false),
    (77, 'industry', 'health',      'Health & Wellness',        'teal',    NULL, false, false),
    (78, 'industry', 'food',        'Food & Beverage',          'orange',  NULL, false, false),
    (79, 'industry', 'travel',      'Travel & Hospitality',     'cyan',    NULL, false, false),
    (80, 'industry', 'education',   'Education',                'violet',  NULL, false, false),
    (81, 'industry', 'creator',     'Creator / Personal Brand', 'purple',  NULL, false, false),
    (82, 'industry', 'other',       'Other',                    'slate',   NULL, true,  false),
    (83, 'industry', 'internal',    'Internal Workspace',       'slate',   NULL, true,  false),

    -- Client tiers.
    (90, 'client_tier', 'basic',    'Basic',    'slate',  NULL, true,  false),
    (91, 'client_tier', 'pro',      'Pro',      'amber',  NULL, false, false),
    (92, 'client_tier', 'vip',      'VIP',      'violet', NULL, false, false),
    (93, 'client_tier', 'internal', 'Internal', 'blue',   NULL, true,  false),

    -- Prospect sources.
    (100, 'prospect_source', 'manual',        'Manual Entry',  NULL, NULL, true,  false),
    (101, 'prospect_source', 'apollo',        'Apollo',        NULL, NULL, false, false),
    (102, 'prospect_source', 'apify',         'Apify',         NULL, NULL, false, false),
    (103, 'prospect_source', 'google_maps',   'Google Maps',   NULL, NULL, false, false),
    (104, 'prospect_source', 'referral',      'Referral',      NULL, NULL, false, false),
    (105, 'prospect_source', 'cold_outreach', 'Cold Outreach', NULL, NULL, false, false),
    (106, 'prospect_source', 'instagram',     'Instagram',     NULL, NULL, false, false),
    (107, 'prospect_source', 'linkedin',      'LinkedIn',      NULL, NULL, false, false),
    (108, 'prospect_source', 'other',         'Other',         NULL, NULL, false, false)
  ) AS d(ord, vocabulary, key, label, color, anchor, is_system, confidential_by_default);
$function$;

COMMENT ON FUNCTION public.default_vocabulary_values() IS
  'The default Vocabularies every workspace starts with (signup and the #303 backfill). ADR 0014.';

-- Seeding is Tercero's write, not the caller's: the Role and System-value
-- checks key on auth.uid(), so it runs with no signed-in caller for the
-- insert and puts the caller back after (a signup normally has none anyway).
CREATE FUNCTION public.seed_default_vocabularies(p_workspace uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  INSERT INTO public.vocabulary_values
    (user_id, vocabulary, key, label, color, anchor, position, is_system, confidential_by_default)
  SELECT p_workspace, d.vocabulary, d.key, d.label, d.color, d.anchor, d.position, d.is_system, d.confidential_by_default
  FROM public.default_vocabulary_values() d
  ON CONFLICT (user_id, vocabulary, key) DO NOTHING;

  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
END;
$function$;

REVOKE ALL ON FUNCTION public.seed_default_vocabularies(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.seed_default_vocabularies(uuid) IS
  'Adds any missing default Vocabulary values to a workspace; idempotent. Signup and the #303 backfill.';

-- ── Signup seeds; existing workspaces are backfilled ──────────────────────

CREATE OR REPLACE FUNCTION public.handle_new_user_subscription()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF (NEW.raw_user_meta_data->>'invite_token') IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- One row per table for the new Workspace (spec #232); the profile and
  -- usage start from their defaults.
  INSERT INTO public.agency_plan (
    user_id, plan_name, trial_ends_at, max_clients, max_storage_bytes,
    max_team_members, branding_agency_sidebar, branding_powered_by,
    finance_recurring_invoices, finance_subscriptions, finance_accrual,
    calendar_export, documents_collections, reports, chat,
    proposals_limit, extra_client_price_inr, extra_seat_price_inr, billing_cycle
  )
  VALUES (
    NEW.id, 'trial', NOW() + INTERVAL '14 days', NULL, 214748364800,
    NULL, TRUE, FALSE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE,
    NULL, NULL, NULL, 'monthly'
  );
  INSERT INTO public.agency_profile (user_id) VALUES (NEW.id);
  INSERT INTO public.agency_usage (user_id) VALUES (NEW.id);

  INSERT INTO public.agency_members (agency_user_id, member_user_id, system_role, permissions)
  VALUES (NEW.id, NEW.id, 'owner', '{"documents":"manage"}'::jsonb)
  ON CONFLICT (agency_user_id, member_user_id) DO NOTHING;

  -- The default Vocabularies (#303, ADR 0014).
  PERFORM public.seed_default_vocabularies(NEW.id);

  RETURN NEW;
END;
$function$;

SELECT public.seed_default_vocabularies(p.user_id) FROM public.agency_plan p;
