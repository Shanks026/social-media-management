-- #313 (spec #311, ADR 0014 "Prospect Stages"): Prospect stages keep their
-- sections and order, and a new Prospect always has an open Stage to start in.
--
--   * Order, for every workspace and every caller: the open Stages, then
--     Proposal sent, then the proposal Stages (Changes requested before
--     Proposal accepted), then Won, then Lost. An insert, move or reorder that
--     breaks it is refused with not_allowed. Archived Stages keep their place.
--   * An agency Stage is added only to Open or In proposal (not_allowed for
--     Won or Lost); one added without a position lands at the end of its
--     section, the Stages after it moving down one.
--   * The last active open Stage can't be archived or deleted (not_allowed).
--   * prospects.stage loses its default: a Prospect inserted without a Stage
--     starts in the workspace's first active open Stage by position.
--   * reorder_vocabulary_values(ids) puts values of one Vocabulary in the
--     given order within the positions they already hold, in one statement,
--     so the order is checked once, on the result. The Lists tab reorders
--     every Vocabulary through it.

-- ── Order rank ────────────────────────────────────────────────────────────
-- Where a Stage's section sits: open 0, Proposal sent 1, the other proposal
-- Stages 2, won 3, lost 4.
CREATE FUNCTION public.prospect_stage_rank(p_anchor text, p_key text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_anchor = 'open' THEN 0
    WHEN p_key = 'proposal_sent' THEN 1
    WHEN p_anchor = 'proposal' THEN 2
    WHEN p_anchor = 'won' THEN 3
    ELSE 4
  END;
$function$;

-- ── Insert: section and place ─────────────────────────────────────────────
-- Fires before vocabulary_value_defaults (name order), so a missing position
-- is still NULL here.
CREATE FUNCTION public.prospect_stage_placement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_slot integer;
BEGIN
  IF NOT NEW.is_system AND NEW.anchor IN ('won', 'lost') THEN
    PERFORM public.refuse('not_allowed', 'Won and Lost hold one Stage each. Add your Stage to Open or In proposal.');
  END IF;

  IF NEW.position IS NULL THEN
    SELECT coalesce(max(v.position) + 1, 0) INTO v_slot
    FROM public.vocabulary_values v
    WHERE v.user_id = NEW.user_id AND v.vocabulary = 'prospect_stage'
      AND public.prospect_stage_rank(v.anchor, v.key) <= public.prospect_stage_rank(NEW.anchor, NEW.key);

    UPDATE public.vocabulary_values v
    SET position = v.position + 1
    WHERE v.user_id = NEW.user_id AND v.vocabulary = 'prospect_stage' AND v.position >= v_slot;

    NEW.position := v_slot;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER prospect_stage_placement
  BEFORE INSERT ON public.vocabulary_values
  FOR EACH ROW WHEN (NEW.vocabulary = 'prospect_stage')
  EXECUTE FUNCTION public.prospect_stage_placement();

-- ── The order holds after every write ─────────────────────────────────────
-- AFTER ROW triggers run once the statement is done, so a reorder is checked
-- on its result, not on a half-moved list.
CREATE FUNCTION public.check_prospect_stage_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF EXISTS (
    WITH s AS (
      SELECT v.key, v.position, public.prospect_stage_rank(v.anchor, v.key) AS rank
      FROM public.vocabulary_values v
      WHERE v.user_id = NEW.user_id AND v.vocabulary = 'prospect_stage'
    )
    SELECT 1 FROM s a JOIN s b ON a.rank < b.rank AND a.position >= b.position
    UNION ALL
    SELECT 1 FROM s a JOIN s b ON a.key = 'changes_requested' AND b.key = 'proposal_accepted'
                                 AND a.position >= b.position
  ) THEN
    PERFORM public.refuse('not_allowed',
      'Prospect stages keep their order: Open stages, Proposal sent, the In proposal stages '
      '(Changes requested before Proposal accepted), Won, Lost. Move a Stage within its section.');
  END IF;
  RETURN NULL;
END;
$function$;

CREATE TRIGGER check_prospect_stage_order
  AFTER INSERT OR UPDATE OF position, anchor, key ON public.vocabulary_values
  FOR EACH ROW WHEN (NEW.vocabulary = 'prospect_stage')
  EXECUTE FUNCTION public.check_prospect_stage_order();

-- ── The last active open Stage stays ──────────────────────────────────────
-- Deletes without a signed-in caller (purging a workspace) pass.
CREATE FUNCTION public.keep_an_open_prospect_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF OLD.anchor = 'open' AND NOT OLD.is_archived
     AND ((TG_OP = 'UPDATE' AND NEW.is_archived) OR (TG_OP = 'DELETE' AND auth.uid() IS NOT NULL))
     AND NOT EXISTS (SELECT 1 FROM public.vocabulary_values v
                     WHERE v.user_id = OLD.user_id AND v.vocabulary = 'prospect_stage'
                       AND v.anchor = 'open' AND NOT v.is_archived AND v.id <> OLD.id) THEN
    PERFORM public.refuse('not_allowed', 'New Prospects start in an Open stage, so keep at least one.');
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;

CREATE TRIGGER keep_an_open_prospect_stage
  BEFORE UPDATE OF is_archived OR DELETE ON public.vocabulary_values
  FOR EACH ROW WHEN (OLD.vocabulary = 'prospect_stage')
  EXECUTE FUNCTION public.keep_an_open_prospect_stage();

-- ── A new Prospect starts in the first active open Stage ──────────────────
ALTER TABLE public.prospects ALTER COLUMN stage DROP DEFAULT;

-- INVOKER: the caller reads its own workspace's Stages. Fires before
-- check_prospect_stage (name order).
CREATE FUNCTION public.assign_prospect_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.stage IS NULL THEN
    SELECT v.key INTO NEW.stage
    FROM public.vocabulary_values v
    WHERE v.user_id = NEW.user_id AND v.vocabulary = 'prospect_stage'
      AND v.anchor = 'open' AND NOT v.is_archived
    ORDER BY v.position, v.key
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.assign_prospect_stage() IS
  'A Prospect inserted without a Stage starts in the workspace''s first active open Stage. #313.';

CREATE TRIGGER assign_prospect_stage
  BEFORE INSERT ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.assign_prospect_stage();

-- ── Reorder in one statement ──────────────────────────────────────────────
-- INVOKER: RLS, the Role check (not_allowed for a Member) and the lock apply.
CREATE FUNCTION public.reorder_vocabulary_values(p_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF coalesce(cardinality(p_ids), 0) = 0 THEN
    RETURN;
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_ids) x) <> cardinality(p_ids)
     OR (SELECT count(*) FROM public.vocabulary_values v WHERE v.id = ANY (p_ids)) <> cardinality(p_ids)
     OR (SELECT count(DISTINCT (v.user_id, v.vocabulary)) FROM public.vocabulary_values v WHERE v.id = ANY (p_ids)) <> 1 THEN
    PERFORM public.refuse('not_allowed', 'Reorder values of one list of your workspace.');
  END IF;

  WITH slots AS (
    SELECT v.position, row_number() OVER (ORDER BY v.position, v.id) AS n
    FROM public.vocabulary_values v WHERE v.id = ANY (p_ids)
  ), wanted AS (
    SELECT t.id, t.n FROM unnest(p_ids) WITH ORDINALITY AS t(id, n)
  )
  UPDATE public.vocabulary_values v
  SET position = slots.position
  FROM wanted JOIN slots ON slots.n = wanted.n
  WHERE v.id = wanted.id AND v.position IS DISTINCT FROM slots.position;
END;
$function$;

REVOKE ALL ON FUNCTION public.reorder_vocabulary_values(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_vocabulary_values(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.reorder_vocabulary_values(uuid[]) IS
  'Puts values of one Vocabulary in the given order within the positions they hold, in one statement. #313.';
