-- #260 (ADR 0009): the database decides when a Workspace is Locked, with the
-- timing the app used: a trial one grace day after trial_ends_at, a paid Plan
-- three grace days after subscription_ends_at, or is_active = false. The app
-- reads the answer; #261 and #262 enforce it.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/workspace_lock.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, admin 2222…, member 3333….

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.plan(p_name text, p_trial_end timestamptz, p_sub_end timestamptz, p_active boolean)
RETURNS void LANGUAGE sql AS $$
  UPDATE agency_plan SET plan_name = p_name, trial_ends_at = p_trial_end,
    subscription_ends_at = p_sub_end, is_active = p_active
  WHERE user_id = '11111111-1111-4111-8111-111111111111';
$$;

CREATE FUNCTION pg_temp.expect(p_reason text, p_step text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v text := public.workspace_lock_reason('11111111-1111-4111-8111-111111111111');
BEGIN
  IF v IS DISTINCT FROM p_reason THEN
    RAISE EXCEPTION 'FAIL: %: expected % but got %', p_step, coalesce(p_reason, 'not Locked'), coalesce(v, 'not Locked');
  END IF;
END $$;

-- ── Trial: one grace day ──────────────────────────────────────────────────
SELECT pg_temp.plan('trial', now() + interval '3 days', NULL, true);
SELECT pg_temp.expect(NULL, 'trial with days left');
SELECT pg_temp.plan('trial', now() - interval '1 minute', NULL, true);
SELECT pg_temp.expect(NULL, 'trial just ended (grace day)');
SELECT pg_temp.plan('trial', now() - interval '1 day' + interval '1 minute', NULL, true);
SELECT pg_temp.expect(NULL, 'trial at the end of its grace day');
SELECT pg_temp.plan('trial', now() - interval '1 day' - interval '1 minute', NULL, true);
SELECT pg_temp.expect('trial_ended', 'trial past its grace day');
SELECT pg_temp.plan('trial', NULL, NULL, true);
SELECT pg_temp.expect(NULL, 'trial with no end date');

-- ── Paid Plan: three grace days ───────────────────────────────────────────
SELECT pg_temp.plan('ignite', NULL, now() - interval '3 days' + interval '1 minute', true);
SELECT pg_temp.expect(NULL, 'subscription inside its grace days');
SELECT pg_temp.plan('ignite', NULL, now() - interval '3 days' - interval '1 minute', true);
SELECT pg_temp.expect('subscription_ended', 'subscription past its grace days');
SELECT pg_temp.plan('velocity', NULL, NULL, true);
SELECT pg_temp.expect(NULL, 'paid Plan with no end date');
-- A paid Plan ignores an old trial date.
SELECT pg_temp.plan('ignite', now() - interval '30 days', now() + interval '20 days', true);
SELECT pg_temp.expect(NULL, 'paid Plan after a long-ended trial');

-- ── Deactivated ───────────────────────────────────────────────────────────
SELECT pg_temp.plan('quantum', NULL, now() + interval '30 days', false);
SELECT pg_temp.expect('inactive', 'a deactivated Plan');

-- ── Every Member gets the same answer, through the caller's own function ──
SELECT pg_temp.plan('trial', now() - interval '5 days', NULL, true);
DO $$
DECLARE uid uuid; v text;
BEGIN
  FOREACH uid IN ARRAY ARRAY['11111111-1111-4111-8111-111111111111',
                             '22222222-2222-4222-8222-222222222222',
                             '33333333-3333-4333-8333-333333333333']::uuid[] LOOP
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    v := public.my_workspace_lock_reason();
    RESET ROLE;
    IF v IS DISTINCT FROM 'trial_ended' THEN
      RAISE EXCEPTION 'FAIL: % saw % instead of trial_ended', uid, coalesce(v, 'not Locked');
    END IF;
  END LOOP;
END $$;

-- anon has no Workspace to ask about.
SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM public.my_workspace_lock_reason();
  RAISE EXCEPTION 'FAIL: anon could call my_workspace_lock_reason';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

ROLLBACK;
\echo 'workspace_lock: all assertions passed'
