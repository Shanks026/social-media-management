# Workspace Vocabularies with fixed Anchors

The category lists agencies differ on become Vocabularies each workspace edits, while anything code branches on stays fixed or is pinned to an Anchor (phase B of `documentation/mcp-ai-analysis-2026-12.md`, grilled 2026-12-06). A list becomes a Vocabulary only when agencies really differ on it and either no code branches on the value or the branch can be pinned to a fixed meaning. We chose this because an MCP tool's inputs become a public contract once an outside client uses them: launching on hardcoded categories would mean breaking clients or versioning every later change, while making statuses or roles dynamic would break the workflow, RLS and the rules the database enforces (ADR 0004, ADR 0009).

## Decisions

- **One shared table for every Vocabulary**, one row per Vocabulary value: workspace, Vocabulary, Key, Label, colour, Anchor, position, archived. Records store the Key as text; a trigger checks the Key exists in the workspace's Vocabulary. Note tags, Job titles and Document collections keep their own tables: they are not category lists.
- **Keys are lowercase snake_case and never change** (`ad_spend`, `monthly_retainer`). Today's stored display strings are rewritten once by migration. Labels are renamed freely.
- **Archive, never delete, a value in use.** An archived value leaves the pickers but still shows on old records. An unused value can be deleted. A System value (one Tercero depends on, such as the Internal industry, the Other finance category or a system Stage) can't be archived; the Internal industry and tier can't be renamed either.
- **Anchors keep behaviour predictable.** The database CHECK stays on the Anchor column, not on the Key:
  - Finance categories: income or expense, in one Vocabulary; invoices pick from income.
  - Stages: open, proposal, won or lost, for reporting and convert-to-client.
- **Deliverable types carry no Anchor.** Whether a Deliverable is social, and so which approval path it takes (Scheduled → Published, or Approved → Delivered), is decided by whether it has platforms, as `schedule_deliverable` and `approve_deliverable` already check. The type is a label. (Corrected 2026-12-06 while writing the Vocabularies spec: the grilling assumed the type decided the path.)
- **Prospect Stages keep five system Stages** — Proposal sent, Changes requested, Proposal accepted, Won, Lost — because Proposal functions move a Prospect to each of them. They can be renamed, not archived, and keep their relative order; an agency's own Stages sit around them and take their Anchor from where they sit. "Never move a Prospect backwards" compares the workspace's own positions.
- **Owner and Admin edit Vocabularies and define Custom fields;** Members read them. Vocabularies are on every Plan; Custom fields are a Velocity-and-up plan flag enforced in the database.
- **Defaults are seeded at signup** and backfilled for existing workspaces.

## Prospect Stages

Settled in the grilling for spec (b), 2026-12-06.

- **Stages are the `prospect_stage` Vocabulary, and the column is renamed.** `prospects.status` becomes `prospects.stage`, holding lowercase Keys (`new`, `proposal_sent`) like every Vocabulary. This replaces ADR 0006's UPPER_SNAKE for Prospects: a Stage is no longer a fixed status, and the glossary avoids "Prospect status". The rename happens before MCP makes the column a public contract.
- **Four sections, in a fixed order:** Open, In proposal, Won, Lost. The system Stages keep their order (Proposal sent → Changes requested → Proposal accepted → Won → Lost). An agency's own Stage is added to Open (before Proposal sent) or In proposal (between Proposal sent and Won) and takes that section's Anchor, `open` or `proposal`, for good. It can only be reordered within its section. Won and Lost stay last, with no agency Stages after them. The database refuses a reorder that breaks this (`not_allowed`).
- **Proposal moves work by position.** Sending a Proposal moves a Prospect in an open Stage or in Changes requested to Proposal sent. A requested change moves it to Changes requested, and an acceptance to Proposal accepted, only if it sits before that Stage. A decline moves it to Lost unless it is already Won or Lost. A Prospect further along stays put.
- **The database records every Stage change** in the Prospect's activity, whether manual or automatic, so no client can skip the history. People may still move a Prospect to any active Stage, backwards and to Won or Lost included.
- **A new Prospect starts in the first active open Stage.** The column has no default (column defaults must be System values, and no open Stage is one), and a workspace can't archive its last active open Stage.
- **Convert to Client** is offered for a Prospect in a won Stage that has no Client yet. Counts on the Prospects page go by Anchor (Open, In proposal, Won), not by named Stages.

## Custom fields

Clients, Prospects and Deliverables get Custom fields: definitions per workspace and record type, values in one jsonb column per record checked by a trigger. Types: text, long text, number, money (in the Workspace currency), date, checkbox, URL, single select, multi select. Select options are Vocabulary values under the same rules. No field is required. Filling a value follows the record's own write rule (Client writes are Owner/Admin). Custom fields show in detail views and as optional columns of the list tables, never on public links (widened 2026-12-06 by the spec #317 prototype: the agency adds a column from the table, as in a spreadsheet). A field with stored values is archived, not deleted. We rejected runtime tables and an entity-attribute-value table: both would break RLS, the drift and RLS-performance tests, the query-key factories and stable MCP schemas.

## Stays fixed

Statuses (Deliverable, Proposal, Campaign, invoice, transaction: workflow and financial meaning), Platforms (icons, colours, future auto-publishing code), Outreach channels (icons, future WhatsApp), Engagement type (a glossary term Retainer billing depends on), Roles (the security model) and Task priority (sorting and urgency). Payment terms and custom Task board columns wait until after the MCP core.

## Considered options

- **A table per Vocabulary**, like note tags: rejected for one shared table, so there is one API module, one settings editor, one drift test and one way for MCP to list Vocabularies.
- **A uuid foreign key on records** instead of the Key: rejected because it rewrites every existing row and gives MCP clients and reports meaningless ids, for a guarantee the trigger already gives.
- **Four broad Stage Anchors driving the Proposal moves:** rejected because it loses the difference between Changes requested and Proposal accepted.
