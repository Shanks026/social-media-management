-- E6 (map #69, decided 2026-12-02): row-level security that scales, in one
-- pass before the agency_subscriptions split. Access rules are unchanged.
--
-- 1. Every policy that called auth.uid() or a zero-argument helper
--    (get_my_agency_user_id(), is_workspace_admin(), can_access_finance(), …)
--    now calls it as a scalar subquery, (SELECT f()). All are STABLE, so the
--    result is the same, but Postgres evaluates it once per statement instead
--    of once per row (Supabase advisor auth_rls_initplan).
-- 2. Three pairs of overlapping permissive policies become one policy each.
--    Postgres ORs permissive policies' USING and WITH CHECK separately, so
--    (a OR b) / (ca OR cb) is exactly what the pair allowed.
-- 3. Every foreign key in public and admin gets an index leading with its
--    columns (meetings gets (client_id, datetime), which it is polled by), and
--    two duplicate indexes are dropped.
--
-- Generated from pg_policies, which matched production exactly (104 policies,
-- same md5) on 2026-12-02. supabase/tests/rls_performance.test.sql keeps all
-- three from drifting back.

-- ── 1. Per-row calls become once-per-statement ─────────────────────────────
ALTER POLICY superadmin_only_outreach ON admin.admin_outreach_log
  USING ((EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text)))));
ALTER POLICY superadmin_only_outreach_notes ON admin.admin_outreach_notes
  USING ((EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text)))));
ALTER POLICY superadmin_only_prospect_activity ON admin.admin_prospect_activity
  USING ((EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text)))));
ALTER POLICY superadmin_only_prospects ON admin.admin_prospects
  USING ((EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text)))));
ALTER POLICY agency_invites_insert_owner ON public.agency_invites
  WITH CHECK (((agency_user_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_owner())));
ALTER POLICY agency_invites_select_owner ON public.agency_invites
  USING (((SELECT auth.uid()) = agency_user_id));
ALTER POLICY agency_invites_update_owner ON public.agency_invites
  USING (((SELECT auth.uid()) = agency_user_id));
ALTER POLICY agency_job_roles_select_workspace ON public.agency_job_roles
  USING ((workspace_id = (SELECT get_my_agency_user_id())));
ALTER POLICY agency_job_roles_write_owner ON public.agency_job_roles
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_owner())))
  WITH CHECK (((workspace_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_owner())));
ALTER POLICY agency_member_job_roles_select_workspace ON public.agency_member_job_roles
  USING ((workspace_id = (SELECT get_my_agency_user_id())));
ALTER POLICY agency_member_job_roles_write_owner ON public.agency_member_job_roles
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_owner())))
  WITH CHECK (((workspace_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_owner())));
ALTER POLICY agency_members_delete_owner ON public.agency_members
  USING (((SELECT auth.uid()) = agency_user_id));
ALTER POLICY agency_members_insert_owner ON public.agency_members
  WITH CHECK (((SELECT auth.uid()) = agency_user_id));
ALTER POLICY agency_members_update_owner ON public.agency_members
  USING (((SELECT auth.uid()) = agency_user_id));
ALTER POLICY agency_subscriptions_workspace_scoped ON public.agency_subscriptions
  USING ((user_id = (SELECT get_my_agency_user_id())))
  WITH CHECK ((user_id = (SELECT get_my_agency_user_id())));
ALTER POLICY approval_events_delete ON public.approval_events
  USING (((workspace_user_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_admin())));
ALTER POLICY approval_events_select ON public.approval_events
  USING ((workspace_user_id = (SELECT get_my_agency_user_id())));
ALTER POLICY campaigns_workspace_scoped ON public.campaigns
  USING ((user_id = (SELECT get_my_agency_user_id())))
  WITH CHECK ((user_id = (SELECT get_my_agency_user_id())));
ALTER POLICY "chat_message_reactions: user can delete own" ON public.chat_message_reactions
  USING ((user_id = (SELECT auth.uid())));
