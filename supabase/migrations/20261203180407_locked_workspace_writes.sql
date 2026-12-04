-- #261 (ADR 0009): a Locked workspace can read but not change anything.
--
-- One statement-level trigger on every table Members write refuses the
-- statement with plan_locked when the signed-in caller's Workspace is Locked
-- (#260). It keys on the caller, not the row, so it covers direct writes and
-- writes made inside database functions (SECURITY DEFINER keeps the caller's
-- JWT). With no signed-in caller (cron, the service role, public links) it
-- does nothing: #262 decides those.
--
-- Left without the trigger, on purpose (the allow-list while Locked):
--   notifications         marking notifications read
--   chat_channel_members  read markers; creating a channel is refused on chat_channels
--   agency_plan           no user writes; request/cancel workspace deletion write here
--   share_tokens          service role only
--   app_config            Tercero's maintenance flag
--   user_feedback         feedback to Tercero, not workspace data
-- supabase/tests/locked_workspace_writes.test.sql fails when a new
-- user-writable table has no trigger and isn't on that list.

CREATE OR REPLACE FUNCTION public.refuse_when_locked()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_reason text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;
  v_reason := public.workspace_lock_reason(public.get_my_agency_user_id());
  IF v_reason IS NOT NULL THEN
    PERFORM public.refuse('plan_locked', CASE v_reason
      WHEN 'trial_ended' THEN 'This workspace''s trial has ended. Choose a Plan to make changes again.'
      WHEN 'subscription_ended' THEN 'This workspace''s subscription has ended. Renew it to make changes again.'
      ELSE 'This workspace''s Plan is inactive. Contact Tercero to make changes again.'
    END);
  END IF;
  RETURN NULL;
END;
$function$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agency_invites', 'agency_job_roles', 'agency_member_job_roles', 'agency_members',
    'agency_profile', 'agency_usage', 'approval_events', 'campaigns',
    'chat_channels', 'chat_message_reactions', 'chat_messages',
    'client_documents', 'clients', 'comment_reactions', 'comments',
    'document_collections', 'expenses', 'invoice_items', 'invoices', 'meetings',
    'note_shares', 'note_tag_links', 'note_tags', 'notes',
    'post_versions', 'posts', 'proposal_line_items', 'proposals',
    'prospect_activities', 'prospects', 'recurring_invoices',
    'task_activity', 'task_posts', 'tasks', 'transactions'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER refuse_when_locked BEFORE INSERT OR UPDATE OR DELETE ON public.%I
         FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_when_locked()', t);
  END LOOP;
END $$;

-- Uploads, replacements and deletes of files in every bucket.
CREATE TRIGGER refuse_when_locked BEFORE INSERT OR UPDATE OR DELETE ON storage.objects
  FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_when_locked();
