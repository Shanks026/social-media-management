-- #259 (ADR 0009): document collections and the Reports page need their Plan
-- flags in the database.
--
-- Collections reuse refuse_without_plan_feature (#258): creating a collection,
-- or putting a document into one (on upload or by moving it), needs
-- documents_collections. Taking a document out, renaming, reading and deleting
-- aren't checked, so a downgraded Workspace keeps and can tidy what it has.
--
-- Reports: get_client_report, the one read behind the Reports page and the
-- client report PDF, refuses with plan_feature:reports when the Client's
-- Workspace lacks reports. It stays SECURITY INVOKER, so RLS still decides
-- what the caller sees; its SELECT is unchanged. Campaign analytics
-- (get_campaign_analytics) stays on every Plan.

CREATE TRIGGER require_documents_collections
  BEFORE INSERT ON public.document_collections
  FOR EACH ROW EXECUTE FUNCTION public.refuse_without_plan_feature('documents_collections');

CREATE TRIGGER require_documents_collections_on_upload
  BEFORE INSERT ON public.client_documents
  FOR EACH ROW WHEN (NEW.collection_id IS NOT NULL)
  EXECUTE FUNCTION public.refuse_without_plan_feature('documents_collections');

CREATE TRIGGER require_documents_collections_on_move
  BEFORE UPDATE OF collection_id ON public.client_documents
  FOR EACH ROW WHEN (NEW.collection_id IS NOT NULL AND NEW.collection_id IS DISTINCT FROM OLD.collection_id)
  EXECUTE FUNCTION public.refuse_without_plan_feature('documents_collections');

CREATE OR REPLACE FUNCTION public.get_client_report(p_client_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_workspace uuid;
BEGIN
  -- As the caller: a Client they can't see has no Workspace here, and the
  -- report below comes back empty, as before.
  SELECT c.user_id INTO v_workspace FROM clients c WHERE c.id = p_client_id;
  IF v_workspace IS NOT NULL
     AND NOT coalesce((SELECT p.reports FROM agency_plan p WHERE p.user_id = v_workspace), false) THEN
    PERFORM public.refuse('plan_feature:reports', 'This Workspace''s Plan doesn''t include Reports.');
  END IF;

  RETURN (
  SELECT jsonb_build_object(
      'client', (
        SELECT jsonb_build_object(
          'id', c.id, 'name', c.name, 'logo_url', c.logo_url,
          'industry', c.industry, 'email', c.email, 'website', c.website,
          'created_at', c.created_at
        )
        FROM clients c WHERE c.id = p_client_id
      ),
      'deliverables', (
        SELECT jsonb_build_object(
          'total', COALESCE(SUM(cnt), 0),
          'by_status', COALESCE(jsonb_object_agg(status, cnt) FILTER (WHERE status IS NOT NULL), '{}'::jsonb)
        )
        FROM (
          SELECT pv.status::text AS status, COUNT(*) AS cnt
          FROM posts p
          JOIN post_versions pv ON pv.id = p.current_version_id
          WHERE p.client_id = p_client_id
          GROUP BY pv.status
        ) s
      ),
      'campaigns', (
        SELECT jsonb_build_object(
          'total', COALESCE(COUNT(*), 0),
          'budget_allocated', COALESCE(SUM(budget), 0)
        )
        FROM campaigns WHERE client_id = p_client_id
      ),
      'finance', (
        SELECT jsonb_build_object(
          'billed',      COALESCE(SUM(total) FILTER (WHERE status IN ('SENT','PAID','OVERDUE')), 0),
          'collected',   COALESCE(SUM(total) FILTER (WHERE status = 'PAID'), 0),
          'outstanding', COALESCE(SUM(total) FILTER (WHERE status IN ('SENT','OVERDUE')), 0),
          'overdue',     COALESCE(SUM(total) FILTER (WHERE status = 'OVERDUE'), 0),
          'invoice_count', COALESCE(COUNT(*), 0)
        )
        FROM invoices WHERE client_id = p_client_id
      ),
      'proposals', (
        SELECT jsonb_build_object(
          'sent',      COALESCE(COUNT(*) FILTER (WHERE status <> 'DRAFT'), 0),
          'accepted',  COALESCE(COUNT(*) FILTER (WHERE status = 'ACCEPTED'), 0),
          'value_won', COALESCE(SUM(total_value) FILTER (WHERE status = 'ACCEPTED'), 0)
        )
        FROM proposals WHERE client_id = p_client_id
      ),
      'documents', (
        SELECT jsonb_build_object(
          'count', COALESCE(COUNT(*), 0),
          'total_bytes', COALESCE(SUM(file_size_bytes), 0)
        )
        FROM client_documents WHERE client_id = p_client_id
      ),
      'pipeline', (
        SELECT jsonb_build_object('next_deliverable_at', next_post_at)
        FROM client_pipeline_analytics WHERE client_id = p_client_id
      )
    )
  );
END;
$function$;