ALTER POLICY "chat_message_reactions: user can insert own" ON public.chat_message_reactions
  WITH CHECK (((user_id = (SELECT auth.uid())) AND is_chat_message_channel_member(message_id)));
ALTER POLICY "chat_messages: author can update" ON public.chat_messages
  USING ((author_user_id = (SELECT auth.uid())))
  WITH CHECK ((author_user_id = (SELECT auth.uid())));
ALTER POLICY "chat_messages: channel member can insert" ON public.chat_messages
  WITH CHECK (((workspace_id = (SELECT get_my_agency_user_id())) AND (author_user_id = (SELECT auth.uid())) AND is_chat_channel_member(channel_id) AND is_chat_enabled_for_workspace(workspace_id)));
ALTER POLICY cd_delete ON public.client_documents
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY cd_insert ON public.client_documents
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY cd_select ON public.client_documents
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) <> 'none'::text) AND ((is_confidential = false) OR (SELECT can_view_confidential_docs()))));
ALTER POLICY cd_update ON public.client_documents
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY clients_enforce_limit ON public.clients
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (( SELECT count(*) AS count
   FROM clients c
  WHERE (c.user_id = (SELECT get_my_agency_user_id()))) < ( SELECT agency_subscriptions.max_clients
   FROM agency_subscriptions
  WHERE (agency_subscriptions.user_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY clients_workspace_scoped ON public.clients
  USING ((user_id = (SELECT get_my_agency_user_id())))
  WITH CHECK ((user_id = (SELECT get_my_agency_user_id())));
ALTER POLICY "comment_reactions: user can delete own" ON public.comment_reactions
  USING ((user_id = (SELECT auth.uid())));
ALTER POLICY "comment_reactions: user can insert own" ON public.comment_reactions
  WITH CHECK (((user_id = (SELECT auth.uid())) AND (EXISTS ( SELECT 1
   FROM comments c
  WHERE ((c.id = comment_reactions.comment_id) AND (c.workspace_id = (SELECT get_my_agency_user_id())))))));
ALTER POLICY "comment_reactions: workspace member can select" ON public.comment_reactions
  USING ((EXISTS ( SELECT 1
   FROM comments c
  WHERE ((c.id = comment_reactions.comment_id) AND (c.workspace_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY "comments: author can insert" ON public.comments
  WITH CHECK (((workspace_id = (SELECT get_my_agency_user_id())) AND (author_user_id = (SELECT auth.uid())) AND ((entity_type <> 'task'::text) OR (EXISTS ( SELECT 1
   FROM tasks t
  WHERE (t.id = comments.entity_id))))));
ALTER POLICY "comments: author can update" ON public.comments
  USING ((author_user_id = (SELECT auth.uid())))
  WITH CHECK ((author_user_id = (SELECT auth.uid())));
ALTER POLICY "comments: workspace member can select" ON public.comments
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND ((entity_type <> 'task'::text) OR (EXISTS ( SELECT 1
   FROM tasks t
  WHERE (t.id = comments.entity_id))))));
ALTER POLICY dc_delete ON public.document_collections
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY dc_insert ON public.document_collections
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY dc_select ON public.document_collections
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) <> 'none'::text)));
ALTER POLICY dc_update ON public.document_collections
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY expenses_workspace_scoped ON public.expenses
  USING (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())));
