---
status: accepted
---

# The database holds every business rule; clients are interchangeable

Every business rule is enforced in Postgres: by RLS, a trigger, a CHECK or a function. The browser may mirror a rule to disable a button or explain why, but it is never the only place a rule lives. This extends ADR 0004 (Deliverable statuses) and ADR 0008 (the server resolves workspace and caller) to the whole product. It was decided on 2026-12-03 as phase A of the MCP plan (`documentation/mcp-ai-analysis-2026-12.md`), because an MCP server, an in-app assistant or a script calls PostgREST and RPCs with the user's JWT and skips React entirely. Anything checked only in `useSubscription()` or a component becomes optional the day a second client exists. Rules that only shape a screen (filters such as `TERMINAL_STATUSES` and `WEEK_STATUSES`, sort orders, which form fields are greyed out) stay in JS.

## Considered options

- **Every write through a function**, as ADR 0004 does for Deliverables. Rejected as the default: it rewrites most of `src/api` for tables whose rules a trigger expresses well.
- **Plain writes plus triggers only.** Rejected as the only tool: some actions change several rows and must be atomic (a Proposal sent and its Prospect advanced).
- **Chosen: a mix.** Plain table writes stay, with triggers or CHECKs for their rules. A function is added only when a write spans several rows or tables, or when its actor rule needs one entry point (status moves).

## Consequences

- **Every Role capability holds in the database.** Each capability in `resolveCapabilities()` is paired with the policy or function that enforces it, and a SQL test checks the pairs. Campaign writes were the gap found (RLS checked only the workspace).
- **Plan flags that gate data are enforced in the database:** `finance_subscriptions`, `finance_recurring_invoices`, `documents_collections` and `reports` (the Reports page reads only; campaign analytics stays on every plan), like `chat` already is. Flags that only change rendering (`calendar_export`, `finance_accrual`, the branding flags) stay in the browser.
- **A downgrade keeps data and refuses new use.** Rows over a limit stay; new creates and restores are refused until the workspace is under it. Recurring invoices and recurring expenses stop generating and can't be created or edited without their flag; collections stay readable and documents can leave them, but none can be created or filled.
- **Plan limits are enforced by BEFORE INSERT triggers** on the pattern of `check_client_limit`: Proposals and Campaigns join Clients, each counting rows that aren't ARCHIVED, and restoring an archived row is checked too. The Campaign limit becomes an `agency_plan.campaigns_limit` column instead of a hardcoded 8; the unused `agency_plan.campaigns` boolean goes. Ignite's Proposal limit is 10, per the Plan matrix: the default changes, and Ignite workspaces still on the old default of 5 move to 10.
- **Seats are checked when an invite is created and again in `join_team`** (active Members only; open invites don't count).
- **Storage is checked on upload** to every workspace bucket: an upload that would pass `max_storage_bytes` is refused, and deleting is always allowed. Nothing enforced it before.
- **A Locked workspace can't write.** The database decides when a workspace is Locked, with today's timing (a trial one grace day after `trial_ends_at`, a paid Plan three grace days after `subscription_ends_at`, or `is_active = false`), and the browser reads that answer instead of computing it. A Locked workspace can still read and export, sign in, change passwords, mark notifications read, ask to renew and schedule deletion; everything else, chat and comments included, is refused. Its public links refuse decisions. Background jobs that create data (recurring invoice drafts) pause; jobs that maintain it (OVERDUE marking, the deletion sweep) run.
- **Proposal statuses move only through functions**, as Deliverable statuses do: a trigger refuses raw `status` writes. Owner/Admin send (DRAFT or CHANGES_REQUESTED → SENT, advancing the Prospect in the same transaction) and archive (any status but ARCHIVED; one-way). The Client marks VIEWED and decides (SENT or VIEWED → ACCEPTED, DECLINED or CHANGES_REQUESTED) through the link. The agency never records a decision itself, and a Draft is deleted, not archived.
- **Invoice fields fixed after sending** (client, issue date, line items; everything once Paid or Void) are enforced by a trigger; `editableFields` stays as the form's mirror.
- **Only an Owner or Admin can create or read a Campaign review link**, matching single Deliverable links (PR #196). A Member could otherwise approve as the Client.
- **Refusals carry a stable key.** A refused rule raises SQLSTATE `P0001` with a machine-readable key as the message and readable text in the detail, so the app shows a toast and MCP returns a tool error without parsing English. The keys: `plan_limit:<clients|proposals|campaigns|seats|storage>`, `plan_feature:<flag>`, `plan_locked`, `not_allowed`, `invalid_transition` (from and to in the detail) and `field_locked:<field>`. Existing refusals (the ADR 0004 trigger, `check_client_limit`) move to these keys.
- **The workspace locale formats numbers and money only;** dates keep their format.
- **Rollout is three specs, in order:** (1) plan enforcement: refusal keys, Locked workspace, plan flags, limits and downgrades; (2) rules: the Role capability audit, Campaign review links, Proposal statuses, invoice fields; (3) workspace currency and locale.
