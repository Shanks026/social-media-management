-- #306 (spec #301, ADR 0014): a Deliverable's type is a Key of its
-- workspace's deliverable_type Vocabulary. post_versions.deliverable_type
-- (nullable) is checked by a trigger: an unknown Key, another workspace's Key
-- or an archived Key on a new Version or a changed type is refused
-- (vocabulary_value_invalid); a Version that already holds an archived type
-- keeps it through other edits and into its revision. Free text stored before
-- Vocabularies becomes a value of that workspace's Vocabulary. A type in use
-- can't be deleted. The approval path is still decided by platforms.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/deliverable_types.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…;
-- an outsider (9999…) owns a workspace of their own.
--   e1…0001  Acme Coffee, Instagram, DRAFT, created by the Member
--   e1…0004  Brightline, NEEDS_REVISION
--   e1…0007  Internal account, DRAFT, created by the Member (made non-social)

\set ON_ERROR_STOP 1
BEGIN;

INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('99999999-9999-4999-8999-999999999999', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+outsider@resend.dev');
INSERT INTO public.vocabulary_values (user_id, vocabulary, key, label, position)
VALUES ('99999999-9999-4999-8999-999999999999', 'deliverable_type', 'outsider_only', 'Outsider only', 0);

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

CREATE FUNCTION pg_temp.type_of(p_version uuid) RETURNS text LANGUAGE sql AS $$
  SELECT deliverable_type FROM public.post_versions WHERE id = p_version;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.type_of(uuid) TO authenticated;

-- ── The column is registered as a Vocabulary reference ───────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.vocabulary_references
                 WHERE vocabulary = 'deliverable_type' AND table_name = 'public.post_versions'::regclass
                   AND key_column = 'deliverable_type') THEN
    RAISE EXCEPTION 'FAIL: post_versions.deliverable_type is not registered in vocabulary_references';
  END IF;
END $$;

-- ── Legacy free text becomes Vocabulary values ────────────────────────────
-- Before Vocabularies the column took any text. Stand in for that history by
-- writing past the check, then run the adoption the migration ran.
ALTER TABLE public.post_versions DISABLE TRIGGER check_deliverable_type;
UPDATE public.post_versions SET deliverable_type = 'Behind the Scenes Vlog' WHERE id = 'e1000000-0000-4000-8000-000000000005';
UPDATE public.post_versions SET deliverable_type = 'carousel' WHERE id = 'e1000000-0000-4000-8000-000000000006';
UPDATE public.post_versions SET deliverable_type = '   ' WHERE id = 'e1000000-0000-4000-8000-000000000003';
ALTER TABLE public.post_versions ENABLE TRIGGER check_deliverable_type;

SELECT public.adopt_unknown_vocabulary_values('deliverable_type');

DO $$ BEGIN
  IF pg_temp.type_of('e1000000-0000-4000-8000-000000000005') IS DISTINCT FROM 'behind_the_scenes_vlog' THEN
    RAISE EXCEPTION 'FAIL: legacy free text was not rewritten to its Key (got %)',
      pg_temp.type_of('e1000000-0000-4000-8000-000000000005');
  END IF;
  IF (SELECT label FROM public.vocabulary_values
      WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'deliverable_type'
        AND key = 'behind_the_scenes_vlog' AND NOT is_archived) IS DISTINCT FROM 'Behind the Scenes Vlog' THEN
    RAISE EXCEPTION 'FAIL: legacy free text did not become a value of the workspace''s Vocabulary';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vocabulary_values
             WHERE user_id <> '11111111-1111-4111-8111-111111111111' AND key = 'behind_the_scenes_vlog') THEN
    RAISE EXCEPTION 'FAIL: legacy free text leaked into another workspace''s Vocabulary';
  END IF;
  IF pg_temp.type_of('e1000000-0000-4000-8000-000000000006') IS DISTINCT FROM 'carousel'
     OR (SELECT count(*) FROM public.vocabulary_values
         WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'deliverable_type'
           AND key LIKE 'carousel%') <> 1 THEN
    RAISE EXCEPTION 'FAIL: a known Key was touched or duplicated by the adoption';
  END IF;
  IF pg_temp.type_of('e1000000-0000-4000-8000-000000000003') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: blank legacy text was not cleared';
  END IF;
END $$;

-- ── Picking a type ────────────────────────────────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;

-- A Member sets an active type of the workspace, and clears it.
UPDATE post_versions SET deliverable_type = 'reel_short_video' WHERE id = 'e1000000-0000-4000-8000-000000000001';
UPDATE post_versions SET deliverable_type = NULL WHERE id = 'e1000000-0000-4000-8000-000000000001';
UPDATE post_versions SET deliverable_type = 'behind_the_scenes_vlog' WHERE id = 'e1000000-0000-4000-8000-000000000001';

SELECT pg_temp.expect_key(
  $q$UPDATE post_versions SET deliverable_type = 'not_a_type' WHERE id = 'e1000000-0000-4000-8000-000000000001'$q$,
  'vocabulary_value_invalid', 'an unknown type was saved');