ALTER POLICY invoice_items_workspace_scoped ON public.invoice_items
  USING (((SELECT can_access_finance()) AND (invoice_id IN ( SELECT invoices.id
   FROM invoices
  WHERE (invoices.user_id = (SELECT get_my_agency_user_id()))))))
  WITH CHECK (((SELECT can_access_finance()) AND (invoice_id IN ( SELECT invoices.id
   FROM invoices
  WHERE (invoices.user_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY invoices_workspace_scoped ON public.invoices
  USING (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())));
ALTER POLICY meetings_delete ON public.meetings
  USING (((client_id IN ( SELECT clients.id
   FROM clients
  WHERE (clients.user_id = (SELECT get_my_agency_user_id())))) AND ((visibility = 'public'::text) OR (creator_id = (SELECT auth.uid())))));
ALTER POLICY meetings_insert ON public.meetings
  WITH CHECK ((client_id IN ( SELECT clients.id
   FROM clients
  WHERE (clients.user_id = (SELECT get_my_agency_user_id())))));
ALTER POLICY meetings_select ON public.meetings
  USING (((client_id IN ( SELECT clients.id
   FROM clients
  WHERE (clients.user_id = (SELECT get_my_agency_user_id())))) AND ((visibility = 'public'::text) OR (creator_id = (SELECT auth.uid())))));
ALTER POLICY meetings_update ON public.meetings
  USING (((client_id IN ( SELECT clients.id
   FROM clients
  WHERE (clients.user_id = (SELECT get_my_agency_user_id())))) AND ((visibility = 'public'::text) OR (creator_id = (SELECT auth.uid())))))
  WITH CHECK ((client_id IN ( SELECT clients.id
   FROM clients
  WHERE (clients.user_id = (SELECT get_my_agency_user_id())))));
ALTER POLICY note_tag_links_visibility_scoped ON public.note_tag_links
  USING ((EXISTS ( SELECT 1
   FROM notes n
  WHERE ((n.id = note_tag_links.note_id) AND (n.user_id = (SELECT get_my_agency_user_id())) AND ((n.created_by = (SELECT auth.uid())) OR (n.visibility = 'workspace'::text) OR ((n.visibility = 'shared'::text) AND (my_note_share_permission(n.id) IS NOT NULL)))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM notes n
  WHERE ((n.id = note_tag_links.note_id) AND (n.user_id = (SELECT get_my_agency_user_id())) AND ((n.created_by = (SELECT auth.uid())) OR (n.visibility = 'workspace'::text) OR ((n.visibility = 'shared'::text) AND (my_note_share_permission(n.id) = 'write'::text)))))));
ALTER POLICY note_tags_workspace_scoped ON public.note_tags
  USING ((user_id = (SELECT get_my_agency_user_id())))
  WITH CHECK ((user_id = (SELECT get_my_agency_user_id())));
ALTER POLICY notes_delete ON public.notes
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR ((visibility = 'workspace'::text) AND (SELECT is_workspace_admin())))));
ALTER POLICY notes_insert ON public.notes
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (created_by = (SELECT auth.uid()))));
ALTER POLICY notes_select ON public.notes
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR (visibility = 'workspace'::text) OR ((visibility = 'shared'::text) AND (my_note_share_permission(id) IS NOT NULL)))));
ALTER POLICY notes_update ON public.notes
  USING (((user_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR (visibility = 'workspace'::text) OR ((visibility = 'shared'::text) AND (my_note_share_permission(id) = 'write'::text)))))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR (visibility = 'workspace'::text) OR ((visibility = 'shared'::text) AND (my_note_share_permission(id) = 'write'::text)))));
ALTER POLICY "notifications: recipient can delete" ON public.notifications
  USING ((recipient_user_id = (SELECT auth.uid())));
ALTER POLICY "notifications: recipient can select" ON public.notifications
  USING ((recipient_user_id = (SELECT auth.uid())));
ALTER POLICY "notifications: recipient can update" ON public.notifications
  USING ((recipient_user_id = (SELECT auth.uid())))
  WITH CHECK ((recipient_user_id = (SELECT auth.uid())));
ALTER POLICY "notifications: workspace member can insert" ON public.notifications
  WITH CHECK ((workspace_id = (SELECT get_my_agency_user_id())));
