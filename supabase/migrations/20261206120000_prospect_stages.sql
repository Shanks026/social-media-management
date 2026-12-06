-- #312 (spec #311, ADR 0014 "Prospect Stages"): a Prospect's Stage is a Key
-- of its workspace's prospect_stage Vocabulary.
--
--   * prospect_stage joins the Vocabularies, with Anchors open, proposal, won
--     and lost; every workspace gets today's ten Stages (five System: the ones
--     Proposals move a Prospect to), coloured with today's tones.
--   * prospects.status is renamed stage: the UPPER_SNAKE CHECK goes, stored
--     values and past status_change history (from_status / to_status) become
--     the lowercase Keys; the history text stays as written.
--   * a trigger refuses a Stage that isn't an active value of the Prospect's
--     workspace (invalid_vocabulary_value); a Prospect already in an archived
--     Stage still saves other changes. prospects.stage is registered in
--     vocabulary_references, so a used Stage is archived, not deleted.
--   * the hardcoded prospect_status_label() gives way to
--     prospect_stage_label(workspace, key), the workspace's own Label.
--   * the four Proposal functions read stage and the Keys, with today's
--     fixed move rules (#314 makes them follow the workspace's order).
--
-- Ships with the frontend that reads stage (see the spec's Rollout).

-- ── The Vocabulary ────────────────────────────────────────────────────────

ALTER TABLE public.vocabulary_values
  DROP CONSTRAINT vocabulary_values_vocabulary_check,
  ADD CONSTRAINT vocabulary_values_vocabulary_check CHECK (vocabulary = ANY (ARRAY[
    'finance_category', 'document_category', 'deliverable_type',
    'industry', 'client_tier', 'prospect_source', 'prospect_stage'])),
  DROP CONSTRAINT vocabulary_values_anchor_check,
  ADD CONSTRAINT vocabulary_values_anchor_check CHECK (
    CASE vocabulary
      WHEN 'finance_category' THEN anchor IS NOT NULL AND anchor = ANY (ARRAY['income', 'expense'])
      WHEN 'prospect_stage' THEN anchor IS NOT NULL AND anchor = ANY (ARRAY['open', 'proposal', 'won', 'lost'])
      ELSE anchor IS NULL
    END);

CREATE OR REPLACE FUNCTION public.default_vocabulary_values()
 RETURNS TABLE(vocabulary text, key text, label text, color text, anchor text, "position" integer, is_system boolean, confidential_by_default boolean)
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
    (108, 'prospect_source', 'other',         'Other',         NULL, NULL, false, false),

    -- Prospect stages (#312), in pipeline order: Open, In proposal, Won, Lost.
    -- System: the Stages Proposals move a Prospect to.
    (120, 'prospect_stage', 'new',               'New',               'slate',  'open',     false, false),
    (121, 'prospect_stage', 'contacted',         'Contacted',         'blue',   'open',     false, false),
    (122, 'prospect_stage', 'follow_up',         'Follow-up',         'amber',  'open',     false, false),
    (123, 'prospect_stage', 'discovery_call',    'Discovery call',    'violet', 'open',     false, false),
    (124, 'prospect_stage', 'proposal_sent',     'Proposal sent',     'indigo', 'proposal', true,  false),
    (125, 'prospect_stage', 'changes_requested', 'Changes requested', 'orange', 'proposal', true,  false),
    (126, 'prospect_stage', 'proposal_accepted', 'Proposal accepted', 'teal',   'proposal', true,  false),
    (127, 'prospect_stage', 'contract_sent',     'Contract sent',     'pink',   'proposal', false, false),
    (128, 'prospect_stage', 'won',               'Won',               'green',  'won',      true,  false),
    (129, 'prospect_stage', 'lost',              'Lost',              'red',    'lost',     true,  false)
  ) AS d(ord, vocabulary, key, label, color, anchor, is_system, confidential_by_default);
$function$;

COMMENT ON FUNCTION public.default_vocabulary_values() IS
  'The default Vocabularies every workspace starts with (signup and the #303 and #312 backfills). ADR 0014.';

-- Existing workspaces get the Stages (runs with no signed-in caller).
SELECT public.seed_default_vocabularies(p.user_id) FROM public.agency_plan p;

-- ── prospects.status becomes prospects.stage ──────────────────────────────

ALTER TABLE public.prospects DROP CONSTRAINT prospects_status_check;
DROP INDEX public.prospects_status_idx;
ALTER TABLE public.prospects RENAME COLUMN status TO stage;
ALTER TABLE public.prospects ALTER COLUMN stage SET DEFAULT 'new';

-- Today's ten values map one to one onto the default Keys.
UPDATE public.prospects SET stage = lower(stage) WHERE stage <> lower(stage);

CREATE INDEX prospects_stage_idx ON public.prospects USING btree (user_id, stage);

COMMENT ON COLUMN public.prospects.stage IS
  'A Key of the workspace''s prospect_stage Vocabulary (ADR 0014, #312).';

-- Past history keeps its text; its metadata holds the Keys.
UPDATE public.prospect_activities a
SET metadata = a.metadata
  || CASE WHEN a.metadata ? 'from_status' AND jsonb_typeof(a.metadata->'from_status') = 'string'
          THEN jsonb_build_object('from_status', lower(a.metadata->>'from_status')) ELSE '{}'::jsonb END
  || CASE WHEN a.metadata ? 'to_status' AND jsonb_typeof(a.metadata->'to_status') = 'string'
          THEN jsonb_build_object('to_status', lower(a.metadata->>'to_status')) ELSE '{}'::jsonb END
WHERE a.type = 'status_change'
  AND (a.metadata->>'from_status' <> lower(a.metadata->>'from_status')
       OR a.metadata->>'to_status' <> lower(a.metadata->>'to_status'));

-- ── The Key check ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.assert_vocabulary_key(p_workspace uuid, p_vocabulary text, p_key text)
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
        WHEN 'prospect_stage' THEN 'Prospect stages'
        ELSE 'values' END));
  END IF;
