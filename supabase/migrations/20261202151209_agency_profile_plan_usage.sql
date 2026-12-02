-- #233 (spec #232, E6): the expand step of splitting agency_subscriptions.
--
-- A Workspace's data moves into three tables, one row per Workspace each,
-- keyed by the Owner's user id, each with one write rule:
--   agency_profile  what the agency edits (branding, contact, signatory,
--                   onboarding). Users UPDATE these columns.
--   agency_plan     what Tercero sells it (Plan, limits, flags, prices, dates).
--                   No user writes; DEFINER functions, edge functions and the
--                   Admin portal do.
--   agency_usage    counters. Users UPDATE only next_invoice_number (the
--                   browser numbers invoices); storage is the trigger's.
--
-- agency_subscriptions becomes a same-named, same-column view over the three
-- (security_invoker, so callers' row-level security applies). INSTEAD OF
-- triggers send each write to the table that owns the column, and the view
-- keeps the old column grants and defaults, so every reader and writer keeps
-- working until #234–#237 move them and #238 drops the view.
--
-- Bound to the old table by OID and re-created here against the view: the
-- clients_enforce_limit policy, and admin.admin_update_subscription (it
-- returns the row type). Production had 3 rows; the copy is verified before
-- the old table is dropped.

-- ── 1. The three tables ─────────────────────────────────────────────────────
CREATE TABLE public.agency_profile (
  user_id                  uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  agency_name              text,
  logo_url                 text,
  logo_horizontal_url      text,
  primary_color            text DEFAULT '#6366f1',
  social_links             jsonb DEFAULT '{}'::jsonb,
  industry                 text,
  platforms                jsonb DEFAULT '[]'::jsonb,
  email                    text,
  mobile_number            text,
  description              text,
  address                  text,
  website                  text,
  signatory_name           text,
  signatory_designation    text,
  signature_url            text,
  onboarding_completed_at  timestamptz,
  onboarding_skipped_steps text[] DEFAULT '{}'::text[],
  created_at               timestamptz DEFAULT now(),
  updated_at               timestamptz DEFAULT now()
);

CREATE TABLE public.agency_plan (
  user_id                    uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  plan_name                  text DEFAULT 'ignite',
  is_active                  boolean DEFAULT true,
  billing_cycle              text DEFAULT 'monthly'
                               CONSTRAINT agency_plan_billing_cycle_check CHECK (billing_cycle = ANY (ARRAY['monthly'::text, 'annual'::text])),
  trial_ends_at              timestamptz,
  subscription_ends_at       timestamptz,
  scheduled_for_deletion_at  timestamptz,
  max_clients                integer,
  max_storage_bytes          bigint,
  max_team_members           integer,
  proposals_limit            integer DEFAULT 5,
  extra_client_price_inr     integer DEFAULT 500,
  extra_seat_price_inr       integer,
  branding_agency_sidebar    boolean DEFAULT false,
  branding_powered_by        boolean DEFAULT true,
  finance_subscriptions      boolean DEFAULT false,
  finance_recurring_invoices boolean DEFAULT false,
  finance_accrual            boolean DEFAULT false,
  calendar_export            boolean DEFAULT false,
  documents_collections      boolean DEFAULT false,
  campaigns                  boolean DEFAULT false,
  reports                    boolean NOT NULL DEFAULT false,
  chat                       boolean NOT NULL DEFAULT false,
  created_at                 timestamptz DEFAULT now(),
  updated_at                 timestamptz DEFAULT now()
);

CREATE TABLE public.agency_usage (
  user_id              uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  current_storage_used bigint DEFAULT 0,
  next_invoice_number  integer NOT NULL DEFAULT 1,
  created_at           timestamptz DEFAULT now(),
  updated_at           timestamptz DEFAULT now()
);

-- ── 2. Copy every row ───────────────────────────────────────────────────────
INSERT INTO public.agency_profile
SELECT user_id, agency_name, logo_url, logo_horizontal_url, primary_color, social_links, industry,
       platforms, email, mobile_number, description, address, website, signatory_name,
       signatory_designation, signature_url, onboarding_completed_at, onboarding_skipped_steps,
       created_at, updated_at
FROM public.agency_subscriptions;

INSERT INTO public.agency_plan
SELECT user_id, plan_name, is_active, billing_cycle, trial_ends_at, subscription_ends_at,
       scheduled_for_deletion_at, max_clients, max_storage_bytes, max_team_members, proposals_limit,
       extra_client_price_inr, extra_seat_price_inr, branding_agency_sidebar, branding_powered_by,
       finance_subscriptions, finance_recurring_invoices, finance_accrual, calendar_export,
       documents_collections, campaigns, reports, chat, created_at, updated_at
FROM public.agency_subscriptions;

INSERT INTO public.agency_usage
SELECT user_id, current_storage_used, next_invoice_number, created_at, updated_at
FROM public.agency_subscriptions;

-- ── 3. Row-level security, grants, triggers ─────────────────────────────────
ALTER TABLE public.agency_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_plan    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_usage   ENABLE ROW LEVEL SECURITY;

CREATE POLICY agency_profile_workspace ON public.agency_profile
  USING (user_id = (SELECT get_my_agency_user_id())) WITH CHECK (user_id = (SELECT get_my_agency_user_id()));
CREATE POLICY agency_plan_workspace ON public.agency_plan
  USING (user_id = (SELECT get_my_agency_user_id())) WITH CHECK (user_id = (SELECT get_my_agency_user_id()));
CREATE POLICY agency_usage_workspace ON public.agency_usage
  USING (user_id = (SELECT get_my_agency_user_id())) WITH CHECK (user_id = (SELECT get_my_agency_user_id()));

REVOKE ALL ON public.agency_profile, public.agency_plan, public.agency_usage FROM anon, authenticated;
GRANT SELECT ON public.agency_profile, public.agency_plan, public.agency_usage TO anon, authenticated;
GRANT ALL ON public.agency_profile, public.agency_plan, public.agency_usage TO service_role;
GRANT UPDATE (
  agency_name, logo_url, logo_horizontal_url, primary_color, social_links, industry, platforms,
  email, mobile_number, description, address, website,
  signatory_name, signatory_designation, signature_url,
  onboarding_completed_at, onboarding_skipped_steps, updated_at
) ON public.agency_profile TO authenticated;
GRANT UPDATE (next_invoice_number, updated_at) ON public.agency_usage TO authenticated;

CREATE TRIGGER tr_agency_plan_change BEFORE UPDATE ON public.agency_plan
  FOR EACH ROW EXECUTE FUNCTION public.set_subscription_ends_at_on_plan_change();
CREATE TRIGGER trg_enforce_owner_only_signatory BEFORE UPDATE ON public.agency_profile
  FOR EACH ROW EXECUTE FUNCTION public.enforce_owner_only_signatory();

-- ── 4. The old name becomes a view ──────────────────────────────────────────
ALTER TABLE public.agency_subscriptions RENAME TO agency_subscriptions_retired;

CREATE VIEW public.agency_subscriptions WITH (security_invoker = true) AS
SELECT pl.user_id, pl.plan_name, pl.max_clients, pl.max_storage_bytes, u.current_storage_used,
       pl.is_active, pl.created_at, greatest(pr.updated_at, pl.updated_at, u.updated_at) AS updated_at,
       pr.agency_name, pr.logo_url, pr.primary_color, pr.social_links, pr.industry, pr.platforms,
       pr.email, pr.mobile_number, pr.description, u.next_invoice_number,
       pl.branding_agency_sidebar, pl.branding_powered_by, pl.billing_cycle, pl.trial_ends_at,
       pl.extra_client_price_inr, pl.finance_subscriptions, pl.calendar_export,
       pl.finance_recurring_invoices, pl.documents_collections, pl.finance_accrual, pl.campaigns,
       pr.logo_horizontal_url, pl.proposals_limit, pl.max_team_members, pl.subscription_ends_at,
       pr.signatory_name, pr.signatory_designation, pr.signature_url, pl.reports,
       pl.scheduled_for_deletion_at, pl.extra_seat_price_inr, pl.chat, pr.address, pr.website,
       pr.onboarding_completed_at, pr.onboarding_skipped_steps
FROM public.agency_plan pl
JOIN public.agency_profile pr ON pr.user_id = pl.user_id
JOIN public.agency_usage u ON u.user_id = pl.user_id;

-- An INSERT through the view (signup) gets the old table's defaults.
ALTER VIEW public.agency_subscriptions ALTER COLUMN plan_name SET DEFAULT 'ignite';
ALTER VIEW public.agency_subscriptions ALTER COLUMN current_storage_used SET DEFAULT 0;
ALTER VIEW public.agency_subscriptions ALTER COLUMN is_active SET DEFAULT true;
ALTER VIEW public.agency_subscriptions ALTER COLUMN created_at SET DEFAULT now();
ALTER VIEW public.agency_subscriptions ALTER COLUMN updated_at SET DEFAULT now();
ALTER VIEW public.agency_subscriptions ALTER COLUMN primary_color SET DEFAULT '#6366f1';
ALTER VIEW public.agency_subscriptions ALTER COLUMN social_links SET DEFAULT '{}'::jsonb;
ALTER VIEW public.agency_subscriptions ALTER COLUMN platforms SET DEFAULT '[]'::jsonb;
ALTER VIEW public.agency_subscriptions ALTER COLUMN next_invoice_number SET DEFAULT 1;
ALTER VIEW public.agency_subscriptions ALTER COLUMN branding_agency_sidebar SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN branding_powered_by SET DEFAULT true;
ALTER VIEW public.agency_subscriptions ALTER COLUMN billing_cycle SET DEFAULT 'monthly';
ALTER VIEW public.agency_subscriptions ALTER COLUMN extra_client_price_inr SET DEFAULT 500;
ALTER VIEW public.agency_subscriptions ALTER COLUMN finance_subscriptions SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN calendar_export SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN finance_recurring_invoices SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN documents_collections SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN finance_accrual SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN campaigns SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN proposals_limit SET DEFAULT 5;
ALTER VIEW public.agency_subscriptions ALTER COLUMN reports SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN chat SET DEFAULT false;
ALTER VIEW public.agency_subscriptions ALTER COLUMN onboarding_skipped_steps SET DEFAULT '{}'::text[];

-- Writes through the view. SECURITY DEFINER because the view's own column
-- grants are the gate (below, the same as the billing hotfix #230): a user
-- can only name profile columns and next_invoice_number in an UPDATE of the
-- view, and only on rows their row-level security lets them see. A table is
-- written only when one of its columns changed, so a plan-only change never
-- touches the profile and vice versa.
CREATE FUNCTION public.agency_subscriptions_write() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.agency_usage   WHERE user_id = OLD.user_id;
    DELETE FROM public.agency_plan    WHERE user_id = OLD.user_id;
    DELETE FROM public.agency_profile WHERE user_id = OLD.user_id;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.agency_profile (user_id, agency_name, logo_url, logo_horizontal_url, primary_color,
      social_links, industry, platforms, email, mobile_number, description, address, website,
      signatory_name, signatory_designation, signature_url, onboarding_completed_at,
      onboarding_skipped_steps, created_at, updated_at)
    VALUES (NEW.user_id, NEW.agency_name, NEW.logo_url, NEW.logo_horizontal_url, NEW.primary_color,
      NEW.social_links, NEW.industry, NEW.platforms, NEW.email, NEW.mobile_number, NEW.description,
      NEW.address, NEW.website, NEW.signatory_name, NEW.signatory_designation, NEW.signature_url,
      NEW.onboarding_completed_at, NEW.onboarding_skipped_steps, NEW.created_at, NEW.updated_at);
    INSERT INTO public.agency_plan (user_id, plan_name, is_active, billing_cycle, trial_ends_at,
      subscription_ends_at, scheduled_for_deletion_at, max_clients, max_storage_bytes, max_team_members,
      proposals_limit, extra_client_price_inr, extra_seat_price_inr, branding_agency_sidebar,
      branding_powered_by, finance_subscriptions, finance_recurring_invoices, finance_accrual,
      calendar_export, documents_collections, campaigns, reports, chat, created_at, updated_at)
    VALUES (NEW.user_id, NEW.plan_name, NEW.is_active, NEW.billing_cycle, NEW.trial_ends_at,
      NEW.subscription_ends_at, NEW.scheduled_for_deletion_at, NEW.max_clients, NEW.max_storage_bytes,
      NEW.max_team_members, NEW.proposals_limit, NEW.extra_client_price_inr, NEW.extra_seat_price_inr,
      NEW.branding_agency_sidebar, NEW.branding_powered_by, NEW.finance_subscriptions,
      NEW.finance_recurring_invoices, NEW.finance_accrual, NEW.calendar_export,
      NEW.documents_collections, NEW.campaigns, NEW.reports, NEW.chat, NEW.created_at, NEW.updated_at);
    INSERT INTO public.agency_usage (user_id, current_storage_used, next_invoice_number, created_at, updated_at)
    VALUES (NEW.user_id, NEW.current_storage_used, NEW.next_invoice_number, NEW.created_at, NEW.updated_at);
  ELSE
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'A workspace''s user_id cannot change' USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF (NEW.agency_name, NEW.logo_url, NEW.logo_horizontal_url, NEW.primary_color, NEW.social_links,
        NEW.industry, NEW.platforms, NEW.email, NEW.mobile_number, NEW.description, NEW.address,
        NEW.website, NEW.signatory_name, NEW.signatory_designation, NEW.signature_url,
        NEW.onboarding_completed_at, NEW.onboarding_skipped_steps)
       IS DISTINCT FROM
       (OLD.agency_name, OLD.logo_url, OLD.logo_horizontal_url, OLD.primary_color, OLD.social_links,
        OLD.industry, OLD.platforms, OLD.email, OLD.mobile_number, OLD.description, OLD.address,
        OLD.website, OLD.signatory_name, OLD.signatory_designation, OLD.signature_url,
        OLD.onboarding_completed_at, OLD.onboarding_skipped_steps) THEN
      UPDATE public.agency_profile SET
        agency_name = NEW.agency_name, logo_url = NEW.logo_url, logo_horizontal_url = NEW.logo_horizontal_url,
        primary_color = NEW.primary_color, social_links = NEW.social_links, industry = NEW.industry,
        platforms = NEW.platforms, email = NEW.email, mobile_number = NEW.mobile_number,
        description = NEW.description, address = NEW.address, website = NEW.website,
        signatory_name = NEW.signatory_name, signatory_designation = NEW.signatory_designation,
        signature_url = NEW.signature_url, onboarding_completed_at = NEW.onboarding_completed_at,
        onboarding_skipped_steps = NEW.onboarding_skipped_steps, updated_at = now()
      WHERE user_id = OLD.user_id;
    END IF;

    IF (NEW.plan_name, NEW.is_active, NEW.billing_cycle, NEW.trial_ends_at, NEW.subscription_ends_at,
        NEW.scheduled_for_deletion_at, NEW.max_clients, NEW.max_storage_bytes, NEW.max_team_members,
        NEW.proposals_limit, NEW.extra_client_price_inr, NEW.extra_seat_price_inr,
        NEW.branding_agency_sidebar, NEW.branding_powered_by, NEW.finance_subscriptions,
        NEW.finance_recurring_invoices, NEW.finance_accrual, NEW.calendar_export,
        NEW.documents_collections, NEW.campaigns, NEW.reports, NEW.chat)
       IS DISTINCT FROM
       (OLD.plan_name, OLD.is_active, OLD.billing_cycle, OLD.trial_ends_at, OLD.subscription_ends_at,
        OLD.scheduled_for_deletion_at, OLD.max_clients, OLD.max_storage_bytes, OLD.max_team_members,
        OLD.proposals_limit, OLD.extra_client_price_inr, OLD.extra_seat_price_inr,
        OLD.branding_agency_sidebar, OLD.branding_powered_by, OLD.finance_subscriptions,
        OLD.finance_recurring_invoices, OLD.finance_accrual, OLD.calendar_export,
        OLD.documents_collections, OLD.campaigns, OLD.reports, OLD.chat) THEN
      UPDATE public.agency_plan SET
        plan_name = NEW.plan_name, is_active = NEW.is_active, billing_cycle = NEW.billing_cycle,
        trial_ends_at = NEW.trial_ends_at, subscription_ends_at = NEW.subscription_ends_at,
        scheduled_for_deletion_at = NEW.scheduled_for_deletion_at, max_clients = NEW.max_clients,
        max_storage_bytes = NEW.max_storage_bytes, max_team_members = NEW.max_team_members,
        proposals_limit = NEW.proposals_limit, extra_client_price_inr = NEW.extra_client_price_inr,
        extra_seat_price_inr = NEW.extra_seat_price_inr, branding_agency_sidebar = NEW.branding_agency_sidebar,
        branding_powered_by = NEW.branding_powered_by, finance_subscriptions = NEW.finance_subscriptions,
        finance_recurring_invoices = NEW.finance_recurring_invoices, finance_accrual = NEW.finance_accrual,
        calendar_export = NEW.calendar_export, documents_collections = NEW.documents_collections,
        campaigns = NEW.campaigns, reports = NEW.reports, chat = NEW.chat, updated_at = now()
      WHERE user_id = OLD.user_id;
    END IF;

    IF (NEW.current_storage_used, NEW.next_invoice_number)
       IS DISTINCT FROM (OLD.current_storage_used, OLD.next_invoice_number) THEN
      UPDATE public.agency_usage SET
        current_storage_used = NEW.current_storage_used, next_invoice_number = NEW.next_invoice_number,
        updated_at = now()
      WHERE user_id = OLD.user_id;
    END IF;
  END IF;

  -- Return the row as stored, so RETURNING shows what the tables' own
  -- triggers did (the plan-change trigger sets subscription_ends_at).
  SELECT * INTO NEW FROM public.agency_subscriptions WHERE user_id = NEW.user_id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.agency_subscriptions_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER agency_subscriptions_write
  INSTEAD OF INSERT OR UPDATE OR DELETE ON public.agency_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.agency_subscriptions_write();

-- The billing hotfix's grants (#230), now on the view.
REVOKE ALL ON public.agency_subscriptions FROM anon, authenticated;
GRANT SELECT ON public.agency_subscriptions TO anon, authenticated;
GRANT ALL ON public.agency_subscriptions TO service_role;
GRANT UPDATE (
  agency_name, logo_url, logo_horizontal_url, industry, email, mobile_number,
  description, address, website, platforms, social_links,
  signatory_name, signatory_designation, signature_url,
  onboarding_completed_at, onboarding_skipped_steps,
  next_invoice_number, updated_at
) ON public.agency_subscriptions TO authenticated;

-- ── 5. Re-bind what was bound to the old table ──────────────────────────────
ALTER POLICY clients_enforce_limit ON public.clients
  WITH CHECK ((user_id = (SELECT get_my_agency_user_id())) AND ((SELECT count(*) AS count
   FROM clients c
  WHERE (c.user_id = (SELECT get_my_agency_user_id()))) < (SELECT agency_subscriptions.max_clients
   FROM agency_subscriptions
  WHERE (agency_subscriptions.user_id = (SELECT get_my_agency_user_id())))));

DROP FUNCTION admin.admin_update_subscription(uuid, jsonb);
CREATE FUNCTION admin.admin_update_subscription(target_user_id uuid, patch jsonb)
 RETURNS public.agency_subscriptions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_existing public.agency_subscriptions;
  r public.agency_subscriptions;
begin
  if not public.is_superadmin() then
    raise exception 'Only a superadmin can update subscriptions';
  end if;

  select * into v_existing
    from public.agency_subscriptions
   where user_id = target_user_id;
  if not found then
    raise exception 'Workspace not found';
  end if;

  r := jsonb_populate_record(
        v_existing,
        (patch - 'user_id' - 'created_at' - 'current_storage_used' - 'scheduled_for_deletion_at')
      );

  update public.agency_subscriptions set
    plan_name                  = r.plan_name,
    max_clients                = r.max_clients,
    max_storage_bytes          = r.max_storage_bytes,
    is_active                  = r.is_active,
    agency_name                = r.agency_name,
    logo_url                   = r.logo_url,
    primary_color               = r.primary_color,
    social_links                = r.social_links,
    industry                    = r.industry,
    platforms                   = r.platforms,
    email                       = r.email,
    mobile_number               = r.mobile_number,
    description                 = r.description,
    next_invoice_number         = r.next_invoice_number,
    branding_agency_sidebar     = r.branding_agency_sidebar,
    branding_powered_by         = r.branding_powered_by,
    billing_cycle                = r.billing_cycle,
    trial_ends_at                = r.trial_ends_at,
    extra_client_price_inr       = r.extra_client_price_inr,
    finance_subscriptions        = r.finance_subscriptions,
    calendar_export               = r.calendar_export,
    finance_recurring_invoices    = r.finance_recurring_invoices,
    documents_collections         = r.documents_collections,
    finance_accrual               = r.finance_accrual,
    campaigns                     = r.campaigns,
    logo_horizontal_url           = r.logo_horizontal_url,
    proposals_limit               = r.proposals_limit,
    max_team_members              = r.max_team_members,
    subscription_ends_at          = r.subscription_ends_at,
    signatory_name                = r.signatory_name,
    signatory_designation         = r.signatory_designation,
    signature_url                 = r.signature_url,
    reports                       = r.reports,
    chat                          = r.chat,
    updated_at                    = now()
  where user_id = target_user_id
  returning * into r;

  return r;
end;
$function$;
REVOKE ALL ON FUNCTION admin.admin_update_subscription(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin.admin_update_subscription(uuid, jsonb) TO authenticated, service_role;

-- ── 6. Verify the copy, then retire the old table ───────────────────────────
DO $$
DECLARE n_old bigint; n_diff bigint;
BEGIN
  SELECT count(*) INTO n_old FROM public.agency_subscriptions_retired;
  SELECT count(*) INTO n_diff FROM (
    (SELECT user_id, plan_name, max_clients, max_storage_bytes, current_storage_used, is_active, created_at,
            agency_name, logo_url, primary_color, social_links, industry, platforms, email, mobile_number,
            description, next_invoice_number, branding_agency_sidebar, branding_powered_by, billing_cycle,
            trial_ends_at, extra_client_price_inr, finance_subscriptions, calendar_export,
            finance_recurring_invoices, documents_collections, finance_accrual, campaigns,
            logo_horizontal_url, proposals_limit, max_team_members, subscription_ends_at, signatory_name,
            signatory_designation, signature_url, reports, scheduled_for_deletion_at, extra_seat_price_inr,
            chat, address, website, onboarding_completed_at, onboarding_skipped_steps
     FROM public.agency_subscriptions_retired
     EXCEPT
     SELECT user_id, plan_name, max_clients, max_storage_bytes, current_storage_used, is_active, created_at,
            agency_name, logo_url, primary_color, social_links, industry, platforms, email, mobile_number,
            description, next_invoice_number, branding_agency_sidebar, branding_powered_by, billing_cycle,
            trial_ends_at, extra_client_price_inr, finance_subscriptions, calendar_export,
            finance_recurring_invoices, documents_collections, finance_accrual, campaigns,
            logo_horizontal_url, proposals_limit, max_team_members, subscription_ends_at, signatory_name,
            signatory_designation, signature_url, reports, scheduled_for_deletion_at, extra_seat_price_inr,
            chat, address, website, onboarding_completed_at, onboarding_skipped_steps
     FROM public.agency_subscriptions)
  ) d;
  IF n_diff <> 0 OR n_old <> (SELECT count(*) FROM public.agency_subscriptions) THEN
    RAISE EXCEPTION 'agency split: % of % rows differ after the copy', n_diff, n_old;
  END IF;
END $$;

DROP TABLE public.agency_subscriptions_retired;