ALTER POLICY post_versions_workspace_scoped ON public.post_versions
  USING ((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = post_versions.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = post_versions.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY posts_workspace_delete ON public.posts
  USING (((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = posts.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))) AND ((SELECT is_workspace_admin()) OR ((created_by = (SELECT auth.uid())) AND (EXISTS ( SELECT 1
   FROM post_versions pv
  WHERE ((pv.id = posts.current_version_id) AND (pv.status = ANY (ARRAY['DRAFT'::text, 'SUBMITTED'::text, 'ARCHIVED'::text])))))))));
ALTER POLICY posts_workspace_insert ON public.posts
  WITH CHECK ((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = posts.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY posts_workspace_select ON public.posts
  USING ((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = posts.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY posts_workspace_update ON public.posts
  USING ((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = posts.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM clients
  WHERE ((clients.id = posts.client_id) AND (clients.user_id = (SELECT get_my_agency_user_id()))))));
ALTER POLICY proposal_line_items_access ON public.proposal_line_items
  USING (((SELECT is_workspace_admin()) AND (EXISTS ( SELECT 1
   FROM proposals p
  WHERE ((p.id = proposal_line_items.proposal_id) AND ((SELECT get_my_agency_user_id()) = p.agency_user_id))))))
  WITH CHECK (((SELECT is_workspace_admin()) AND (EXISTS ( SELECT 1
   FROM proposals p
  WHERE ((p.id = proposal_line_items.proposal_id) AND ((SELECT get_my_agency_user_id()) = p.agency_user_id))))));
ALTER POLICY proposals_access ON public.proposals
  USING ((((SELECT get_my_agency_user_id()) = agency_user_id) AND (SELECT is_workspace_admin())))
  WITH CHECK ((((SELECT get_my_agency_user_id()) = agency_user_id) AND (SELECT is_workspace_admin())));
ALTER POLICY prospect_activities_workspace_policy ON public.prospect_activities
  USING (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_admin())))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_admin())));
ALTER POLICY prospects_workspace_policy ON public.prospects
  USING (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_admin())))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT is_workspace_admin())));
ALTER POLICY recurring_invoices_workspace_scoped ON public.recurring_invoices
  USING (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())));
ALTER POLICY share_tokens_admin_read ON public.share_tokens
  USING (((SELECT is_workspace_admin()) AND (EXISTS ( SELECT 1
   FROM (post_versions pv
     JOIN clients c ON ((c.id = pv.client_id)))
  WHERE ((pv.id = share_tokens.post_version_id) AND (c.user_id = (SELECT get_my_agency_user_id())))))));
ALTER POLICY task_activity_select ON public.task_activity
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND (EXISTS ( SELECT 1
   FROM tasks t
  WHERE (t.id = task_activity.task_id)))));
ALTER POLICY task_posts_delete ON public.task_posts
  USING ((workspace_id = (SELECT get_my_agency_user_id())));
ALTER POLICY task_posts_insert ON public.task_posts
  WITH CHECK ((workspace_id = (SELECT get_my_agency_user_id())));
ALTER POLICY task_posts_select ON public.task_posts
  USING ((workspace_id = (SELECT get_my_agency_user_id())));
ALTER POLICY tasks_delete ON public.tasks
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR (SELECT is_workspace_admin()))));
ALTER POLICY tasks_insert ON public.tasks
  WITH CHECK (((workspace_id = (SELECT get_my_agency_user_id())) AND (created_by = (SELECT auth.uid())) AND ((assigned_to IS NULL) OR (SELECT is_workspace_admin()))));
ALTER POLICY tasks_select ON public.tasks
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND ((SELECT is_workspace_admin()) OR (created_by = (SELECT auth.uid())) OR (assigned_to = (SELECT auth.uid())) OR is_task_participant(id))));
ALTER POLICY tasks_update ON public.tasks
  USING (((workspace_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR (SELECT is_workspace_admin()))))
  WITH CHECK (((workspace_id = (SELECT get_my_agency_user_id())) AND ((created_by = (SELECT auth.uid())) OR (SELECT is_workspace_admin()))));