END;
$function$;

-- INVOKER: a caller writes Prospects only in its own workspace, whose
-- Vocabulary it reads; the Proposal functions are DEFINER.
CREATE FUNCTION public.check_prospect_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.stage IS NOT DISTINCT FROM OLD.stage
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
    RETURN NEW;
  END IF;
  IF NEW.stage IS NULL THEN
    PERFORM public.refuse('invalid_vocabulary_value', 'A Prospect needs a Stage.');
  END IF;
  PERFORM public.assert_vocabulary_key(NEW.user_id, 'prospect_stage', NEW.stage);
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.check_prospect_stage() IS
  'prospects.stage must be an active Key of the workspace''s prospect_stage Vocabulary (archived kept on unchanged rows). #312.';

CREATE TRIGGER check_prospect_stage
  BEFORE INSERT OR UPDATE OF stage, user_id ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.check_prospect_stage();

-- A used Stage is archived, not deleted.
INSERT INTO public.vocabulary_references (vocabulary, table_name, key_column)
VALUES ('prospect_stage', 'public.prospects', 'stage');

-- ── Labels come from the workspace ────────────────────────────────────────

DROP FUNCTION public.prospect_status_label(text);

CREATE FUNCTION public.prospect_stage_label(p_workspace uuid, p_key text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT coalesce(
    (SELECT v.label FROM public.vocabulary_values v
     WHERE v.user_id = p_workspace AND v.vocabulary = 'prospect_stage' AND v.key = p_key),
    p_key);
$function$;

REVOKE ALL ON FUNCTION public.prospect_stage_label(uuid, text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.prospect_stage_label(uuid, text) IS
  'The workspace''s Label for a Prospect stage Key (the Key itself when unknown). Internal. #312.';

-- ── The Proposal functions read stage ─────────────────────────────────────
-- Same moves as before, on the Keys; #314 makes them follow the workspace's
-- own order.

CREATE OR REPLACE FUNCTION public.mark_proposal_sent(p_proposal_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_status text;
  v_prospect_id uuid;
  v_stage text;
  v_workspace uuid;
BEGIN
  PERFORM public.assert_proposal_admin(p_proposal_id);

  SELECT status, prospect_id, agency_user_id INTO v_status, v_prospect_id, v_workspace
  FROM proposals WHERE id = p_proposal_id FOR UPDATE;
  IF v_status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN
    PERFORM public.refuse('invalid_transition', format('A Proposal can''t move from %s to SENT.', v_status));
  END IF;

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals SET status = 'SENT', sent_at = now(), updated_at = now()
  WHERE id = p_proposal_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

  IF v_prospect_id IS NULL THEN
    RETURN jsonb_build_object('prospect_id', NULL, 'advanced', false);
  END IF;

  -- The Stages before proposal_sent. A Prospect further along stays put.
  SELECT stage INTO v_stage FROM prospects WHERE id = v_prospect_id FOR UPDATE;
  IF v_stage IS NULL
     OR v_stage NOT IN ('new', 'contacted', 'follow_up', 'discovery_call', 'changes_requested') THEN
    RETURN jsonb_build_object('prospect_id', v_prospect_id, 'advanced', false);
  END IF;

  UPDATE prospects SET stage = 'proposal_sent', updated_at = now() WHERE id = v_prospect_id;
  INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
  VALUES (
    v_prospect_id, v_workspace, 'status_change',
    'Stage changed from ' || public.prospect_stage_label(v_workspace, v_stage) ||
      ' to ' || public.prospect_stage_label(v_workspace, 'proposal_sent'),
    now(),
    jsonb_build_object('from_status', v_stage, 'to_status', 'proposal_sent',
                       'trigger', 'mark_proposal_sent')
  );
  RETURN jsonb_build_object('prospect_id', v_prospect_id, 'advanced', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.request_proposal_changes(p_token text, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_prospect_id uuid;
  v_stage text;
  v_workspace uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    status                  = 'CHANGES_REQUESTED',
    changes_requested_at    = now(),
    changes_requested_notes = p_notes,
    updated_at               = now()
  WHERE share_token = p_token
    AND status IN ('SENT', 'VIEWED')
  RETURNING prospect_id INTO v_prospect_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

  IF v_prospect_id IS NOT NULL THEN
    SELECT stage, user_id INTO v_stage, v_workspace
    FROM prospects WHERE id = v_prospect_id;

    IF v_stage IS NOT NULL
       AND v_stage NOT IN ('changes_requested', 'proposal_accepted', 'contract_sent', 'won', 'lost') THEN
      UPDATE prospects
      SET stage = 'changes_requested', updated_at = now()
      WHERE id = v_prospect_id;

      INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
      VALUES (
        v_prospect_id,
        v_workspace,
        'status_change',
        'Stage changed from ' || public.prospect_stage_label(v_workspace, v_stage) ||
          ' to ' || public.prospect_stage_label(v_workspace, 'changes_requested') ||
          ' (client requested changes to the proposal)',
        now(),
        jsonb_build_object(
          'from_status', v_stage,
          'to_status', 'changes_requested',
          'trigger', 'request_proposal_changes'
        )
      );
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_proposal(p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_prospect_id uuid;
  v_stage text;
  v_workspace uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    status      = 'ACCEPTED',
    accepted_at = now(),
    updated_at  = now()
  WHERE share_token = p_token
    AND status IN ('SENT', 'VIEWED')
  RETURNING prospect_id INTO v_prospect_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

  IF v_prospect_id IS NOT NULL THEN
    SELECT stage, user_id INTO v_stage, v_workspace
    FROM prospects WHERE id = v_prospect_id;

    IF v_stage IS NOT NULL
       AND v_stage NOT IN ('proposal_accepted', 'contract_sent', 'won', 'lost') THEN
      UPDATE prospects
      SET stage = 'proposal_accepted', updated_at = now()
      WHERE id = v_prospect_id;

      INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
      VALUES (
        v_prospect_id,
        v_workspace,
        'status_change',
        'Stage changed from ' || public.prospect_stage_label(v_workspace, v_stage) ||
          ' to ' || public.prospect_stage_label(v_workspace, 'proposal_accepted') ||
          ' (client accepted the proposal)',
        now(),
        jsonb_build_object(
          'from_status', v_stage,
          'to_status', 'proposal_accepted',
          'trigger', 'accept_proposal'
        )
      );
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.decline_proposal(p_token text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prev_flag text := current_setting('tercero.proposal_transition', true);
  v_prospect_id uuid;
  v_stage text;
  v_workspace uuid;
BEGIN
  -- #262: a Locked workspace's link takes no decisions.
  PERFORM public.refuse_link_when_locked((SELECT agency_user_id FROM proposals WHERE share_token = p_token));

  PERFORM set_config('tercero.proposal_transition', 'on', true);
  UPDATE proposals
  SET
    status         = 'DECLINED',
    declined_at    = now(),
    decline_reason = p_reason,
    updated_at     = now()
  WHERE share_token = p_token
    AND status IN ('SENT', 'VIEWED')
  RETURNING prospect_id INTO v_prospect_id;
  PERFORM set_config('tercero.proposal_transition', coalesce(v_prev_flag, ''), true);

  IF v_prospect_id IS NOT NULL THEN
    SELECT stage, user_id INTO v_stage, v_workspace
    FROM prospects WHERE id = v_prospect_id;

    IF v_stage IS NOT NULL AND v_stage NOT IN ('won', 'lost') THEN
      UPDATE prospects
      SET stage = 'lost', updated_at = now()
      WHERE id = v_prospect_id;

      INSERT INTO prospect_activities (prospect_id, user_id, type, body, occurred_at, metadata)
      VALUES (
        v_prospect_id,
        v_workspace,
        'status_change',
        'Stage changed from ' || public.prospect_stage_label(v_workspace, v_stage) ||
          ' to ' || public.prospect_stage_label(v_workspace, 'lost') ||
          ' (client declined the proposal' ||
          CASE WHEN p_reason IS NOT NULL AND p_reason <> '' THEN ': ' || p_reason ELSE '' END ||
          ')',
        now(),
        jsonb_build_object(
          'from_status', v_stage,
          'to_status', 'lost',
          'trigger', 'decline_proposal',
          'reason', p_reason
        )
      );
    END IF;
  END IF;
END;
$function$;
