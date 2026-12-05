-- #280 (ADR 0009): Campaign review links belong to Owners and Admins, like
-- single Deliverable links (#196). No signed-in caller can SELECT
-- campaigns.review_token (column privilege); Owners and Admins read and
-- replace the link through get_campaign_review_link and
-- create_campaign_review_link, which refuse a Member with not_allowed. The
-- public review function is unchanged.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/campaign_review_links.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333…,
-- client c1111111… (Acme Coffee).

\set ON_ERROR_STOP 1
BEGIN;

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
  IF v_state <> p_key AND (v_state <> 'P0001' OR v_message <> p_key) THEN
    RAISE EXCEPTION 'FAIL: % (refused with % "%" instead of %)', p_fail, v_state, v_message, p_key;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.expect_key(text, text, text) TO authenticated;

CREATE TEMP TABLE t (k text PRIMARY KEY, v uuid);
GRANT ALL ON t TO authenticated, anon;

UPDATE agency_plan SET campaigns_limit = NULL WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO campaigns (id, user_id, client_id, name)
VALUES ('ca280000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        'c1111111-1111-4111-8111-111111111111', 'Summer push');

-- ── Every column but the token is readable ────────────────────────────────
DO $$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(column_name, ', ') INTO v_missing
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'campaigns' AND column_name <> 'review_token'
    AND NOT has_column_privilege('authenticated', 'public.campaigns', column_name, 'SELECT');
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: campaigns columns without GRANT SELECT to authenticated: %', v_missing;
  END IF;
  IF has_column_privilege('authenticated', 'public.campaigns', 'review_token', 'SELECT')
     OR has_column_privilege('anon', 'public.campaigns', 'review_token', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: review_token is selectable';
  END IF;
END $$;

-- ── A Member: reads Campaigns, never the token ────────────────────────────
SELECT pg_temp.act_as('33333333-3333-4333-8333-333333333333');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM campaigns WHERE id = 'ca280000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL: a Member can''t read Campaigns';
  END IF;
END $$;
-- 42501 = insufficient_privilege
SELECT pg_temp.expect_key(
  $q$SELECT review_token FROM campaigns WHERE id = 'ca280000-0000-4000-8000-000000000001'$q$,
  '42501', 'a Member read a Campaign review token');
SELECT pg_temp.expect_key(
  $q$SELECT * FROM campaigns$q$, '42501', 'a Member selected every Campaign column');
SELECT pg_temp.expect_key(
  $q$SELECT public.get_campaign_review_link('ca280000-0000-4000-8000-000000000001')$q$,
  'not_allowed', 'a Member read a Campaign review link');
SELECT pg_temp.expect_key(
  $q$SELECT public.create_campaign_review_link('ca280000-0000-4000-8000-000000000001')$q$,
  'not_allowed', 'a Member created a Campaign review link');
-- The Campaign list still loads.
DO $$ BEGIN PERFORM public.get_campaigns_with_post_summary(NULL); END $$;
RESET ROLE;

-- ── An Admin creates a link the public page accepts, then replaces it ─────
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
INSERT INTO t VALUES ('first', public.create_campaign_review_link('ca280000-0000-4000-8000-000000000001'));
DO $$ BEGIN
  IF (SELECT v FROM t WHERE k = 'first') IS NULL
     OR public.get_campaign_review_link('ca280000-0000-4000-8000-000000000001') IS DISTINCT FROM (SELECT v FROM t WHERE k = 'first') THEN
    RAISE EXCEPTION 'FAIL: the Admin''s new link isn''t the Campaign''s current link';
  END IF;
END $$;
INSERT INTO t VALUES ('second', public.create_campaign_review_link('ca280000-0000-4000-8000-000000000001'));
RESET ROLE;

SET LOCAL ROLE anon;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_campaign_by_review_token((SELECT v FROM t WHERE k = 'second'))) THEN
    RAISE EXCEPTION 'FAIL: the public review page refused the current link';
  END IF;
  IF EXISTS (SELECT 1 FROM public.get_campaign_by_review_token((SELECT v FROM t WHERE k = 'first'))) THEN
    RAISE EXCEPTION 'FAIL: a replaced link still works';
  END IF;
END $$;
RESET ROLE;

-- ── An inactive link reads as none ────────────────────────────────────────
UPDATE campaigns SET review_token_active = false WHERE id = 'ca280000-0000-4000-8000-000000000001';
SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  IF public.get_campaign_review_link('ca280000-0000-4000-8000-000000000001') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: an inactive link was returned';
  END IF;
END $$;
SELECT public.create_campaign_review_link('ca280000-0000-4000-8000-000000000001');
DO $$ BEGIN
  IF public.get_campaign_review_link('ca280000-0000-4000-8000-000000000001') IS NULL THEN
    RAISE EXCEPTION 'FAIL: creating a link didn''t make it active';
  END IF;
END $$;
-- Another workspace's Campaign is not the caller's to share.
RESET ROLE;
INSERT INTO auth.users (id, instance_id, aud, role, email)
VALUES ('99999999-9999-4999-8999-999999999280', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'delivered+other280@resend.dev');
SELECT pg_temp.act_as('99999999-9999-4999-8999-999999999280');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.create_campaign_review_link('ca280000-0000-4000-8000-000000000001')$q$,
  'not_allowed', 'another workspace''s Owner created a link on this Campaign');
RESET ROLE;

-- ── Locked: the lock wins ─────────────────────────────────────────────────
UPDATE agency_plan SET plan_name = 'trial', trial_ends_at = now() - interval '5 days'
WHERE user_id = '11111111-1111-4111-8111-111111111111';
SELECT pg_temp.act_as('22222222-2222-4222-8222-222222222222');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_key(
  $q$SELECT public.create_campaign_review_link('ca280000-0000-4000-8000-000000000001')$q$,
  'plan_locked', 'a Locked workspace replaced a Campaign link');
RESET ROLE;

ROLLBACK;
\echo 'campaign_review_links: all assertions passed'