ALTER POLICY transactions_workspace_scoped ON public.transactions
  USING (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())))
  WITH CHECK (((user_id = (SELECT get_my_agency_user_id())) AND (SELECT can_access_finance())));
ALTER POLICY "Users insert own feedback" ON public.user_feedback
  WITH CHECK (((workspace_user_id = ( SELECT get_my_agency_user_id() AS get_my_agency_user_id)) AND (submitter_user_id = (SELECT auth.uid()))));
ALTER POLICY branding_superadmin_read ON storage.objects
  USING (((bucket_id = 'post-media'::text) AND ((storage.foldername(name))[1] = 'branding'::text) AND (SELECT is_superadmin())));
ALTER POLICY client_docs_delete ON storage.objects
  USING (((bucket_id = 'client-documents'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY client_docs_insert ON storage.objects
  WITH CHECK (((bucket_id = 'client-documents'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text) AND ((SELECT my_documents_level()) = 'manage'::text)));
ALTER POLICY client_docs_read ON storage.objects
  USING (((bucket_id = 'client-documents'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text) AND ((SELECT my_documents_level()) <> 'none'::text)));
ALTER POLICY "note-media delete" ON storage.objects
  USING (((bucket_id = 'note-media'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text)));
ALTER POLICY "note-media insert" ON storage.objects
  WITH CHECK (((bucket_id = 'note-media'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text)));
ALTER POLICY "note-media select" ON storage.objects
  USING (((bucket_id = 'note-media'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text)));
ALTER POLICY post_media_upload_internal ON storage.objects
  WITH CHECK (((bucket_id = 'post-media'::text) AND ((SELECT auth.uid()) IS NOT NULL)));
ALTER POLICY proposal_files_auth_delete ON storage.objects
  USING (((bucket_id = 'proposal-files'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid()))::text)));
ALTER POLICY proposal_files_auth_insert ON storage.objects
  WITH CHECK (((bucket_id = 'proposal-files'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid()))::text)));
ALTER POLICY proposal_files_auth_update ON storage.objects
  USING (((bucket_id = 'proposal-files'::text) AND ((storage.foldername(name))[1] = ((SELECT auth.uid()))::text)));
ALTER POLICY proposal_files_read_own ON storage.objects
  USING (((bucket_id = 'proposal-files'::text) AND ((storage.foldername(name))[1] = ((SELECT get_my_agency_user_id()))::text)));

-- ── 2. Overlapping permissive policies merged ──────────────────────────────
-- the Owner sees their workspace's rows; anyone sees their own
DROP POLICY agency_members_select_owner ON public.agency_members;
DROP POLICY agency_members_select_self ON public.agency_members;
CREATE POLICY agency_members_select ON public.agency_members FOR SELECT
  USING (
    ((SELECT auth.uid()) = agency_user_id)
    OR ((SELECT auth.uid()) = member_user_id)
  );

-- a workspace sees its own feedback; a Superadmin sees all
DROP POLICY "Users view own workspace feedback" ON public.user_feedback;
DROP POLICY "Superadmins can view all feedback" ON public.user_feedback;
CREATE POLICY user_feedback_select ON public.user_feedback FOR SELECT
  USING (
    (workspace_user_id = ( SELECT get_my_agency_user_id() AS get_my_agency_user_id))
    OR (EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text))))
  );

-- a workspace dismisses its own feedback; a Superadmin updates any
DROP POLICY "Users can dismiss own feedback" ON public.user_feedback;
DROP POLICY "Superadmins can update feedback status" ON public.user_feedback;
CREATE POLICY user_feedback_update ON public.user_feedback FOR UPDATE
  USING (
    (workspace_user_id = ( SELECT get_my_agency_user_id() AS get_my_agency_user_id))
    OR (EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text))))
  )
  WITH CHECK (
    (dismissed_by_user = true)
    OR (EXISTS ( SELECT 1
   FROM agency_members
  WHERE ((agency_members.member_user_id = (SELECT auth.uid())) AND (agency_members.system_role = 'superadmin'::text))))
  );

