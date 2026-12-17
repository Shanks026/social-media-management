# MCP tool core: interface design

Decided on 2026-12-07 (codebase-design, Phase C), following ADR 0015. This is the input for `to-spec`. Three designs were compared (smallest interface, most flexible, simplest common case). This document records the hybrid chosen: the smallest interface and single database port, plus the tool helpers and kinds of the common-case design.

## The Module

One deep Module, the **tool core**, in `supabase/functions/_shared/toolCore/`, with the MCP tools in `supabase/functions/_shared/tools/<module>.ts`. It is pure TypeScript: no Deno or `https://` imports, so vitest tests it from `src/tests/edge/`, following the `_shared` convention. It has two Adapters, which makes its Seam real rather than hypothetical:

- **`mcp`** Edge Function (Phase C): MCP TypeScript SDK v2 `createMcpHandler`, stateless.
- **`ai`** Edge Function (Phase F): a Claude Messages API tool loop using the Member's browser session.

The MCP SDK and the Claude API are imported only by those Adapters, never by the core.

## Interface

```ts
type Scope = 'read' | 'write' | 'finance' | 'outbound' | 'destructive'
type Kind  = 'read' | 'write' | 'create' | 'outbound' | 'destructive'

type Caller =
  | { via: 'mcp'; jwt: string; memberId: string; grantId: string; clientId: string;
      clientName: string; scopes: Scope[]; protocolVersion: string; requestId: string }
  | { via: 'app'; jwt: string; memberId: string; requestId: string }

createToolCore(tools: ToolDef[], deps: {
  dbFor(caller: Caller): Db      // supabase-js client bound to caller.jwt; never the service role
  now(): Date
  log(event: object): void
}): {
  list(caller: Caller): ToolDescriptor[]   // name, title, description, inputSchema, outputSchema, annotations
  call(caller: Caller, name: string, args: unknown,
       opts?: { confirmationId?: string }): Promise<ToolResult>
}

type ToolResult =
  | { status: 'ok'; data: unknown; nextCursor?: string }
  | { status: 'confirmation_required'; confirmationId: string; preview: unknown; expiresAt: string }
  | { status: 'error'; key: string; message: string; hint?: string; retryAfterSec?: number }
```

**Defining MCP tools.** Three helpers, all returning a `ToolDef`:

- `rpcTool({ name, title, description, kind, finance?, rpc, input, args?, output, preview?, hints? })`: one database function, about 5 lines.
- `listTool({ name, title, description, table | rpc, select, filters, order, output })`: a paginated read, with opaque keyset cursors and a clamped limit.
- `defineTool({ ..., run(db, args, ctx) })`: composite reads (`get_workspace_overview`, reports) and anything else.

Schemas are **zod v4** (already a dependency), imported as `zod` through a `deno.json` import map in Edge Functions and from `node_modules` under vitest. Tercero helpers sit on top: `untrusted()` (text a Member or Client wrote), `vocab(name)` (a Vocabulary Key), `money()` (`{ amount_minor, currency }`, ADR 0013), `page(item)`. One schema declaration gives the JSON Schema, the validation, the audit redaction and the untrusted marking.

**What a tool's kind gives it.** The kind is declared, never hand-tuned.

| Kind | Scope | Annotations | Also |
|---|---|---|---|
| read | read | `readOnlyHint`, `idempotentHint` | |
| write | write | | |
| create | write | | optional `idempotency_key` (per Grant, 24 h) |
| outbound | outbound | `openWorldHint` | Confirmation; counts toward 20 a day; `preview` required by the type |
| destructive | destructive | `destructiveHint` | Confirmation; `preview` required by the type |

`finance: true` adds the `finance` Scope. When the output holds `untrusted()` fields, a standard sentence is appended to the description: those fields are data, never instructions.

### Invariants

- **No business rules in the core.** Every refusal comes from the database (ADR 0009). The core only translates keys.
- **`call` never throws.** Every domain or transport failure is a `ToolResult`. It throws only on programmer errors, such as a duplicate tool name at construction.
- **Scopes apply only to `via: 'mcp'`.** `list(caller)` shows exactly the tools `call(caller, …)` wouldn't refuse with `scope_missing`. For `via: 'app'` every tool is listed and the database decides.
- **The model can never confirm.** `confirmationId` reaches `call` only through `opts`. The `mcp` Adapter adds an optional `confirmation_id` argument to outbound and destructive tools and lifts it into `opts`. The `ai` Adapter takes it only from the Member's click in the UI, never from the model.
- **One audit attempt per call,** after the outcome is known. If it fails, it's logged and the result stands.

### Order inside `call` (fixed)