SELECT pg_temp.expect_key(
  $q$UPDATE post_versions SET deliverable_type = 'Reel / Short-form Video' WHERE id = 'e1000000-0000-4000-8000-000000000001'$q$,
  'vocabulary_value_invalid', 'a Label was saved as a type');
SELECT pg_temp.expect_key(
  $q$UPDATE post_versions SET deliverable_type = 'outsider_only' WHERE id = 'e1000000-0000-4000-8000-000000000001'$q$,
  'vocabulary_value_invalid', 'another workspace''s type was saved');

-- A new Deliverable through the creation RPC is checked too.
SELECT pg_temp.expect_key(
  $q$SELECT public.create_post_draft_v3(
       p_client_id => 'c1111111-1111-4111-8111-111111111111', p_title => 'T', p_content => 'C',
       p_media_urls => '{}', p_platform => '{instagram}', p_deliverable_type => 'not_a_type')$q$,
  'vocabulary_value_invalid', 'a new Deliverable took an unknown type');
DO $$
DECLARE v_post uuid;
BEGIN
  v_post := public.create_post_draft_v3(
    p_client_id => 'c1111111-1111-4111-8111-111111111111', p_title => 'T', p_content => 'C',
    p_media_urls => '{}', p_platform => '{instagram}', p_deliverable_type => 'carousel');
  IF (SELECT pv.deliverable_type FROM posts p JOIN post_versions pv ON pv.id = p.current_version_id
      WHERE p.id = v_post) IS DISTINCT FROM 'carousel' THEN
    RAISE EXCEPTION 'FAIL: a new Deliverable did not keep its type';
  END IF;
END $$;

-- ── Archived types ────────────────────────────────────────────────────────
RESET ROLE;
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
UPDATE post_versions SET deliverable_type = 'podcast' WHERE id = 'e1000000-0000-4000-8000-000000000004';
UPDATE vocabulary_values SET is_archived = true
WHERE user_id = '11111111-1111-4111-8111-111111111111' AND vocabulary = 'deliverable_type' AND key IN ('podcast', 'ugc');

-- A type in use can't be deleted, only archived.
SELECT pg_temp.expect_key(
  $q$DELETE FROM vocabulary_values WHERE user_id = '11111111-1111-4111-8111-111111111111'
       AND vocabulary = 'deliverable_type' AND key = 'podcast'$q$,
  'vocabulary_value_in_use', 'a type in use was deleted');

-- A newly archived type is refused on a change and on a new Deliverable.
SELECT pg_temp.expect_key(
  $q$UPDATE post_versions SET deliverable_type = 'ugc' WHERE id = 'e1000000-0000-4000-8000-000000000001'$q$,
  'vocabulary_value_invalid', 'a Deliverable changed to an archived type');
SELECT pg_temp.expect_key(
  $q$SELECT public.create_post_draft_v3(
       p_client_id => 'c1111111-1111-4111-8111-111111111111', p_title => 'T', p_content => 'C',
       p_media_urls => '{}', p_platform => '{instagram}', p_deliverable_type => 'ugc')$q$,
  'vocabulary_value_invalid', 'a new Deliverable took an archived type');

-- A Version already holding it keeps it through other edits and into its revision.
UPDATE post_versions SET title = 'January challenge kickoff (v1)' WHERE id = 'e1000000-0000-4000-8000-000000000004';
DO $$
DECLARE v_new uuid;
BEGIN
  v_new := public.create_revision_version('e1000000-0000-4000-8000-000000000004', NULL::text);
  IF pg_temp.type_of(v_new) IS DISTINCT FROM 'podcast' THEN
    RAISE EXCEPTION 'FAIL: the revision lost its archived type (got %)', pg_temp.type_of(v_new);
  END IF;
END $$;

-- ── The approval path is still decided by platforms ───────────────────────
-- A Social deliverable with a "non-social" type is scheduled; a non-social
-- one with a video type is approved.
UPDATE post_versions SET deliverable_type = 'blog_copy' WHERE id = 'e1000000-0000-4000-8000-000000000001';
UPDATE post_versions SET deliverable_type = 'reel_short_video', platform = '{}' WHERE id = 'e1000000-0000-4000-8000-000000000007';
SELECT public.schedule_deliverable('e1000000-0000-4000-8000-000000000001', now());
SELECT public.approve_deliverable('e1000000-0000-4000-8000-000000000007');
DO $$ BEGIN
  IF (SELECT status FROM post_versions WHERE id = 'e1000000-0000-4000-8000-000000000001') <> 'SCHEDULED'
     OR (SELECT status FROM post_versions WHERE id = 'e1000000-0000-4000-8000-000000000007') <> 'APPROVED' THEN
    RAISE EXCEPTION 'FAIL: a Deliverable type changed the approval path';
  END IF;
END $$;

ROLLBACK;
\echo 'deliverable_types: all checks passed'
