# Tercero: MCP, dynamic data, UI refactor and AI analysis

Written 2026-12-03. Analysis only: the input for the next epics, specs and tickets. Nothing in the codebase was changed. Shared copy: [Claude Doc](https://claude.ai/artifact/BfrPaQehwZqnyv7LH9TPn1).

## Summary

Recommended order after the current epic: move rules into the database (A) → dynamic vocabularies (B) → MCP core (C) → Epic 8 UI refactor (D) → quick AI (E) → in-app assistant (F) → insights AI (G). The database already does most of what an MCP server needs: functions resolve the workspace and caller themselves (ADR 0008) and deliverable statuses move only through database functions (ADR 0004). The work is closing the places where rules live only in React, and settling the vocabularies before MCP publishes them as a contract.

Sources swept: `src/api`, `src/lib/domain`, `supabase/migrations`, `docs/adr`, `GLOSSARY.md`, `documentation/phase2-roadmap.md`, `documentation/subscription-features-phase2.md` and the epic map (issue 69).

**Status (2026-12-07):** phases A and B are merged and on production. **Phase C is planned and ready to build:**
- research in `docs/research/mcp-auth-and-hosting.md`;
- decisions in ADR 0015 (OAuth through Supabase, Scopes enforced in the database);
- the tool-core interface in `docs/design/mcp-tool-core.md`;
- new terms in `GLOSSARY.md` (Connected apps section).

Spec 1 of 3 (foundation and read tools) is issue #327. Its 12 tickets, #328–#339, are sub-issues of #327 with GitHub's native blocking links. #328 and #329 can start immediately. Build them one after another with `tdd`, then `code-review` and `pr`. Specs 2 (write tools) and 3 (outbound and destructive tools with Confirmation) are written after spec 1 ships.

**Original note for the implementation session:** start with phase A. Its first step is `grilling` + `domain-modeling` on the decisions listed under Order of implementation. Open questions to settle first:

- Who may share campaign review links (Members can currently read `campaigns.review_token` and approve as the Client; deferred 2026-11-22).
- Whether Supabase Auth's OAuth 2.1 server is mature enough to be the MCP authorization server (check with `research`).
- Which plan tiers get MCP and AI (roadmap says AI at Velocity and up).
- Whether `to-spec`, `to-tickets` and `implement-spec` still ship in the installed mattpocock plugin; they weren't in the skill list on 2026-12-03.

## 1. Observations

The database is ready for a second client; the React layer still holds rules a second client would bypass.

### Already good for MCP

- **Calls run as the real user.** ADR 0008: functions resolve the workspace (`get_my_agency_user_id()`) and the caller (`auth.uid()`) themselves. An MCP call made with the user's own JWT gets the right workspace and `created_by` for free.
- **The deliverable workflow can't be bypassed.** ADR 0004: one database function per action, and a trigger refuses raw status writes.
- **Notifications and emails start in the database** (ADR 0002, `queue_edge_function`). A write through MCP sends the same emails as one in the app, so an agent calling `send_post_for_approval` really emails the client.
- **RLS is clean:** 101 policies with a performance test, plus an allow-list test for every SECURITY DEFINER function.
- **`src/api` is the capability map:** about 32 modules with `queryKeys.js` and `useApiMutation`. It is the natural list of MCP tools.

### Gaps a second client would expose

Rule of thumb: if it lives only in React, MCP bypasses it.

- **Plan flags are UI-only, except `chat`.** `finance_*`, `reports`, `documents_collections`, `calendar_export` and branding are checked only in `useSubscription()`. An Ignite workspace could read and write finance through MCP.
- **Limits live in the browser:** the Ignite campaign limit of 8 is hardcoded in JS (`plan_name === 'ignite' ? 8 : null`); `useProposalLimit()` is client-side; only clients have a database check (`check_client_limit`).
- **Business rules in JS:** prospect stage movement on proposal send (`STAGES_BEFORE_PROPOSAL_SENT`), invoice editable fields per status (`editableFields`), `TERMINAL_STATUSES` in `DeliverablesTab`, `WEEK_STATUSES` in `posts.js`.
- **Plain table writes with no function:** clients, prospects, campaigns, expenses, transactions, meetings and notes are written with direct inserts and updates. RLS protects them; any rule beyond RLS is missing.
- **Open security decision:** Members can read `campaigns.review_token` and approve as the Client (deferred 2026-11-22). MCP widens it.
- **The workspace column has three names:** `user_id` (clients, prospects, campaigns, invoices, note_tags, document_collections), `workspace_id` (tasks, agency_job_roles), `agency_user_id` (proposals). MCP must hide this.
- **Currency is hardcoded** (`INR` / `₹` in `src/lib/format.js`). Already an open E8 item; MCP and AI output need a currency on every amount.
- **No single overview read.** The dashboard combines about 10 reads; `get_client_report` is per-client only. Agents and the redesigned dashboard both want one `get_workspace_overview`.

### Hardcoded vocabularies

Statuses live in `src/lib/domain` with drift tests (ADR 0006). Categories are scattered and duplicated:

| List | Where it lives today |
| --- | --- |
| Deliverable types (about 15) | Duplicated in `DeliverableCard.jsx` and `DeliverablesTab.jsx`; the column is free text |
| Document categories | Database CHECK, `UploadMetaDialog.jsx`, a separate prospect list, and `CONFIDENTIAL_DEFAULT_CATEGORIES` in `src/lib/permissions.js` |
| Invoice categories | Database CHECK and `src/utils/constants.js` |
| Income, agency income and expense categories | `src/utils/constants.js`; expense list duplicated in `AddSubscriptionDialog.jsx` |
| Payment terms | Duplicated in `constants.js` and `ProposalDialog.jsx` |
| Prospect sources, outreach channels | `src/api/prospects.js`, `src/api/prospectActivities.js` |
| Industries (14, incl. system `Internal`) | `src/lib/industries.js` |
| Engagement type (`clients.client_type`) | Database CHECK |
| Platforms | `src/lib/domain/platforms.js` |

**Patterns for dynamic lists already exist:** `note_tags`, `agency_job_roles` and `document_collections` are workspace-scoped lists with a name and colour. No main object has a custom-fields column; the only jsonb columns are `clients.social_links` and `post_versions.platform_schedules`.

### Auth, AI and Epic 8 today

- **Auth:** email and password through Supabase Auth; no personal access token concept. The account switcher stores other accounts' access and refresh tokens in localStorage (`tercero_linked_accounts`, `src/lib/accountSwitcher.js`), and removing an account doesn't revoke them.
- **Permissions:** role-only (`src/lib/permissions.js`); the per-member `permissions` json is read only for `documents` (none / view / manage).
- **AI:** no AI code yet. Roadmap item 06 lists caption drafting, per-platform rewrites, campaign health flags and content-type insights, gated at Velocity and up. Insights depend on analytics ingestion (roadmap 05).
- **Epic 8:** three prototype issues open (#81 brand tokens, #82 dashboard density, #83 sidebar and navigation). Currency/locale, accessibility and loading skeletons are not yet specified.

## 2. MCP authentication

**Don't use the token from the agency's login as a personal access token.** Keep the idea underneath it: every MCP call runs as that user, so RLS, ADR 0008 and the ADR 0004 actor rules hold with no second permission system.

Why the session token is the wrong tool:

- It expires in about an hour, so an external client would also need the refresh token.
- Refresh tokens rotate. Sharing one between the browser and an MCP client can trip reuse detection and revoke the whole session, logging the user out.
- It has no scopes: it carries the user's full power (send to client, void invoices, delete).
- It can't be revoked or audited per client.
- Copying it by hand repeats the localStorage exposure of the account switcher.

### Recommended design: one MCP server, two ways in

| Consumer | How it authenticates | How the call reaches the database |
| --- | --- | --- |
| External clients (Claude Desktop/Code, Cursor, other agents) | OAuth 2.1 with PKCE per the MCP authorization spec (protected-resource metadata, dynamic client registration). Supabase Auth's OAuth 2.1 server as the authorization server, with a Tercero consent screen. Verify its status at spec time. | Each request carries a user JWT with the MCP server as audience. The server checks the audience and calls PostgREST and RPCs with that JWT. No token passthrough, no service role. |
| Fallback for clients without OAuth (scripts, n8n) | Personal access tokens issued in Settings: hashed in an `mcp_tokens` table (user, name, scopes, expiry, last used, revoked), shown once. | The server swaps the token for a short-lived JWT for that user, so `auth.uid()` still works. Needs the project signing key on the server; check against Supabase's asymmetric signing keys first. Build second, only if needed. |
| In-app AI | The user's existing browser session; nothing new is issued. | The browser calls an `ai` edge function with its JWT. The function runs the model with the shared tool core and makes each call with that JWT, on the user's behalf. |

### Rules for both

- **Scopes:** `read`, `write` and `finance`, capped at the user's role; `outbound` for anything that emails or reaches a client; `destructive` for archive, void and delete.
- **MCP is a plan feature,** enforced in the database.
- **Never exposed:** Superadmin and the `admin` schema; link-token public routes (`/review`, `/proposal`, `/join`).
- **Audit:** every call writes to an `mcp_audit` table (user, client, tool, outcome), so notifications and activity can say "via Claude".

## 3. MCP module draft

Tools follow intents and workflows, not tables. ⚠ marks an outward-facing or destructive tool that needs confirmation.

| Module | Resources and reads | Writes and actions | Prompts |
| --- | --- | --- | --- |
| workspace | `whoami` (role, capabilities, plan, flags); `get_overview` (new: due today, overdue, pending approvals, cash); `list_vocabularies` (statuses, categories, types, custom fields) | none | daily briefing |
| team | members, job titles, workload (open tasks per member) | none in v1: invites, removal and role changes stay in the app | none |
| clients | search and list with pipeline urgency; get client (profile, social links, custom fields); `client_report` | create, update, set status | client health summary |
| prospects | list by stage, get, outreach history | create, update, log outreach, move stage, convert to client | follow-up list |
| proposals | list with totals (EXPIRED derived), get | create and update draft with line items, ⚠ send, archive | draft proposal for prospect |
| campaigns | list with deliverable summary, get with analytics, budget vs invoiced | create, update, set status, ⚠ share review link | campaign status report |
| deliverables | list and filter by display status, get with version history, calendar range, approval log, my submissions | create draft, edit an editable Version, create revision; one tool per workflow action: submit, approve internally, request changes, ⚠ send for client approval, schedule or approve, mark platform published, mark published, mark delivered, ⚠ archive | plan next month's content; turn feedback into revision |
| comments | thread on a deliverable, campaign or task | add comment, react | none |
| tasks | mine, by client, overdue; get with linked deliverables and activity | create, update, change status (`update_task_status`), reassign (needs `canAssignTasks`), link deliverables | tasks from meeting notes |
| meetings | upcoming, by client | create, update, mark completed | meeting prep pack |
| notes | search, get (respects visibility and shares) | create, append, tag | none |
| documents | list by client or prospect and category (metadata; confidential needs the capability); signed URL | update metadata; upload in v2 | none |
| finance (scope `finance` + plan flags) | invoices, recurring templates, expenses, recurring expenses, transactions, overview and burn rate | create draft invoice (`create_invoice`), update within `editableFields`, mark paid, ⚠ void, ⚠ send invoice email, record expense or transaction | chase overdue invoices; month-end summary |
| reports (plan `reports`) | client report, campaign analytics, workspace rollups | none | monthly client report |
| notifications | my unread | mark read | none |
| chat | left out of v1: personal, high-volume, and an agent posting as a person is a trust problem | none | none |

**Not exposed:** billing and plan, team invites and removals, workspace deletion, the `admin` schema, link-token public routes, auth.

### Existing database functions the tools map onto

- **Deliverables:** `create_post_draft_v3`, `create_revision_version`, `submit_for_internal_approval`, `approve_internally`, `request_internal_changes`, `send_post_for_approval`, `approve_deliverable`, `schedule_deliverable`, `mark_platform_published`, `mark_published`, `mark_delivered`, `archive_deliverable`, `get_global_calendar`, `get_approval_log`, `get_my_submissions`.
- **Campaigns:** `get_campaigns_with_post_summary`, `get_campaign_analytics`.
- **Clients:** `get_clients_with_pipeline`, `check_client_limit`.
- **Proposals:** `get_proposals_with_totals`, `generate_proposal_token`.
- **Finance:** `create_invoice` (INVOKER), `generate_invoice_from_template`; views `view_finance_overview`, `view_monthly_burn_rate`, `view_client_profitability`.
- **Tasks:** `update_task_status`, `reassign_task`.
- **Reports:** `get_client_report`.
- **Team:** `get_team_members`.

## 4. Dynamic vs static, per module

Make something dynamic only when (a) agencies really differ on it, (b) no code branches on the value, or the branch can be pinned to a fixed meaning, and (c) the payoff is real: reports, AI grouping, Attio-style flexibility.

- **Table names: static everywhere.** Runtime tables or one entity-attribute-value table would break RLS, the drift and RLS-performance tests, query-key factories and stable MCP schemas, and make queries slower and harder to secure.
- **Table columns: real columns static, plus custom fields.** A `custom_field_definitions` table (workspace, object, key, label, type, options, order) and a `custom_fields jsonb` column on the main objects, checked by a trigger. MCP describes them through `list_vocabularies`.

| Module | Custom fields | Categories and types | Statuses |
| --- | --- | --- | --- |
| Deliverables | Yes, light (brief link, approver notes) | Deliverable types → dynamic, but each maps to a fixed kind (social or non-social) that decides the workflow branch. Platforms → static (icons, colours, future auto-publish APIs are code). | Fixed. Confirmed; see flags below. |
| Clients | Yes, highest value: core of an Attio-style UI | Industry → dynamic with seeded defaults, `Internal` stays system. Tier → dynamic. Engagement type → static keys, editable labels (glossary term, feeds retainer billing). | Static: drives active-client counts and billing. |
| Prospects | Yes | Sources → dynamic. Outreach channels → static (icons, future WhatsApp). | Stages → dynamic with fixed anchors. Agencies add, rename and reorder stages; each maps to `open`, `proposal`, `won` or `lost`. Proposal auto-advance and convert-to-client branch on the anchor. |
| Proposals | No | Payment terms → dynamic list with a workspace default (low priority) | Static: driven by the client on the public link; EXPIRED derived. |
| Campaigns | Optional, low priority | none | Static: three values, no demand for more. |
| Tasks | Optional | Priority → static (sorting, urgency) | Dynamic board columns with fixed categories (todo, in progress, done, archived); `tg_autocomplete_tasks_on_publish` and `update_task_status` use the category. Medium priority. |
| Documents | No | Client and prospect categories → dynamic, with a confidential-by-default flag per category (replaces `CONFIDENTIAL_DEFAULT_CATEGORIES`). | Static. |
| Finance | No: money fields stay structured | Invoice, income and expense categories → dynamic in one table with a kind (income or expense) and a system `Other`. Duplicated in three places today. | Invoice and transaction statuses static: financial meaning; a cron sets OVERDUE. |
| Team | No | Job titles already dynamic. Roles → static: they are the security model. | none |
| Notes, meetings, chat, comments | No | Tags already dynamic. Visibility, channel types, reaction emojis → static. | Static. |
| Workspace | none | Currency and locale → a workspace setting (prerequisite for MCP). | Plan, flags and limits static (Tercero-controlled). |

**Rules for every dynamic list:** a stable `key` separate from the label; system defaults seeded on signup; values still in use are archived, never deleted; the database CHECK stays on the anchor or kind column.

### Deliverable workflow: confirmed fixed

ADR 0004, the trigger and the per-action functions make it the backbone, and MCP and AI depend on it being predictable. Concerns to flag, not change:

1. **The social vs non-social branch is a coupling point.** If deliverable types become dynamic, the kind must stay fixed, or a workspace could create a type that falls between branches. Record the kind in the ADR.
2. **Settle the campaign review-token decision before MCP:** an agent with that token could act as the Client.
3. **Internal review is optional** (DRAFT and READY can skip ahead). A future "require internal review" would be a workspace policy on top of the workflow, not a change to it.
4. **The Internal client has no client approval step.** MCP tool descriptions must say so.

## 5. AI needs, per module

The MCP server contains no AI: it is deterministic tools, and the AI is always the client.

- **Quick AI:** one call triggered by a button, context passed in, no tools. An `ai` edge function with a small, fast model, returning in seconds. Plan-gated (roadmap: Velocity and up), usage metered in `agency_usage`, workspace opt-in.
- **MCP / agent AI:** multi-step work across modules that calls tools. An external Claude, or later the in-app assistant on the same tool core.

| Module | Quick AI | MCP / agent |
| --- | --- | --- |
| Deliverables | Caption from brief, rewrite per platform, shorten or lengthen, hashtags, check feedback is addressed | Plan next month's calendar as drafts; turn client feedback into a revision |
| Clients | Summarize client: brief, history, open issues | Health review across clients; what's at risk this week |
| Prospects | Draft outreach or follow-up message | Pipeline triage, who needs follow-up today, enrich and log |
| Proposals | Introduction and scope from discovery notes; line items from text | Prospect → proposal draft → (confirm) send |
| Campaigns | Status summary for the client | Campaign health flags: overdue approvals, stalled deliverables |
| Tasks | Extract tasks from meeting notes or comments | Workload balancing; create tasks for everything due next week |
| Meetings | Prep brief, summarize notes | Prep pack pulling client, deliverables and invoices |
| Notes | Summarize, rewrite, turn into SOP | Search notes as context |
| Comments and chat | Summarize long thread | Not in v1 |
| Finance | Line items from free text, categorize an expense | Overdue chase list with drafted reminders (sending needs confirmation); month-end summary |
| Reports | Narrative summary of a report | Monthly client report; top content types need roadmap 05 analytics first |
| Documents | Later: answers over brand guidelines or briefs (needs embeddings and pgvector, a separate decision) | Fetch a document as context |
| Team, settings, billing | No | No |

## 6. Order of implementation

After the current epic: A → B → C → D → E → F → G, with E8's prototype tickets (#81–#83) running alongside C as design work.

**Dynamic before MCP? Yes, but only the vocabulary foundation.** An MCP tool's input schema becomes a public contract once an external client uses it. Launching with hardcoded categories and stages means every later change breaks clients or needs versioning. Agents should learn stable keys and vocabulary at runtime through `list_vocabularies` from day one.

**MCP first, then Epic 8.** Reasons:

1. **No dependency between them.** MCP is backend on the RPC and RLS layer hardened in E6; E8 is visual. Phases A–C stay in the same layer.
2. **MCP exposes the missing reads E8 needs.** `get_workspace_overview`, the rollups and the currency setting feed E8's redesigned dashboard.
3. **Quick AI belongs after E8,** so its buttons, inline suggestions and assistant panel are designed into the Attio-style UI, not retrofitted.
4. **MCP is the stated main goal,** and the part competitors can't copy from screenshots.
5. **Cost:** phase B's settings screens get restyled in E8. Keep them minimal (list editors like the job-roles screen).

The one case for UI first: if Attio-style custom fields and record views are E8's headline, design them together. Handled by a `prototype` of the record view in B and the full UI in D.

| Phase | Scope | Matt Pocock skills |
| --- | --- | --- |
| A · Rules into the database | Plan flags and limits enforced in the database (finance, reports, collections, campaign and proposal limits); prospect auto-advance, invoice editable fields and other JS-only rules into functions; settle the campaign review-token decision; workspace currency and locale. Decisions: ADR 0009 (2026-12-03); `get_workspace_overview` moved to C | `grilling` + `domain-modeling` (ADR: the database is the only rule-holder; clients are interchangeable) → `to-spec` → `to-tickets` → `tdd` (SQL tests) → `code-review` → `pr` |
| B · Dynamic vocabularies | Workspace lists with stable keys (finance, document and deliverable categories and types with fixed kind, industry, tier, prospect sources); prospect stages with anchors; custom fields; drift tests updated; minimal settings screens; task board columns optional | `grilling` + `domain-modeling` (glossary: Vocabulary, Custom field; ADR for dynamic vs fixed and anchors) → `codebase-design` (vocabulary module seam in `src/lib/domain` and `src/api`) → `prototype` (record view with custom fields) → `to-spec` → `to-tickets` → `tdd` → `code-review` → `pr` |
| C · MCP core | `get_workspace_overview` (moved from A); research current MCP auth spec and Supabase OAuth server; shared tool core (TypeScript, used by MCP and the AI); remote MCP server (Streamable HTTP; Supabase edge function as host); OAuth, scopes, audit table; read tools, then writes, then ⚠ outbound tools with confirmation; access tokens only if needed; plan-gated. Status 2026-12-07: research, ADR 0015, tool-core design and spec 1 (#327, tickets #328–#339) done; build next | `research` → `grilling` + `domain-modeling` (ADR on MCP auth and scopes) → `codebase-design` (tool-core interface) → `to-spec` → `to-tickets` → `tdd` → `writing-for-agents` (tool names and descriptions) → `wizard` (OAuth app, secrets, deploy, client setup) → `code-review` → `pr` |
| D · Epic 8 UI refactor | Brand tokens, sidebar and navigation, dashboard density (#81–#83); Attio-style record views with custom fields; accessibility; one skeleton per layout; room for AI affordances | `prototype` (required on E8 tickets by the map) → `grilling` → `to-spec` → `to-tickets` → `implement-spec` → `code-review` → `pr` |
| E · Quick AI | `ai` edge function, plan gate, usage meter, workspace opt-in; captions and rewrites, summaries, outreach and proposal drafts, line items | `grilling` (privacy: what client data reaches the model) → `prototype` (inline AI interaction) → `to-spec` → `to-tickets` → `tdd` (golden-output checks) → `code-review` → `pr` |
| F · In-app assistant | Assistant panel on the phase C tool core, using the user's session; confirmation UI for ⚠ tools | `grilling` → `prototype` → `to-spec` → `to-tickets` → `implement-spec` → `code-review` → `pr` |
| G · Insights AI | After roadmap 05 (platform analytics): top content types, campaign health scoring | `research` → same chain |

Use `diagnosing-bugs` inside any phase when something breaks.

## 7. MCP best practices

### Design

- **Tools follow intent, not tables:** `deliverables_send_for_client_approval`, never `update_post_versions`. One tool per workflow action, mirroring the ADR 0004 functions.
- **Small, namespaced catalog:** a prefix per module, a handful of tools each. Agents choose worse from 150 tools than from 40.
- **Ask for the vocabulary, don't hardcode enums in schemas.** Accept stable keys, validate on the server, return key and label.
- **Descriptions written for agents:** when to use the tool, preconditions ("Internal client: no client approval"), what it triggers ("emails the client").
- **Resources** for reference material (glossary, workflow, client brief); **prompts** for repeatable workflows.

### Safety

- **No business rules and no service role in the MCP server.** Everything goes through RLS and the database functions as the user; that is why phase A comes first.
- **Tool annotations** (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) on every tool. Outbound and destructive tools need confirmation: elicitation, or a two-step prepare and confirm.
- **Stored content is untrusted** (deliverable text, comments, client notes, prospect fields, documents): prompt injection. Mark it as data in output; never let a read result chain into an outbound action without the user confirming.
- **Idempotency keys** on create tools, so a retry doesn't make two invoices.
- **Least privilege:** scopes capped below the role, a separate finance scope, plan gate in the database, per-token rate limits.
- **Audit everything** and attribute it ("via Claude") in notifications and activity.
- **Follow the MCP authorization spec exactly:** audience-checked tokens, no token passthrough, PKCE, protected-resource metadata.
- **Never expose** the `admin` schema, workspace deletion, billing, team-membership changes, or tools that create public-link tokens.

### Output and errors

- **Structured output with an `outputSchema`,** compact, cursor pagination with sensible limits. Include IDs and deep links into the app.
- **Money always with a currency, dates with a timezone.**
- **Errors the agent can act on** (`isError` tool results, not protocol failures). Translate Postgres errors, such as the transition trigger's refusal or RLS denials, into "this Version is PENDING_APPROVAL; call X first".

### Operations

- **Stateless Streamable HTTP;** no server session state.
- **Same `EMAIL_MODE` safety locally;** develop against the local stack. Test with MCP Inspector and an eval set of real agency tasks run by an agent.
- **Version the tool surface:** deprecate, never silently rename. Add the tool catalog to `src/tests/docs/docDrift.test.js`.
- **One tool core, two transports** (MCP for external clients, a direct tool loop for the in-app assistant), so behaviour never differs.