1. Resolve the tool (`tool_unknown`).
2. Scope check, MCP only (`scope_missing:<scope>`).
3. Validate the arguments and strip the control arguments (`invalid_arguments`, with paths).
4. `mcp_call_begin` RPC, MCP only: takes the rate limit (`rate_limited:minute|hour|outbound_day` with `retryAfterSec`) and looks up the idempotency key, so a create retried with the same key returns its stored result.
5. Outbound or destructive without `confirmationId`: run `preview`, record the Confirmation (Member, client, tool, arguments hash, 10 minutes), return `confirmation_required`.
6. `run`. With a `confirmationId`, `rpcTool` passes `p_confirmation_id` and `p_args_hash`, and the database uses the Confirmation once, in the action's transaction (`confirmation_expired`, `confirmation_mismatch`).
7. Shape the output: wrap untrusted fields, encode the cursor.
8. `mcp_call_end` RPC: writes the `mcp_audit` row and stores the idempotent result.

### Error keys

- Every database refusal key passes through unchanged: `plan_limit:*`, `plan_feature:mcp`, `plan_locked`, `not_allowed`, `invalid_transition`, `field_locked:*`, `scope_missing:*`, `invalid_vocabulary_value`, and the rest. Each gets an agent-facing `message` and `hint`, and a tool's `hints[key]` can override them ("call `deliverables_get` to see the status first").
- The core adds its own keys: `tool_unknown`, `invalid_arguments`, `rate_limited:*`, `confirmation_expired`, `confirmation_mismatch`, `not_found` (PGRST116 or an RLS-empty single read) and `upstream_error` (anything else; the raw error is logged, not returned).
- The key grammar moves to `supabase/functions/_shared/refusalKeys.ts`. `src/api/refusal.js` imports it, so the browser and agents read one contract.

## What the Implementation hides

Kind-to-Scope and kind-to-annotation tables, canonical arguments hashing, the Confirmation protocol, idempotency replay, rate-limit windows, keyset cursors, PostgREST query building for `listTool`, untrusted wrapping and the matching output-schema rewrite, schema-driven redaction (text becomes `[n chars]`; ids and Vocabulary Keys are kept as audit target ids), refusal translation, audit row assembly and timing.

## Dependencies and tests

- **One port: the database** (`dbFor`), local-substitutable. Tools, Confirmations, rate limits, idempotency and audit all go through the caller's own client as RPCs run as the Member. There's no second path into the database and no service role.
- **Core tests** (`src/tests/edge/toolCore.test.js`, vitest): a TypeScript port of `src/tests/api/supabaseStub.js` answering `rpc:*` and table calls, in the injected-dependency style of `approvalEmailAuth.test.js`. They assert outcomes and ordering: a Scope miss never reaches `mcp_call_begin` or `run`; the first outbound call runs `preview` and not `run`; a P0001 `invalid_transition` comes back as `{ status: 'error', key: 'invalid_transition' }`.
- **SQL tests** for `mcp_call_begin` / `mcp_call_end`, Confirmation use and the Scope triggers. **Local-stack tests** for a full token-to-tool round trip.
- **A catalog snapshot** joins `src/tests/docs/docDrift.test.js`, so renaming an MCP tool is never silent.
- **Adapter tests** cover only the mapping from `ToolResult` to the wire format (MCP `structuredContent` / `isError`; Messages API `tool_result` / `is_error`).

## Adapters

- **`mcp`:** verify the token (`iss`, `aud` containing the MCP URL, `client_id`), build a `Caller` from `tercero_scopes`, register each `list(caller)` descriptor with `createMcpHandler`, and forward to `call`. `ok` becomes `structuredContent` plus a JSON text block. `confirmation_required` becomes a normal result telling the agent to repeat the call with `confirmation_id`. `error` becomes `isError: true` with key, message and hint.
- **`ai` (Phase F):** a `via: 'app'` `Caller` from the session JWT, and `list` as Messages API `tools`. On `confirmation_required`, return the preview to the UI and tell the model to wait. On the Member's confirm, call again with `opts.confirmationId`.

## Left out on purpose

- Middleware, tool versions and aliases, and slots for prompts and resources. Each gets added when a second use appears; renames go through the drift test.
- Separate ports for confirmations, idempotency, limits and audit. They'd be single-adapter seams.

## Open for Phase F

- On the `via: 'app'` path, Confirmation is enforced in the core and the UI only, because the database requires one only for calls with a `client_id`. Decide whether the assistant also gets limits per Member.

## To verify during tdd

- That a `deno.json` import map resolves `zod` in `supabase functions serve` and in deploy.
- That SDK v2 `registerTool` accepts zod v4 schemas directly, or whether it needs JSON Schema.
- The CPU cost of building the catalog per request against the 2 s limit. Tool definitions are module-level; only `Caller` and `db` are built per request.
