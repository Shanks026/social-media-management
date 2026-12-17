# CLAUDE.md

**Tercero** is a React 19 + Supabase SPA for social media agency management: clients, deliverables, campaigns, tasks, finance, proposals, chat. Client-side only (no SSR), plain JavaScript (no TypeScript), `@` aliases `./src`.

The architecture map is `.claude/CLAUDE.md` (auto-loaded). Conventions are in `.claude/rules/`, decisions in `docs/adr/`, domain language in `GLOSSARY.md`, feature history in `documentation/features/`.

## Commands

```bash
npx supabase start    # Local Supabase stack (Docker); first run applies migrations + seed
npm run env:local     # Write .env.development.local from the running stack (git-ignored)
npm run dev           # Vite dev server against the LOCAL stack only (refuses a non-local URL)
npm run dev:prod      # Dev server against PRODUCTION, the only sanctioned way to do that
npx supabase db reset # Rebuild the local DB from migrations + supabase/seed.sql
npm run build         # Production build
npm run lint          # ESLint
npm test              # Vitest once; tests live in src/tests/, one file: npx vitest run src/tests/<dir>/<file>
npm run test:sql      # SQL tests in supabase/tests/ against the local stack; one: npm run test:sql -- <name>
```

GitHub Actions (`.github/workflows/checks.yml`) runs lint, Vitest and the SQL tests (on a stack rebuilt from migrations and seed) on every pull request and push to `main`. A machine without Docker can't run the local stack: write the migrations and SQL tests there, and let the pull request's checks verify them before merging.

`.env` holds production values (`build`, `dev:prod`); `.env.development.local` overrides it for `npm run dev`. Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL` (base URL for invite links).

Local sign-ins, password `tercero-local`, seeded by `supabase/seed.sql`: `delivered+owner@resend.dev`, `delivered+admin@resend.dev`, `delivered+member@resend.dev`. Local auth emails land in Mailpit (http://127.0.0.1:54324); edge-function email follows `EMAIL_MODE=redirect` from `config.toml`. Studio: http://127.0.0.1:54323.

## What bites

- **Workspace, not user.** Every team member shares the owner's UID as `workspaceUserId`. Scope every DB query with `workspaceUserId` from `useAuth()` or `resolveWorkspace()`, never `user.id`. SQL policies use `get_my_agency_user_id()`. (ADR 0001)
- **`created_by` is the real caller.** Set it to `auth.uid()` (`(await supabase.auth.getUser()).data.user.id` in a mutation function). It differs from `workspaceUserId` for invited members.
- **API layer split.** Components call hooks and functions from `src/api/`; they never import `supabase`, `useQuery` or `useMutation` (lint enforces it). Reads are `useXxx()` hooks, mutations are plain `createXxx` / `updateXxx` functions wrapped by a `useApiMutation` hook that owns invalidation. Rules: `.claude/rules/api-conventions.md`. (ADR 0007)
- **Two gates.** Plan flags come from `useSubscription()`; role capabilities come from `usePermissions()`. Use the one that matches the reason for the gate.
- **Statuses move through database functions.** Never write a status from `src/api`. `.claude/rules/post-versioning.md`. (ADR 0004)

## Workflow

The `mattpocock-skills` plugin drives non-trivial work, in this order: `grilling` with `domain-modeling` (settle the design, update `GLOSSARY.md` and ADRs) → `to-spec` → `to-tickets` → `implement-spec` or `tdd` → `code-review` → PR. Epic map and decisions: GitHub issue 69.

When a change moves, renames or deletes code that `CLAUDE.md`, `.claude/CLAUDE.md`, a rule or a project skill names, update those docs in the same commit. `src/tests/docs/docDrift.test.js` fails when a named path, a route or an edge function drifts.

## Agent skills

- **Issue tracker:** GitHub Issues (Shanks026/social-media-management) through the `gh` CLI. `docs/agents/issue-tracker.md`.
- **Triage labels:** needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. `docs/agents/triage-labels.md`.
- **Domain docs:** one root `GLOSSARY.md` plus `docs/adr/`. `docs/agents/domain.md`.
- **Project skills:** `empty-states`, `feature-gating` (in `.claude/skills/`).

<!-- claude-reflect: learned rules (saved from the band; edit freely) -->
## Learned rules
- Use Attio as the design and UI/UX reference and inspiration for this project.
- Use the installed /mattpocock-skills commands such as to-spec and to-tickets instead of writing specs and tickets by hand.
- Treat Tercero's INR plan prices as provisional and plan to switch billing to USD once features are finalized and rolled out.
<!-- end claude-reflect -->
