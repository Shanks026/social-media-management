# Supabase Patterns

How to interact with Supabase in Tercero.

## Client Import

```js
import { supabase } from '@/lib/supabase'
```

Only `src/api` (and `src/lib`, `src/context`) import it; UI code goes through `src/api` hooks and functions (ADR 0007, enforced by lint). Never instantiate a new Supabase client inline. Always use this shared singleton; the one exception is the isolated client for linking a second account (`src/lib/accountSwitcherClient.js`).

## Auth

```js
import { useAuth } from '@/context/AuthContext'
const { user, session } = useAuth()
```

Auth state is managed by `AuthContext` via `supabase.auth.onAuthStateChange`. Do not call `supabase.auth.getUser()` or `supabase.auth.getSession()` directly in components — use the context.

## Row-Level Security

All tables use RLS. Queries are automatically scoped via the Supabase anon key + user session. Still filter by the workspace explicitly as a secondary guard, with `workspaceUserId` (the owner's id, shared by invited Members), never the caller's `user.id`:
```js
.eq('user_id', workspaceUserId)
```

Writing a policy (enforced by `supabase/tests/rls_performance.test.sql`):
- Call `auth.uid()` and the zero-argument helpers (`get_my_agency_user_id()`, `is_workspace_admin()`, `can_access_finance()`, …) as a scalar subquery, `(SELECT auth.uid())`, so they run once per statement, not once per row.
- One permissive policy per table, command and role. To allow a second case, OR it into the existing policy instead of adding another.
- Index every foreign key, leading with its columns.

## Joins and Relationships

Use Supabase's PostgREST join syntax for related data:
```js
.select(`
  id,
  post_versions!fk_current_version (
    id, title, status, version_number
  )
`)
```

The `!fk_constraint_name` syntax selects a specific FK when multiple FKs reference the same table.

## Refusals

The database holds every business rule (ADR 0009). A refused rule calls `public.refuse(key, detail)`, never a bare `RAISE EXCEPTION 'English'`: SQLSTATE `P0001`, a stable key as the message, readable text as the detail. Keys are a public contract (MCP clients read them): `plan_limit:<clients|proposals|campaigns|seats|storage>`, `plan_feature:<flag>`, `plan_locked`, `not_allowed`, `invalid_transition` (from and to in the detail), `field_locked:<field>`, `vocabulary_value_in_use`, `invalid_vocabulary_value` (a record's Key its workspace's Vocabulary lacks, or an archived one newly picked), `invalid_custom_field_value` (a Custom field value of the wrong shape), `custom_field_in_use` (deleting a field records hold). A new key needs a message in `src/api/refusal.js`.

A new table Members can write gets the lock trigger, so a Locked workspace can't write to it (#261): `CREATE TRIGGER refuse_when_locked BEFORE INSERT OR UPDATE OR DELETE ON public.<table> FOR EACH STATEMENT EXECUTE FUNCTION public.refuse_when_locked();`. `supabase/tests/locked_workspace_writes.test.sql` fails when one is missing; a table that must stay writable while Locked goes on its allow-list with a reason. SQL tests check the key and the SQLSTATE, as `supabase/tests/refusal_keys.test.sql` does.

## RPC Calls

```js
const { data, error } = await supabase.rpc('function_name', {
  p_param1: value1,
  p_param2: value2,
})
if (error) throw error
```

Use RPCs for operations that need atomicity or complex SQL that PostgREST can't express simply.

## Storage

Bucket: `post-media`

```js
// Upload
const { data, error } = await supabase.storage
  .from('post-media')
  .upload(path, file)

// Get public URL
const { data } = supabase.storage.from('post-media').getPublicUrl(path)

// Delete (requires storage path, not public URL)
await supabase.storage.from('post-media').remove([storagePath])
```

Always extract the storage path from a public URL before deleting:
```js
const path = url.split('/public/post-media/')[1]
```

## Edge Functions

Deployed under `supabase/functions/`. Call them via:
```js
const { data, error } = await supabase.functions.invoke('function-name', {
  body: { key: value },
})
```

Call them from `src/api` functions (the invoice sender sits beside its PDF in `src/utils/downloadInvoicePDF.jsx`); the functions themselves are listed in `.claude/CLAUDE.md`.

## The admin schema

The Admin portal (a separate repo) owns the `admin` schema: its prospect CRM tables and the Superadmin functions. Tercero code never reads or calls them; `src/api` stays on `public`. A new admin-only object goes in `admin`, revoked from `anon`, Superadmin-only by RLS or by an `is_superadmin()` check, and gets an allow-list entry in `supabase/tests/definer_functions.test.sql` if it is a `SECURITY DEFINER` function. `supabase/tests/admin_schema.test.sql` checks the boundary. Objects both apps use (`app_config`, `user_feedback`, `is_superadmin()`) stay in `public`.

## Agency tables

A Workspace's agency data is split by who may write it (spec #232; terms in `GLOSSARY.md`), one row per Workspace keyed by the Owner's `user_id`:

- `agency_profile`: name, logos, contact details, invoice signatory, and the Workspace currency and locale (`currency`, ISO 4217, default `INR`; `locale`, BCP 47, default `en-IN`; CHECK lists mirrored in `src/lib/domain/workspaceCurrency.js`, ADR 0013). Only the Owner UPDATEs it (`refuse_writes_unless_owner`, #278; Admins and Members get `not_allowed`); the signatory columns are also Owner-only by their own trigger.
- `agency_plan`: Plan, limits, feature flags, trial/subscription dates, `scheduled_for_deletion_at`. No user writes: only DEFINER functions, edge functions (service role) and `admin.admin_update_subscription`.
- `agency_usage`: `current_storage_used` (kept by a trigger on `storage.objects`) and `next_invoice_number`, the one column users may UPDATE.

Signup creates all three rows. `supabase/tests/agency_split.test.sql` is the contract. The old `agency_subscriptions` table is gone; never reintroduce a reader of it.

## Vocabularies

`vocabulary_values` holds every workspace's Vocabulary values (ADR 0014, #303): `user_id` (the workspace), `vocabulary` (CHECK: `finance_category`, `document_category`, `deliverable_type`, `industry`, `client_tier`, `prospect_source`, `prospect_stage`, mirrored by `VOCABULARY_NAMES` in `src/lib/domain/vocabularies.js`), `key`, `label`, `color` (a badge tone family), `anchor` (`income` / `expense` for finance categories, `open` / `proposal` / `won` / `lost` for Prospect stages, NULL otherwise), `position`, `is_archived`, `is_system`, `confidential_by_default` (document categories). Unique on (workspace, Vocabulary, Key).

- Insert without a `key`: the database makes it from the Label (`vocabulary_key_from_label`, de-duplicated) and appends the value. Key, Anchor, Vocabulary and `is_system` never change (`not_allowed`).
- Owner/Admin write (`refuse_writes_unless_admin`), lock trigger, no plan gate. System values can't be archived or deleted; the Internal industry and tier can't be renamed.
- `default_vocabulary_values()` is the one list of defaults; `seed_default_vocabularies(workspace)` (idempotent) runs at signup and backfilled existing workspaces.
- **A record column that stores a Key registers in `vocabulary_references`** (one INSERT in its migration): `vocabulary`, `table_name`, `key_column`, and `workspace_expr`, a SQL expression over the record aliased `r` (default `r.user_id`; e.g. `(SELECT c.user_id FROM public.clients c WHERE c.id = r.client_id)`). `vocabulary_usage(workspace, vocabulary?, key?)` reads the registry; deleting a used value is refused with `vocabulary_value_in_use`, and the Lists tab hides delete through `get_vocabulary_usage()`.
- **Every registered column has a BEFORE INSERT OR UPDATE Key-check trigger.** On insert, and when the Key (or the record's workspace) changes, the Key must be a value of the record's workspace's Vocabulary and not archived; otherwise `invalid_vocabulary_value`. A record keeping an archived Key saves other edits. New columns call `assert_vocabulary_key(workspace, vocabulary, key)` (NULL passes). The checks so far:
  - `transactions`, `invoices`, `recurring_invoices`, `expenses` `.category` → `finance_category` (`check_finance_category`, #304): the Anchor must fit (income for invoices, Recurring invoices and income; expense for expenses and Recurring expenses). An invoice drafted from a Recurring invoice (`tercero.finance_category_carry`) and the income booked for a paid invoice carry their source's Key, archived or not.
  - `client_documents.category` → `document_category` (`check_document_category`, #305). The upload dialog pre-ticks Confidential from the value's `confidential_by_default`.
  - `post_versions.deliverable_type` → `deliverable_type` (`check_deliverable_type`, #306; nullable). A revision carries its Deliverable's type on, archived or not. Platforms, not the type, decide the approval path.
  - `clients.industry`, `clients.tier`, `prospects.industry` → `industry` / `client_tier` (`check_client_vocabulary_keys`, `check_prospect_industry_key`, #307). Only the Internal client holds the `internal` industry and tier (`not_allowed`).
  - `prospects.source` → `prospect_source` (`check_prospect_source`, #308).
  - `prospects.stage` → `prospect_stage` (`check_prospect_stage`, #312; renamed from `status`, lowercase Keys). Past `status_change` history keeps `from_status` / `to_status` metadata, now Keys; `prospect_stage_label(workspace, key)` gives the workspace's Label. No column default: `assign_prospect_stage` gives a Prospect inserted without a Stage the first active `open` Stage (#313).
- **Prospect stages keep their sections** (#313): open Stages, then `proposal_sent`, then the `proposal` Stages (`changes_requested` before `proposal_accepted`), then `won`, then `lost`. `check_prospect_stage_order` refuses an insert or reorder that breaks this (`not_allowed`), `prospect_stage_placement` refuses an agency Stage in Won or Lost and puts a new one at the end of its section, and `keep_an_open_prospect_stage` keeps one active open Stage.
- **Reorder through `reorder_vocabulary_values(ids)`**: one statement, the values keep the positions they held, so the order is checked on the result. Never reorder with one UPDATE per row.
- **Column defaults are System values** (`other_income`, `other_expense`, document `other`, industry `other`, tier `basic`, source `manual`), so no workspace can archive the value a default writes.
- `adopt_unknown_vocabulary_values(vocabulary)` (migrations only) turns stored text a Vocabulary doesn't know into values of its workspace's Vocabulary and rewrites the records to the Keys.

## Custom fields

`custom_field_definitions` holds every workspace's Custom fields (ADR 0014, spec #317): `user_id` (the workspace), `record_type` (CHECK `client`, `prospect`, `deliverable`, mirrored by `CUSTOM_FIELD_RECORD_TYPES` in `src/lib/domain/customFields.js`), `key`, `label`, `type` (CHECK of the nine types, mirrored by `CUSTOM_FIELD_TYPES`), `description`, `position`, `is_archived`. Unique on (workspace, record type, Key).

- Insert without a `key`: the database makes it from the Label (`vocabulary_key_from_label`, de-duplicated per record type) and appends the field. Key, record type and type never change (`not_allowed`).
- Owner/Admin write (`refuse_writes_unless_admin`), lock trigger, and the Plan trigger `refuse_without_plan_feature('custom_fields')`. Reads are never gated.
- Reorder through `reorder_custom_fields(ids)`: one statement, within the positions the fields hold.
- **Values live on the record** in `custom_fields jsonb NOT NULL DEFAULT '{}'` (field Key → value) on `clients`, `prospects` and `posts` (#320, #322; `posts` has no `user_id`, so the trigger finds a Deliverable's workspace through its Client). The `check_custom_fields(record_type)` trigger runs when the object changes: drops empty values (null, "", false, []), needs the Plan flag (`plan_feature:custom_fields`), refuses a new or changed Key that isn't an active field of the record's workspace and record type (`invalid_vocabulary_value`) and a value of the wrong shape (`invalid_custom_field_value`, from `custom_field_value_error(type, value)`). An untouched value of an archived field stays.
- **Write one value with `set_custom_field(record_type, record_id, key, value)`** (INVOKER): it changes only that Key, so the record's RLS and write triggers decide who may fill it and two edits never overwrite each other. A new record type with Custom fields gets the column, the trigger, a branch in `set_custom_field` and one in `custom_field_usage`.
- `get_custom_field_usage()` counts the records holding each field; deleting a held field is refused (`custom_field_in_use`), archive it instead.
- **Select options are Vocabulary values** of `custom_field_option` with `custom_field_id` set (required for that Vocabulary only; the field must be a select of the same workspace; it never changes). Keys stay unique per workspace and Vocabulary, so an option's Key is unique across fields (`bold_2`); positions are per field. Owner/Admin and Plan-gated (`require_custom_fields` on `vocabulary_values` for this Vocabulary only). A single select holds an option Key, a multi select a non-empty array of distinct Keys; a newly picked option must be active (`invalid_vocabulary_value`). One a record holds can't be deleted (`vocabulary_value_in_use`, `custom_field_option_usage`); `get_custom_field_option_usage()` answers for the Settings editor.

## Views

`view_client_profitability` — read-only aggregated view for client financial metrics. Query it like a table:
```js
supabase.from('view_client_profitability').select('*').eq('client_id', id).single()
```

## Migrations

`supabase/migrations/` rebuilds the whole schema from nothing (ADR 0005, #90). It
starts with a squashed baseline taken from production on 2026-11-08:

- `20261108120000_baseline.sql` — `supabase db dump` of the `public` schema
  (tables, functions, policies, grants, Realtime publication membership);
- `20261108120001_baseline_platform_objects.sql` — what that dump cannot see:
  triggers on `auth.users` / `storage.objects`, `storage.objects` policies,
  pg_cron jobs, and the EXECUTE revokes production applied (pg_dump records
  grants, not their absence).

Storage buckets are declared in `config.toml` (`[storage.buckets.*]`). Vault
secrets (`service_role_key`, `project_url`) are per environment and never live
in a migration. The 244 pre-baseline migrations are in git history only.

The folder must mirror the remote history table exactly; the CLI pairs the two
by the numeric version prefix, not by name.

**Write and test locally, then push:**

```bash
npx supabase migration new <name>      # write the SQL
npx supabase db reset                  # rebuild locally from the folder; must pass
npx supabase db diff --remote --schema public   # optional: compare with production
npx supabase db push                   # apply to production
npx supabase migration list --remote   # every row should have both columns filled
```

Applying SQL through the Supabase MCP or the dashboard SQL editor records it
remotely but **creates no local file**. Hand-writing one afterwards with an
invented timestamp does not match the recorded version, so the CLI would treat
it as pending and re-apply it. If you do apply remotely, sync with
`npx supabase migration fetch --remote`. On Windows, that rewrites every file
with LF line endings, so restore the unchanged ones
(`git checkout -- supabase/migrations`) and keep only the new file.

Never pass `-f` to `db diff` just to see output: `-f` writes a new migration
file. Repairs and pushes to production need `--yes` in agent runs, and the
CLI asks the user first. `--linked` is deprecated; use `--remote`.