-- ── 3. Foreign-key indexes and duplicates ──────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_admin_outreach_log_prospect_id ON admin.admin_outreach_log (prospect_id);
CREATE INDEX IF NOT EXISTS idx_agency_invites_agency_user_id ON public.agency_invites (agency_user_id);
CREATE INDEX IF NOT EXISTS idx_agency_member_job_roles_job_role_id ON public.agency_member_job_roles (job_role_id);
CREATE INDEX IF NOT EXISTS idx_agency_members_member_user_id ON public.agency_members (member_user_id);
CREATE INDEX IF NOT EXISTS idx_approval_events_actor_id ON public.approval_events (actor_id);
CREATE INDEX IF NOT EXISTS idx_approval_events_post_id ON public.approval_events (post_id);
CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_user_id ON public.chat_message_reactions (user_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_author_user_id ON public.chat_messages (author_user_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_workspace_id ON public.chat_messages (workspace_id);
CREATE INDEX IF NOT EXISTS idx_expenses_assigned_client_id ON public.expenses (assigned_client_id);
CREATE INDEX IF NOT EXISTS idx_expenses_user_id ON public.expenses (user_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON public.invoice_items (invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_transaction_id ON public.invoice_items (transaction_id);
CREATE INDEX IF NOT EXISTS idx_invoices_client_id ON public.invoices (client_id);
CREATE INDEX IF NOT EXISTS idx_meetings_campaign_id ON public.meetings (campaign_id);
CREATE INDEX IF NOT EXISTS idx_meetings_client_id_datetime ON public.meetings (client_id, datetime);
CREATE INDEX IF NOT EXISTS idx_meetings_creator_id ON public.meetings (creator_id);
CREATE INDEX IF NOT EXISTS idx_note_shares_invited_by ON public.note_shares (invited_by);
CREATE INDEX IF NOT EXISTS idx_note_shares_member_user_id ON public.note_shares (member_user_id);
CREATE INDEX IF NOT EXISTS idx_notes_created_by ON public.notes (created_by);
CREATE INDEX IF NOT EXISTS idx_notes_updated_by ON public.notes (updated_by);
CREATE INDEX IF NOT EXISTS idx_post_versions_client_id ON public.post_versions (client_id);
CREATE INDEX IF NOT EXISTS idx_post_versions_submitted_by ON public.post_versions (submitted_by);
CREATE INDEX IF NOT EXISTS idx_post_versions_updated_by ON public.post_versions (updated_by);
CREATE INDEX IF NOT EXISTS idx_posts_current_version_id ON public.posts (current_version_id);
CREATE INDEX IF NOT EXISTS idx_posts_client_id ON public.posts (client_id);
CREATE INDEX IF NOT EXISTS idx_proposal_line_items_proposal_id ON public.proposal_line_items (proposal_id);
CREATE INDEX IF NOT EXISTS idx_proposals_agency_user_id ON public.proposals (agency_user_id);
CREATE INDEX IF NOT EXISTS idx_proposals_client_id ON public.proposals (client_id);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_client_id ON public.recurring_invoices (client_id);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_user_id ON public.recurring_invoices (user_id);
CREATE INDEX IF NOT EXISTS idx_share_tokens_post_version_id ON public.share_tokens (post_version_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_by ON public.tasks (created_by);
CREATE INDEX IF NOT EXISTS idx_user_feedback_submitter_user_id ON public.user_feedback (submitter_user_id);

-- Same columns as the unique constraints share_tokens_token_key and
-- admin_prospects_email_key, which already index them.
DROP INDEX public.idx_share_tokens_token;
DROP INDEX admin.admin_prospects_email_idx;
