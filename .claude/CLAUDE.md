# Architecture map

Where things live and the invariant to respect in each domain. Commands, the must-know invariants and the workflow are in the root `CLAUDE.md`; conventions are in `.claude/rules/`; decisions are in `docs/adr/`. Read the named module before editing a domain.

## Stack

React 19, React Router 7, Vite, Tailwind CSS 4, shadcn/ui (`@/components/ui/`), TanStack React Query, React Hook Form + Zod, Supabase (Postgres, auth, storage, edge functions), date-fns, `@react-pdf/renderer` (PDFs), Tiptap (notes), Recharts (charts).

## Layers

```
Pages/Components → src/api (hooks + functions) → Supabase client → Postgres
                                  ↑ React Query cache
```

- **Entry** `src/main.jsx`: providers, `BrowserRouter`. **Routes** `src/App.jsx`, described in `.claude/rules/routing.md`.
- **Auth** `src/context/AuthContext.jsx`: resolves `workspaceUserId` and `userRole` on every auth change. Route protection happens in `App.jsx`.
- **Shell** `src/components/misc/AppShell.jsx`: sidebar and header around `<Outlet>`. Pages set the breadcrumb with `useHeader()` from `src/components/misc/header-context.jsx`.
- **API** `src/api/`: one module per domain; every key factory is in `queryKeys.js`, every mutation hook uses `useApiMutation` from `mutation.js`. Complex reads and atomic writes are Postgres RPCs, which resolve the workspace and the caller themselves (ADR 0008): never pass a workspace or user id.
- **Domain values** `src/lib/domain/`: per-entity status vocabularies, labels and pure helpers, no JSX (ADR 0006). `displayStatus(version)` in `deliverableStatus.js` derives the display status; read it, not `version.status`, when `platform_schedules` is present. Presentation lives in components: `StatusBadge`, `PlatformIcon`, `MemberAvatar`.
- **Money** (ADR 0013): the money formatters in `src/lib/format.js` are pure and take the Workspace currency and locale as `money = { currency, locale }`: `formatCurrency(amount, money, { decimals, display })`, `formatCompactCurrency` (stat tiles; whole below 1,000, en-IN keeps lakh and crore), `formatAxisCurrency` (chart axes, the compact form), `currencySymbol` (input labels). Screens call `useWorkspaceMoney()` (`src/api/useWorkspaceMoney.js`), which reads the Agency profile through `useSubscription()` and returns them bound, plus `money` and `symbol`; INR / en-IN (`DEFAULT_MONEY`, from `DEFAULT_CURRENCY` / `DEFAULT_LOCALE` in `src/lib/domain/workspaceCurrency.js`) until the profile loads. Read `{ currency, locale }` off a row with `toMoney(row)` from that domain module. Money charts pass `valueFormatter={formatCurrency}` to `ChartTooltipContent`. Code outside React receives `money` from its caller: every PDF component and `download*PDF` helper takes `money` and writes the currency code (`display: 'code'`, "USD 1,234"); the invoice email total uses the symbol. Never hardcode ₹, INR or en-IN on a screen; the Billing page (Tercero's own prices) stays in INR.
- **Helpers** `src/lib/`: `format.js` (dates, sizes, money), `workspace.js` (`resolveWorkspace()` for plain functions outside React), `media.js` (attachments, 50 MB document limit), `client-helpers.js` (pipeline urgency).
- **Storage buckets:** `post-media` (public URLs), `client-documents` (private, signed URLs), `note-media` (private, signed URLs, 50 MB), `proposal-files` (public URLs, PDFs, 20 MB).

## Shared modules: reuse before writing another

- `src/components/ui/page-header.jsx`, `page-tabs.jsx`, `toolbar.jsx`: every page's title block (`PageHeader`), tab bar with counts (`PageTabs`) and 32px search and filter row (`Toolbar`, `ToolbarSearch`, `TOOLBAR_CONTROL`). One tab-like control per page; a second one (health) goes in the toolbar as a Select.
- `src/components/CustomTable.jsx` (columns with `icon`, `align`, pinned first column) and `TableFrame` from `src/components/ui/table.jsx`: every list table, Attio style (13px, 40px rows, column dividers, muted header). Keep columns few and meaningful; leave an empty cell empty.
- `src/components/ui/badge.jsx`: every badge, Attio style (rounded-md, light tint, dark text, no border). Variants `neutral` (default), `outline`, `destructive`, `solid`; `tone` takes a status colour family from `statusTone`, `dot` adds the coloured dot, `size="sm"` for dense spots. `StatusBadge` is this badge with `tone` and `dot`.
- Avatars: people (`MemberAvatar`) are round; Clients (`ClientLogo` in `src/components/ClientLogo.jsx`) are rounded squares. Without a picture both show initials on a stable colour from `avatarTone` (Clients one letter).
- `src/components/ui/stat-bar.jsx`: `StatBar` + `StatCell`, the metric row on Finance, Dashboard, Reports, Campaign and Prospects.
- `src/components/WorkflowHealth.jsx`: half-donut of deliverable statuses; fully prop-driven.
- `src/components/ui/empty.jsx`: every empty state. Skill: `.claude/skills/empty-states/SKILL.md`.
- `src/components/composer/` and `src/components/thread/`: the message composer, mentions, `/` references, reactions, inline edit and delete, shared by chat and comments.
- `src/components/invoices/InvoiceDialog.jsx` with `InvoiceFields.jsx` and `LineItemsEditor.jsx`: the one invoice form (invoices and recurring invoices).
- `src/components/deliverables/DeliverablesTab.jsx`: the one Deliverables list, workspace-wide or scoped by `clientId`.
- `src/components/VocabularyPicker.jsx`: every picker of a Vocabulary value (`vocabulary`, optional `anchor`, `value` / `onValueChange` with the Key). Offers active values in order and keeps a record's archived value showing; never hardcode a category, industry, tier, type or source list.
- `src/lib/pdf/`: PDF plumbing for all five PDFs (fonts, images, download, `PoweredBy`, `showPoweredBy`). Register fonts and decide the Powered-by line only here.

## Domains

**Multi-surface tabs.** Feature tabs (`CampaignTab`, `DocumentsTab`, `TasksTab`, `ProposalTab`, `DeliverablesTab`) take an optional `clientId`: absent, the global page; present, scoped to that client inside the Client realm (ADR 0012): `ClientRealmLayout` loads the client for `/clients/:clientId/*`, each section is a path (`/clients/:clientId/tasks`) rendered by `ClientSectionPage`, and the sidebar swaps to `ClientNav`. Sections, gating and old `?tab=` links come from `src/lib/clientRealm.js`. The Internal client has the same realm under `/myorganization/:section` (`ClientRealmLayout` with `internal`); the layout owns the Quick Actions header menu and its dialogs.

**Deliverables (posts).** Versioned: `posts` points at its current `post_versions` row. Statuses change only through database functions. Flow, RPCs and media-deletion rule: `.claude/rules/post-versioning.md`. `DraftPostForm` (`src/pages/posts/DraftPostForm.jsx`) is a page and a dialog (`open` / `onOpenChange`; `clientId`, `initialCampaignId` pre-fill). Two publishing modes: one `target_date`, or per-platform `platform_schedules`; marking either published queues `send-platform-published-email` from the database (`mark_published` / `mark_platform_published`), not from the browser. Public review at `/review/:token` is unauthenticated: branding flags come from joining the token through `post_versions → posts → clients → agency_plan`.

**Deliverable deletion.** RLS decides; the UI (`PostContent`, `DeliverableCard`) mirrors it. Owner/admin delete in any status; a Member deletes only their own deliverable while its current status is in `DELETABLE_POST_STATUSES`. `deletePost` deletes the row first, then touches storage, so a blocked delete never orphans media.

**Clients.** `is_internal` marks the Internal Account. `useClients()` returns `{ internalAccount, realClients }`. Count ACTIVE clients by filtering `realClients` on `status`; `useSubscription().client_count` counts all non-internal clients and is for billing limits only. Pipeline analytics: the `view_client_profitability` view and `get_clients_with_pipeline()`. `clients.industry`, `prospects.industry` and `clients.tier` store Keys of the workspace's `industry` / `client_tier` Vocabularies, checked by triggers (`invalid_vocabulary_value`); only the Internal client holds the `internal` industry and tier (#307). Show them with `IndustryBadge` / `TierBadge` and pick with `VocabularyPicker` (`exclude={['internal']}` on a real Client).

**Campaigns** (`src/api/campaigns.js`). Plan-gated: `agency_plan.campaigns_limit` (null = unlimited) counts Campaigns that aren't ARCHIVED, enforced by the `enforce_campaign_limit` trigger (#254). Writes are Owner/Admin: the `refuse_writes_unless_admin` statement trigger refuses a Member with `not_allowed` (#277; `clients` has the same trigger, #276). Members still read Campaigns and link Deliverables to them. Detail page shows KPIs, deliverables, budget and linked invoices. The Campaign review link is Owner/Admin (#280): no signed-in caller can select `campaigns.review_token` (column grants), so select named columns (`CAMPAIGN_COLUMNS`), never `*`; read and replace the link through `get_campaign_review_link` / `create_campaign_review_link`. A new `campaigns` column needs its own `GRANT SELECT`. Public client review at `/campaign-review/:token` is unauthenticated: per-post tokens come from `share_tokens` through the review RPCs, not from a column on `post_versions`; decisions go through `submit_review_decision`.

**Documents** (`DocumentsTab`). Private bucket, signed URLs, per-client, optional collections. Storage usage (`agency_usage.current_storage_used`) is maintained by a trigger on `storage.objects`; `enforce_storage_limit` refuses an upload that would pass `max_storage_bytes` (#257). The Storage API hides the key ("database error, code: P0001"), so `readRefusal()` reads a refused upload as `plan_limit:storage`; every upload in `src/api` throws `asReadableError`.

**Finance** (`/finance`, `src/pages/finance/`). Invoices with PDF, expenses, ledger, expense subscriptions. Invoice fields lock by status in the database (#282): the `enforce_invoice_field_locks` and `enforce_invoice_item_locks` triggers refuse `field_locked:<field>` (Sent/Overdue: client, issue date, line items fixed; Paid/Void: nothing changes), reading `invoice_editable_fields(status)`, which `editableFields()` mirrors. Categories (transactions, invoices, Recurring invoices, Recurring expenses) store Keys of the `finance_category` Vocabulary (#304): `check_finance_category()` refuses `invalid_vocabulary_value` for an unknown Key, a wrong Anchor (income for invoices and income, expense for expenses) or an archived Key on a new or changed record; screens show `useVocabularyLabel('finance_category')`. **Billing** (`/billing`) is the agency's own Tercero subscription, separate from Finance.

**Team** (`/team`, `src/api/team.js`, `src/components/team/`). Owner-only invites by link (`/join/:token`), enforced in `agency_invites` RLS. Seats (`max_team_members`, active Members) are checked by the database when an invite is created (`enforce_seat_limit`) and again in `join_team`; both raise `plan_limit:seats` (#256). `team.js` owns the invite defaults every caller shares. Roles and access: `documentation/features/rbac-team-roles.md`. Realtime hooks there invalidate only.

**Prospects** (`/prospects`). Pre-client leads; stage list in `src/lib/domain/prospectStatus.js`, shown with `StatusBadge`. Sources are the workspace's `prospect_source` Vocabulary (#308): `prospects.source` holds a Key, the `check_prospect_source` trigger refuses one that isn't an active value of the workspace (`invalid_vocabulary_value`; an unchanged archived source stays), and forms and import pick with `VocabularyPicker`. "Convert to Client" opens `CreateClientPage` with `state.fromProspect` and sets `converted_client_id`.

**Proposals** (`src/api/proposals.js`). Statuses in `src/lib/domain/proposalStatus.js`; `EXPIRED` is display-only, computed from `valid_until`. Statuses move only through database functions, like Deliverables (#281): the `enforce_proposal_status_transition` trigger refuses a raw status write (`not_allowed`) and a move outside its table (`invalid_transition`), and a new Proposal starts as DRAFT. `mark_proposal_sent` (Owner/Admin) sends and advances the Prospect in one transaction; `archive_proposal` (Owner/Admin) is one-way; the four link functions record the Client's decisions, on a SENT or VIEWED Proposal only. Fixtures set `tercero.proposal_transition` themselves. Public review at `/proposal/:token`. Creation stops at `proposals_limit` (Proposals that aren't ARCHIVED; Ignite 10), enforced by the `enforce_proposal_limit` trigger (#255); `useProposalLimit()` only mirrors it for the counter and the upgrade prompt.

**Tasks** (`/tasks`, `src/api/tasks.js`). Status moves through the `update_task_status` RPC. `client_id` is nullable ("General"); `task_posts` links any number of deliverables from any client. `createTask` / `updateTask` take `post_ids`. Assignment needs `canAssignTasks`. Feature doc: `documentation/features/feature-task-linking.md`.

**Collaboration** (notifications and comments). Fan-out lives where the state change lives, in the database: `emit_notifications(...)` called from triggers and RPCs (ADR 0002); there is no client-side notify helper. Realtime is an invalidator only. Comments (`CommentThread`) use `comments` with soft delete. Feature doc: `documentation/features/feature-collaboration.md`.

**Workspace chat** (`/chat`, `src/api/chat.js`, `src/components/chat/`). One workspace channel plus 1:1 DMs. Gated by the `chat` flag in the UI and in the database (`is_chat_enabled_for_workspace()`). Task references respect task RLS; `task_reference_exists()` answers without leaking a title. Feature doc (build history): `documentation/features/feature-workspace-chat.md`.

**Vocabularies** (`src/api/vocabularies.js`, Settings → Lists in `src/pages/settings/VocabularyListsSettings.jsx`, ADR 0014). Each workspace's finance categories, document categories, Deliverable types, industries, Client tiers and Prospect sources are rows of `vocabulary_values`; records store the Key. `useVocabularies()` returns `values(name)`, `active(name, anchor?)`, `find(name, key)` and `label(name, key)` (archived included); names, colours and pure helpers are in `src/lib/domain/vocabularies.js`. Owner/Admin edit, Members read; the database refuses the rest (Key and Anchor fixed, System values kept, a value in use deleted → `vocabulary_value_in_use`, a record given an unknown or archived Key → `invalid_vocabulary_value`; Deliverable types are checked, #306). Table rules: `.claude/rules/supabase-patterns.md`.

**Admin portal** (separate repo, `Shanks026/admin-tercero`). The Superadmin operator app (see `GLOSSARY.md`). Its own tables (prospect CRM) and functions (`admin_get_clients`, `admin_update_subscription`, …) live in the `admin` schema (spec #220): exposed through the Data API, no `anon` access, each table Superadmin-only by RLS and each function checking `public.is_superadmin()`. Tercero never calls them. `admin_update_subscription` writes `agency_plan` only and refuses profile or usage fields. Shared with Tercero and kept in `public`: `app_config` (maintenance flag), `user_feedback`, `is_superadmin()`. New admin-only objects go in `admin`.

## Gating

- A Workspace's agency data is three tables, one row each, keyed by the Owner's `user_id`: `agency_profile` (name, logos, contact, signatory; only the Owner edits it, #278), `agency_plan` (Plan, limits, flags, dates; only Tercero changes it) and `agency_usage` (storage counter, `next_invoice_number`). The app reads them through `fetchAgencyRow()` in `src/api/agency.js`; edge functions use `supabase/functions/_shared/branding.ts`.
- Read plan flags from `useSubscription()` (`src/api/useSubscription.js`); never query `agency_plan` in a component.
- Whether a Workspace is Locked is the database's answer (`workspace_lock_reason()`, ADR 0009): a trial one grace day after it ends, a paid Plan three grace days after, or a deactivated Plan. `useSubscription()` reads it as `is_locked` / `lock_reason`; the trial and subscription phases it computes only drive banners. A Locked workspace can't write: the `refuse_when_locked` statement trigger on every user-writable table (and `storage.objects`) refuses a signed-in caller with `plan_locked`. Reads, marking notifications read and scheduling deletion still work. Its public links (review, campaign review, proposal) refuse decisions with `plan_locked` through `refuse_link_when_locked()` without using up the link, and recurring-invoice drafting skips it (#262).
- Lock, do not hide: a feature the plan lacks shows disabled with a lock icon and a tooltip. Skill: `.claude/skills/feature-gating/SKILL.md`.
- Some flags are also enforced in the database: `chat`, `finance_recurring_invoices` / `finance_subscriptions` and `documents_collections` (creating a collection, putting a document in one) through the reusable `refuse_without_plan_feature(flag)` trigger (writes refused with `plan_feature:<flag>`; reads, deletes and taking documents out stay, #258, #259), and `reports` inside `get_client_report` (#259). A UI gate alone is not enough for those.
- The canonical matrix of flags per plan is `documentation/subscription-features-phase2.md`.

## Edge functions

Under `supabase/functions/`; call from `src/api` with `supabase.functions.invoke`. All email goes through `sendEmail` in `supabase/functions/_shared/email.ts`, never Resend directly; it obeys `EMAIL_MODE` (ADR 0005). Production needs the `EMAIL_MODE=live` secret set before deploying a function that sends.

- `send-approval-email`: queued by the database (`deliverable_event` via `queue_edge_function`, service-role bearer) on send-for-approval and on the Client's decision; also called by Resend Link with a user JWT (Owner/Admin, PENDING_APPROVAL only)
- `send-client-welcome`: called from `createClient()` in `src/api/clients.js` after INSERT; requires JWT; returns 200 and skips when the client has no email
- `send-signup-welcome`: called by `signUpOwner()` in `src/api/auth.js`; no JWT; takes `{ email, name }`
- `send-platform-published-email`: queued by the database when a Deliverable or one of its platforms is marked published; service-role bearer only; skips internal clients
- `send-campaign-review-email`: called from the campaign detail page when sharing the review link; authenticates with the service key inside
- `send-proposal-email`: called from `src/api/proposals.js`; authenticates with the service key inside
- `send-invoice-email`: called from `src/utils/downloadInvoicePDF.jsx` (Finance → Send via Email); authenticates with the service key inside, does not read the caller JWT
- `send-renewal-request`: called from `src/api/agency.js` when the agency asks to renew
- `send-password-update-email`: called from `ForgotPasswordDialog` and `ChangePasswordDialog`
- `send-feedback-notification`: called from `src/api/feedback.js` after feedback is submitted
- `send-task-assignment-email`: called from `src/api/tasks.js` after a task is created or reassigned; requires JWT and checks the caller belongs to the task's workspace
- `send-team-welcome`: called from `src/api/auth.js` right after `join_team` succeeds; requires JWT
- `delete-team-member`: removes a team member; requires JWT
- `delete-workspace`: purges a workspace: pg_cron sweep (service-role bearer) or a superadmin from the admin portal (session JWT checked in code)
- `toggle-maintenance`: flips the maintenance flag; called from the admin portal with an `x-admin-secret` header; requires JWT
