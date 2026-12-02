-- Who may change a Deliverable's content and media, and when (decided
-- 2026-12-03): before the Client sees it.
--
--   Owner/Admin: DRAFT, SUBMITTED, CHANGES_REQUESTED, READY
--   Member:      DRAFT, CHANGES_REQUESTED  (addressing an internal review)
--   From PENDING_APPROVAL on, content and media are locked; a Client's
--   revisions go through create_revision_version (a new Version).
--
-- The old rule allowed DRAFT only, so a Member sent back with "changes
-- requested" could not change what they were asked to fix, while the app's
-- edit buttons offered editing in up to five statuses. The app now asks the
-- same question through canEditContent() in src/lib/domain/deliverableStatus.js.
--
-- Title, dates, platforms and notes are not covered here (unchanged).
-- Server-side callers (no JWT) follow the status rule without the role split.
-- The old comparison used != on media_urls, which let a change to or from NULL
-- through; IS DISTINCT FROM closes that.

CREATE OR REPLACE FUNCTION public.prevent_illegal_updates()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF old.content IS NOT DISTINCT FROM new.content
     AND old.media_urls IS NOT DISTINCT FROM new.media_urls THEN
    RETURN new;
  END IF;

  IF old.status NOT IN ('DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'READY') THEN
    RAISE EXCEPTION 'Content can''t change once a deliverable is with the client (status %)', old.status
      USING ERRCODE = 'check_violation',
            HINT = 'Ask for revisions to create a new version.';
  END IF;

  IF (SELECT auth.uid()) IS NOT NULL
     AND NOT (SELECT public.is_workspace_admin())
     AND old.status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN
    RAISE EXCEPTION 'A Member can change content only in Draft or Changes Requested (status %)', old.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN new;
END;
$function$;
