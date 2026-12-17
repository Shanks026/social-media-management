-- #294 (spec #293, ADR 0013): the Workspace currency (ISO 4217) and Workspace
-- locale (BCP 47) live on the Agency profile. Existing rows and new workspaces
-- take INR / en-IN, so nothing changes until the Owner chooses otherwise.
--
-- The lists are fixed and mirrored in src/lib/domain/workspaceCurrency.js, which
-- a drift test keeps equal to these CHECKs (ADR 0006). Adding a value is a
-- migration plus the mirror.
--
-- Who may change them needs no new rule: refuse_writes_unless_owner (#278)
-- already refuses an Admin or Member's UPDATE of agency_profile with
-- not_allowed. UPDATE on agency_profile is granted per column, so the two new
-- columns get their own grant for the Owner to reach that rule at all.

ALTER TABLE public.agency_profile
  ADD COLUMN currency text NOT NULL DEFAULT 'INR'
    CONSTRAINT agency_profile_currency_check
    CHECK (currency = ANY (ARRAY['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'])),
  ADD COLUMN locale text NOT NULL DEFAULT 'en-IN'
    CONSTRAINT agency_profile_locale_check
    CHECK (locale = ANY (ARRAY['en-IN', 'en-US', 'en-GB', 'de-DE', 'fr-FR', 'en-AE', 'en-SG', 'en-AU', 'en-CA']));

COMMENT ON COLUMN public.agency_profile.currency IS
  'Workspace currency, ISO 4217. Relabels amounts, never converts them (ADR 0013).';
COMMENT ON COLUMN public.agency_profile.locale IS
  'Workspace locale, BCP 47. Formats numbers and money only, not dates (ADR 0013).';

GRANT UPDATE (currency, locale) ON public.agency_profile TO authenticated;
