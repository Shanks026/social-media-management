# MCP server for Tercero: authorization, hosting, scopes and tokens

Researched 2026-12-07 for the Phase C grilling. Sources are primary unless marked. "Read today" means the page was fetched on 2026-12-07. Most of these pages carry no date of their own.

## Summary

The current MCP revision is **2026-07-28**. It makes the protocol stateless: no `initialize`, no `Mcp-Session-Id`, no GET stream. It **deprecates Dynamic Client Registration** in favour of Client ID Metadata Documents (CIMD), and keeps the rest of the resource-server duties: Protected Resource Metadata (RFC 9728), audience-bound tokens and no token passthrough.

Not every client is on 2026-07-28 yet:

- **Claude.ai and Desktop** follow the auth specs up to 2025-11-25. They use CIMD when the authorization server advertises it, otherwise DCR, or a static header credential.
- **Claude Code** speaks 2026-07-28.
- **ChatGPT** prefers CIMD, wants `resource` copied into `aud`, and per its developer guide asks for confirmation on every tool not marked `readOnlyHint`.

**Supabase's OAuth 2.1 server** is still in public beta (live since 2025-11-26). Its capabilities:

- authorization code + PKCE, refresh tokens, a consent screen the app hosts, DCR (a toggle), and manual or admin-API clients;
- tokens signed with the project's keys and validated through JWKS;
- **no custom scopes** and **no CIMD** (neither appears in its docs; I didn't check its live discovery document);
- it validates the `resource` parameter but **does not put it into `aud`**. Access tokens carry `aud: "authenticated"` plus a `client_id` claim that RLS can read.

Supabase's own MCP template on Edge Functions validates the token with JWKS and passes it to PostgREST, so RLS runs as the user. Its stated limits:

- the official TypeScript SDK v2, stateless;
- 256 MB memory, 2 s CPU, a 150 s idle timeout, and 150 s / 400 s wall clock (Free / paid).

That flow works with Tercero's ADR 0008/0009 model today. It departs from the MCP spec's strict audience rule unless a Custom Access Token Hook rewrites `aud`.

On personal access tokens:

- first-party servers (GitHub, Stripe, Linear, Supabase) accept a static `Authorization: Bearer` token;
- minting a Supabase user JWT for one means importing a private signing key you generated and holding it in the server.

---

## 1. MCP authorization spec, and what the clients actually do

### 1.1 Spec revision and what changed

- `specification/latest` resolves to **2026-07-28** ([authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog), read today). The previous revision was 2025-11-25.
- **Changes since 2025-11-25** ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)):
  - **Transport and state.** Protocol sessions and `Mcp-Session-Id` are removed. The `initialize` handshake is removed: every request carries `_meta` protocolVersion and clientCapabilities. Servers MUST implement `server/discover`. The GET stream is replaced by `subscriptions/listen`.
  - **Server-to-client requests.** Elicitation, sampling and roots move into "Multi Round-Trip Requests": the server returns an `InputRequiredResult` and the client retries with `inputResponses`.
  - **Required headers.** `Mcp-Method` and `Mcp-Name` are now REQUIRED.
  - **Authorization.** Authorization servers SHOULD send RFC 9207 `iss` in the authorization response. **DCR is deprecated** (PR #2858), with a 12-month minimum window. DCR clients MUST send `application_type`.
  - **Deprecated features.** Roots, Sampling and Logging.

### 1.2 What a protected MCP server must implement (2026-07-28)

Sources: [authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [AS discovery](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/authorization-server-discovery), [client registration](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration), [security considerations](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/security-considerations).

| Topic | Requirement |
|---|---|
| Base | OAuth 2.1 (draft-ietf-oauth-v2-1-13). Authorization is OPTIONAL overall. HTTP servers that use it SHOULD conform. |
| Protected Resource Metadata | The server **MUST** implement RFC 9728, with at least one entry in `authorization_servers`. It is advertised through `WWW-Authenticate: Bearer resource_metadata="…"` on a 401, **or** at `/.well-known/oauth-protected-resource[/path]`. Clients MUST support both. |
| AS metadata | The AS MUST offer RFC 8414 or OIDC Discovery. Clients try `/.well-known/oauth-authorization-server/<path>`, then `openid-configuration` with path insertion, then path appending. `issuer` MUST equal the issuer used to build the URL. |
| Client registration | The client priority is pre-registered, then **CIMD** (if the AS advertises `client_id_metadata_document_supported: true`), then DCR, then asking the user. CIMD is SHOULD and DCR is MAY (deprecated). |
| PKCE | Clients MUST use PKCE with S256 and MUST refuse to proceed if `code_challenge_methods_supported` is absent from AS metadata. |
| Resource indicators | Clients **MUST** send `resource` (the server's canonical URI) on both the authorization and token requests (RFC 8707). |
| Audience | Servers **MUST** validate that tokens "were issued specifically for them as the intended audience" and "MUST reject tokens that do not include them in the audience claim or otherwise verify that they are the intended recipient". |
| Passthrough | "MCP servers MUST NOT accept or transit any other tokens." If the server calls an upstream API, "the access token used at the upstream API is a separate token … MUST NOT pass through the token it received". |
| Scopes | The server SHOULD send `scope=` in the 401 challenge. Otherwise clients request PRM `scopes_supported`, which is meant as the *minimal* set. |
| Step-up | On missing scope the server SHOULD return 403 with `error="insufficient_scope"`, `scope=` (every scope the operation needs, in one challenge) and `resource_metadata`. Clients re-authorize with the union of scopes. Servers MUST honour scope hierarchies. |
| Refresh | The AS MUST rotate refresh tokens for public clients. Servers SHOULD NOT list `offline_access`. |
| Errors | 401 for a missing or invalid token, 403 for scope, 400 for malformed requests. |

### 1.3 What the clients require

**Claude.ai, Desktop, mobile, Cowork and Claude Code** ([claude.com/docs/connectors/building/authentication](https://claude.com/docs/connectors/building/authentication), [building overview](https://claude.com/docs/connectors/building/index.md), read today):

- **Spec revisions.** Claude "follows the 2025-03-26, 2025-06-18, and 2025-11-25 authorization specifications". 2026-07-28 is not listed for the hosted apps.
- **Transport.** Streamable HTTP, plus legacy HTTP+SSE.
- **Auth types:**
  - `oauth_dcr` and `oauth_cimd`, both by default;
  - `oauth_anthropic_creds`, a confidential client you enter in the directory portal;
  - `static_headers` (an API key or bearer token in `authorization`, `x-api-key` or `x-auth-token`) for custom connectors on every plan. On Team and Enterprise one value is shared by the whole organization, so "Don't use it to identify the user";
  - `none`.
- **CIMD vs DCR.** Claude uses CIMD only if AS metadata advertises both `client_id_metadata_document_supported: true` **and** `"none"` in `token_endpoint_auth_methods_supported`. Otherwise it falls back to DCR. DCR "register[s] a new client on every fresh connection".
- **Static client.** A custom connector can take a client ID and an optional secret in its dialog.
- **Callbacks.** `https://claude.ai/api/mcp/auth_callback` for the hosted apps. Claude Code uses a loopback `http://localhost:<any port>/callback` and `127.0.0.1`, and needs a **port-agnostic** match. Claude Code uses its own CIMD ([metadata](https://claude.ai/oauth/claude-code-client-metadata)).
- **Server behaviour:**
  - a 401 is required, and `WWW-Authenticate` on a 200 is ignored;
  - only the first `authorization_servers` entry is used;
  - PRM `resource` must equal the URL the user entered exactly;
  - the AS must be reachable from `160.79.104.0/21`;
  - discovery, registration and token endpoints have 10 s to answer, refresh 30 s;
  - `/token` must accept form-urlencoded bodies;
  - on an invalid refresh, return `invalid_grant`.
- **Annotations.** Directory review requires a `title` and `readOnlyHint` or `destructiveHint` on every tool. "Read-only tools can run without per-call confirmation, and destructive tools can require it", depending on user and organization settings ([review criteria](https://claude.com/docs/connectors/building/review-criteria.md)).
- **Unsupported in the hosted apps.** Resource subscriptions and sampling ([building overview](https://claude.com/docs/connectors/building/index.md)).
- **Limits.** Tool results up to about 150k characters and 240 s per call on claude.ai. Claude Code allows 25k tokens by default.

**Claude Code** ([code.claude.com/docs/en/mcp](https://code.claude.com/docs/en/mcp), read today):

- `claude mcp add --transport http <name> <url> [--header "Authorization: Bearer …"]`. With an `Authorization` header set, it does not fall back to OAuth.
- It discovers CIMD automatically. `--client-id`, `--client-secret` and `--callback-port` cover pre-registered clients.
- It declares elicitation `{form, url}` on 2026-07-28 connections.
- `idempotentHint` and `readOnlyHint` allow one automatic retry after a dropped connection. `readOnlyHint` tools run in parallel.
- `_meta["anthropic/requiresUserInteraction"]: true` forces a permission prompt on every call, even in auto or bypass modes.

**ChatGPT** ([Apps SDK auth](https://developers.openai.com/apps-sdk/build/auth), [developer mode](https://developers.openai.com/api/docs/guides/developer-mode); neither page is dated):

- **Registration.** It "prioritizes CIMD when it is available". It also supports DCR (once per server connection) and predefined clients.
- **Callbacks.** `https://chatgpt.com/connector_platform_oauth_redirect` if the AS supports RFC 9207 `iss`, otherwise `https://chatgpt.com/connector/oauth/{callback_id}`.
- **Audience.** S256 PKCE is required. It sends `resource` and wants the AS to "copy `resource` into the token, usually as `aud`".
- **Per-tool auth.** It supports per-tool `securitySchemes`.
- **No static keys.** It does **not** support "custom API keys", client credentials, and similar.
- **Transports.** "SSE and streaming HTTP".
- **Confirmation.** "Write actions by default require confirmation". It "respect[s] the `readOnlyHint`", and tools without it are treated as writes. *Lower confidence:* community reports say the hint is sometimes ignored ([forum](https://community.openai.com/t/mcp-annotations-being-ignored/1369672), secondary).

## 2. Supabase Auth as an OAuth 2.1 server

| Question | Finding |
|---|---|
| Status | "OAuth 2.1 server is in beta and available on all Supabase plans" ([getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started), read today). Announced 2025-08-19 with "GA: Q4 2025"; public beta live 2025-11-26 ([discussion #38022](https://github.com/orgs/supabase/discussions/38022)). I found no GA announcement. |
| Flows | Authorization code with PKCE, which is mandatory (`S256` or `plain`), and refresh tokens, which "may be rotated". The code lasts 10 min and is single-use. The access token defaults to 3600 s ([OAuth flows](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows)). |
| Consent screen | **The app hosts it.** Site URL plus `authorization_url_path` (e.g. `/oauth/consent`). Supabase redirects there with `authorization_id`, and the app calls `supabase.auth.oauth.getAuthorizationDetails / approveAuthorization / denyAuthorization`. The user must be signed in. `revokeGrant(clientId)` revokes ([OAuth flows](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows)). |
| Scopes | `openid`, `email`, `profile`, `phone` only. "Custom scopes are not currently supported" ([OAuth flows](https://supabase.com/docs/guides/auth/oauth-server/oauth-flows)). On 2026-03-08 a maintainer wrote that granular scopes are "on the roadmap … can't provide an ETA" ([#38022](https://github.com/orgs/supabase/discussions/38022)). Scopes control only OIDC claims, not data access ([token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)). |
| Client registration | Dashboard (Authentication → OAuth Apps, public or confidential), `supabase.auth.admin.oauth.createClient(...)` or `POST /auth/v1/admin/oauth/clients`, and DCR through `allow_dynamic_registration`. Redirect URIs need "Exact matches only - No wildcards or patterns" ([getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started)). |
| CIMD | Not mentioned in any Supabase OAuth page or in #38022 (read today). Treat it as unsupported until the live discovery document says otherwise. |
| `resource` (RFC 8707) | The authorize endpoint parses and validates `resource` (absolute, no fragment or query), and the token endpoint checks it matches the code ([authorize.go](https://github.com/supabase/auth/blob/master/internal/api/oauthserver/authorize.go), [handlers.go L356-358](https://github.com/supabase/auth/blob/master/internal/api/oauthserver/handlers.go), master read today). |
| Token format | A Supabase JWT with `sub`, `role: authenticated`, `aud: "authenticated"`, `client_id`, `session_id`, `aal`, `amr` and `iss` (`https://<ref>.supabase.co/auth/v1`) ([token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)). In source, the access token's audience is `jwt.ClaimStrings{params.User.Aud}`, and `client_id` and `scope` (granted OIDC scopes) are set for OAuth sessions ([tokens/service.go ~L700-731](https://github.com/supabase/auth/blob/master/internal/tokens/service.go)). **`resource` does not become `aud`.** |
| Audience override | A Custom Access Token Hook runs for every issuance, receives `client_id`, and can set `aud` per client (e.g. `"https://api.myapp.com"`). For OAuth flows, `authentication_method` is `oauth_provider/authorization_code` ([token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)). |
| Signing | HS256 by default. Asymmetric keys (RS256 or ES256) are recommended, and **required** for `openid` ID tokens ([getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started)). `withSupabase` rejects HS256 tokens ([BYO MCP](https://supabase.com/docs/guides/ai-tools/byo-mcp)). |
| Discovery | `/.well-known/oauth-authorization-server/auth/v1`, `/auth/v1/.well-known/openid-configuration`, JWKS `/auth/v1/.well-known/jwks.json`, `/auth/v1/oauth/authorize`, `/auth/v1/oauth/token`. A custom domain is not reflected in discovery (user report on #38022, 2026-01-24, "discuss internally" on 2026-02-17). |
| Passing to PostgREST and RLS | Yes. Supabase's own pattern: "`withSupabase({ auth: 'user' })` verifies the token and provides a client scoped to that user", and the MCP server "will send access tokens issued by Supabase Auth, like any other OAuth client" ([MCP auth](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)). RLS sees `auth.uid()` as normal. |
| OAuth vs browser in RLS | `auth.jwt() ->> 'client_id'` is NULL for direct sessions and set for OAuth tokens. Restrictive policies per client are shown ([token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)). |
| Local dev | Supported with CLI ≥ 2.54.11: `[auth.oauth_server] enabled / authorization_url_path / allow_dynamic_registration`. External clients need a tunnel plus `jwt_issuer` ([getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started)). |
| Cost | No separate charge. OAuth users count as MAU. |

**PostgREST and a rewritten `aud`:**

- If `jwt-aud` is unset (the default), PostgREST accepts any `aud`. If it is set, it requires that audience to be present, and an array is searched element by element ([PostgREST auth](https://docs.postgrest.org/en/stable/references/auth.html)).
- I could not confirm whether Supabase's hosted PostgREST sets `jwt-aud`.
- So a hook-issued `aud: ["authenticated", "https://mcp.tercero…"]` should pass either way. **Unverified: test locally.**
- The hook must still return `aud` and `exp` ([hook docs](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook), via search result).

## 3. Streamable HTTP on a Supabase Edge Function

**The spec (2026-07-28)** ([streamable-http](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)):

- One endpoint, POST only. Each request is answered with JSON or a request-scoped SSE stream, and the client must accept both.
- No sessions and no resumability.
- MUST validate `Origin` (403 if invalid).
- MUST require `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name`, and check them against the body (400 `HeaderMismatch` -32020).
- Older traffic: answer GET or DELETE with 405 and ignore `Mcp-Session-Id`.
- Servers that want 2025-era clients implement that revision's behaviour too. That matters, because the hosted Claude apps are on 2025-11-25.

**Edge Function limits** ([limits](https://supabase.com/docs/guides/functions/limits), read today):

- 256 MB memory, **2 s CPU** (async I/O excluded);
- wall clock 150 s on Free and 400 s on Pro+;
- **request idle timeout 150 s** (504 after);
- bundle 20 MB from the CLI.
- SSE from Edge Functions is a documented pattern (`ReadableStream` with `text/event-stream`, [AI models guide](https://supabase.com/docs/guides/functions/ai-models)).
- Claude's 240 s tool timeout is longer than the 150 s idle timeout, so long tools must stream or finish quickly.

**The official TypeScript SDK:**

- v2 is "the stable release line, implementing the 2026-07-28 MCP spec", released 2026-07-27. v1 (`@modelcontextprotocol/sdk`) gets fixes for six months or more. Packages are `@modelcontextprotocol/server` and `/client`, and it runs on Deno ([repo README](https://github.com/modelcontextprotocol/typescript-sdk)).
- `createMcpHandler(factory)` is a web-standard handler that builds one `McpServer` per request, so it is stateless. "The handler serves 2025-era clients statelessly from the same factory by default."
- `authInfo` passes through: verify the bearer token first, then `handler.fetch(request, { authInfo })` ([docs/serving/http.md](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/serving/http.md)).
- `requireBearerAuth` exists in `packages/server/src/server/middleware/bearerAuth.ts`.

**Supabase's template** ([Deploy MCP servers](https://supabase.com/docs/guides/ai-tools/byo-mcp), read today):

- Uses `npm:@modelcontextprotocol/server@^2.0.0` with `createMcpHandler`, a fresh server per request, and no sampling.
- Composes `pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], …)` from `@supabase/server` and `@supabase/middleware`.
- Needs `verify_jwt = false` for the function, OAuth server on, and DCR on.
- PRM is served at `<endpoint>/oauth-protected-resource`, and the 401 carries `resource_metadata`.
- On a custom domain, set `authorizationServer` explicitly.

**`@supabase/server`** ([README](https://github.com/supabase/server), [docs/mcp.md](https://github.com/supabase/server/blob/main/docs/mcp.md)):

- `withSupabase` validates against `SUPABASE_JWKS` or `SUPABASE_JWKS_URL`.
- `audience` and `issuer` options pin `aud` and `iss`. The README notes Supabase sets `aud` to `authenticated`.
- `withOAuthProtectedResource({ resourceServer, authorizationServer })` emits `resource`, `authorization_servers` and `bearer_methods_supported`, with **no `scopes_supported` option**.
- The docs say nothing about RFC 8707.

**mcp-lite** ([Supabase example](https://supabase.com/docs/guides/functions/examples/mcp-server-mcp-lite)):

- A zero-dependency fetch-based framework (Fiberplane GitHub org), routed with Hono, deployed with `--no-verify-jwt`.
- The page points to `@supabase/server` for production auth. Supabase's main template now uses the official SDK.

## 4. Scopes, annotations, confirmation, audit

**Tool annotations** ([schema.ts 2026-07-28](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2026-07-28/schema.ts), lines ~1900-1958):

- "all properties in `ToolAnnotations` are **hints**", not to be trusted from untrusted servers;
- `readOnlyHint` defaults to false;
- `destructiveHint` defaults to **true** and is meaningful only when not read-only;
- `idempotentHint` defaults to false;
- `openWorldHint` defaults to **true**.

The tools page says there SHOULD be a human able to deny invocations, and clients SHOULD "Prompt for user confirmation on sensitive operations". `tools/list` "MAY vary by the authorization presented … only the tools the caller's granted scopes permit". Business errors go back as `isError: true` results ([tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)).

**Elicitation:**

- 2026-07-28 keeps form and URL modes but delivers them through MRTR (`InputRequiredResult`), and removes `notifications/elicitation/complete` ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)).
- Claude Code supports form and URL. The hosted Claude docs don't list elicitation as supported; they exclude "advanced or draft capabilities".
- So elicitation can't be the only confirmation path for claude.ai. **Unverified** whether claude.ai renders form elicitation.

**How clients treat hints:**

- Claude may skip confirmation for read-only tools and ask for destructive ones, subject to settings.
- ChatGPT confirms everything not marked `readOnlyHint`.
- Claude Code's `requiresUserInteraction` forces a prompt (§1.3).

**First-party servers:**

| Server | Read/write split | Confirmation | Static token |
|---|---|---|---|
| GitHub ([README](https://github.com/github/github-mcp-server)) | `--read-only` ("write tools are skipped"), `--toolsets`, per-tool "OAuth Challenge Scopes" | not documented | PAT as `Authorization: Bearer` |
| Linear ([docs](https://linear.app/docs/mcp)) | `/mcp/readonly` endpoint, a "read-only access" choice on the consent screen, a `read` scope | not documented | OAuth token or API key as Bearer |
| Stripe ([docs](https://docs.stripe.com/mcp)) | `stripe_api_read` vs `stripe_api_write`; per-environment permissions on the consent screen | **Server-side "Human confirmation"**: the user approves in the Dashboard at a URL, the agent retries with an approval token, which expires after 24 h. "Confirmation depends on the action, not only the tool name." | "agent API keys" as Bearer. Full-access and non-agent keys are refused from 2027-01-11. Refresh tokens expire 14 days after the grant. Sessions can be revoked by the user and an admin. Admins can toggle MCP per team. |
| Supabase MCP ([docs](https://supabase.com/docs/guides/getting-started/mcp)) | `read_only=true` (a read-only Postgres user), `project_ref`, `features=` | not documented | PAT as Bearer for CI. OAuth with DCR by default. |

Not researched: Atlassian, Notion, Sentry and Cloudflare. I made no claims about them.

**Audit fields** (my synthesis, not from a spec). The spec says clients SHOULD "Log tool usage for audit purposes" and servers MUST rate-limit. Stripe offers "MCP tool call logs in Workbench" ([docs](https://docs.stripe.com/mcp)). A useful row:

- `created_at`, the user (`sub`), the workspace, `client_id` (OAuth client or PAT id) and the client name from `clientInfo`;
- the tool, the protocol version, an arguments digest or a redacted copy, the target record ids;
- the outcome (`ok`, `tool_error`, `refused:<key>`, `denied_scope`), duration and request id.

## 5. Personal access tokens as a fallback

- **Common pattern.** GitHub, Stripe, Linear and Supabase all accept a static token in `Authorization: Bearer` (§4 table). Claude custom connectors support this (`static_headers`). Claude Code takes `--header`. **ChatGPT does not** support custom API keys ([Apps SDK auth](https://developers.openai.com/apps-sdk/build/auth)).
- **MCP spec tension.** A server-issued PAT isn't a token from the AS. The spec's "MUST only accept tokens … issued by the MCP server's authorization server" is written for OAuth. Static credentials are outside the spec's flow. The Claude docs treat them as a separate auth type.
- **Minting a Supabase user JWT** ([signing keys](https://supabase.com/docs/guides/auth/signing-keys), read today):
  - **Possible only with a key you hold.** You can "import a private key or shared secret you already have" (JWK, `kid` must match). Generate one with `supabase gen signing-key --algorithm ES256`.
  - **Supabase's own keys stay inside.** "Once you've moved to using the JWT signing keys feature extracting of the private key … is not possible". Only the legacy secret is extractable, and it is "No longer recommended".
  - **What the minted token needs.** `role` and `exp`, sent as a Bearer token to the Data API, plus a publishable or secret key in `apikey`.
  - **Consequence.** The MCP host then holds a key that can mint a token for **any** user or role. That is service-role-equivalent power.
- **No official "sign in as user" API.** I found no admin endpoint that issues an access token for a user. `auth.admin.generateLink` creates magic-link and OTP material "to be sent via a custom email provider" ([reference](https://supabase.com/docs/reference/javascript/auth-admin-generatelink)). Exchanging that server-side for a session is a workaround, not a documented PAT mechanism. *Lower confidence.* It also makes a real Auth session for each exchange.
- **Alternative that needs no key** (inference): treat the PAT as a long-lived OAuth refresh-style grant. The user runs the OAuth flow once from a "create token" page as a confidential Tercero-owned client, and the server keeps the refresh token encrypted. This conflicts with the rotation rule for public clients only. Untested.

---

## What this means for Tercero

**Checking `documentation/mcp-ai-analysis-2026-12.md` §2 and §7 against the facts:**

| Proposal | Verdict |
|---|---|
| Supabase OAuth 2.1 server as AS, Tercero consent screen | **Feasible.** The consent route is ours (`/oauth/consent` in the SPA, through `supabase.auth.oauth.*`). It is still **beta** with no GA date. |
| PKCE, PRM, DCR | PKCE and PRM: yes (`withOAuthProtectedResource`). DCR: yes, but **deprecated in 2026-07-28**. Supabase lacks CIMD, so Claude and ChatGPT will use DCR, which means many registered clients. |
| "User JWT with the MCP server as audience" | **Not out of the box.** `aud` is `authenticated` and `resource` is not mapped. It needs a Custom Access Token Hook setting `aud` (array incl. `authenticated`) for OAuth issuances. Supabase's own template skips this. |
| "Calls PostgREST and RPCs with that JWT; no passthrough" | Strictly, forwarding the inbound token to PostgREST is passthrough under the spec ("MUST NOT pass through the token it received"). The argument for it: PostgREST is the same resource family under the same AS, and Supabase documents exactly this. Decide and record it in an ADR. |
| No service role | Holds for OAuth. A PAT-to-JWT swap breaks it in spirit (it needs an imported signing key). |
| Scopes `read/write/finance/outbound/destructive` capped at role | **Supabase can't issue custom scopes.** They must be Tercero's own: chosen on our consent screen, stored per (user, client_id), and added to the token by the hook as a custom claim, or looked up by the MCP server from `client_id`. RLS never sees OAuth scopes unless we put them in a claim. |
| MCP as a plan feature enforced in DB | Feasible: `client_id IS NOT NULL` identifies OAuth calls in RLS, triggers or functions (§2), so `refuse_without_plan_feature('mcp')`-style checks can key on it. |
| `mcp_audit` (user, client, tool, outcome) | Fine. Extend with workspace, args digest, refusal key, duration, protocol version (§4). Written by the server as the user (INVOKER insert) or by DB functions reading `client_id`. |
| PAT fallback via hashed `mcp_tokens` swapped for a short-lived JWT | Works only by **importing our own signing key** and holding it in the function. ChatGPT won't use PATs anyway; Claude and Claude Code will. High blast radius. |
| Stateless Streamable HTTP | Matches 2026-07-28, the SDK v2 default and the Supabase template. The SDK also serves 2025-era clients statelessly, which the hosted Claude apps need. |
| Annotations, plus confirmation for outbound and destructive | Annotations are required for the Claude directory and drive ChatGPT and Claude prompts, but they are hints. Elicitation is not dependable on claude.ai. A **server-side two-step** (prepare, then confirm with a token, like Stripe) is the only confirmation every client honours. |

**Recommended path the facts imply:**

1. **Host.** An Edge Function with SDK v2 `createMcpHandler`, `withOAuthProtectedResource` plus JWKS verification, per-request `supabase` client, no service role.
2. **AS.** Supabase OAuth server, with the consent page in the SPA and DCR on. A Custom Access Token Hook that, for `oauth_provider/authorization_code`:
   - adds `aud` = [`authenticated`, the MCP URL];
   - adds a `tercero_scopes` claim from a grants table written by the consent page.
3. **Server checks.** The MCP server checks `iss`, `aud` ∋ MCP URL and the scopes per tool (403 `insufficient_scope`). The DB keeps every rule (ADR 0009). Outbound and destructive tools use a prepare/confirm token.
4. **PATs.** Defer.

**Risks:**

- Supabase OAuth is beta. No CIMD, no custom scopes, custom domains are not reflected in discovery, `resource` is not bound to `aud`.
- DCR-client sprawl, and DCR's deprecation.
- Claude Code's any-port loopback against Supabase's exact-match redirects. It should work through per-session DCR registration, but that is untested.
- Edge limits: 2 s CPU and a 150 s idle timeout.
- The hosted Claude apps are on 2025-11-25 while the SDK and Claude Code are on 2026-07-28, so test both eras.
- Prompt injection from stored content: annotations are untrusted hints.

### Open decisions for the Phase C grilling

1. **Authorization server.** Supabase OAuth server (beta) vs our own AS (e.g. an OAuth library in an Edge Function) vs a third-party IdP. What GA or feature gaps would make us switch?
2. **Registration.** DCR only (what Supabase offers) vs waiting for CIMD vs pre-registered static clients (Anthropic-held credentials for a directory listing, a static client for ChatGPT). Cleanup policy for DCR clients?
3. **Audience.** Accept `aud=authenticated` and validate `iss` + `client_id`, as Supabase's template does, or require the hook to add the MCP URL to `aud`? Record the "forward to PostgREST" passthrough judgement in an ADR.
4. **Scope set and enforcement.** Which scopes? Stored where (grant table per user × client)? Carried how (hook claim vs server lookup)? Enforced where: MCP server only, or also in SQL through a claim? How is "capped at role" computed?
5. **What OAuth callers may never do.** Restrictive RLS or `client_id IS NOT NULL` refusals for billing, team, workspace deletion and public-link creation, as defence in depth.
6. **Confirmation.** Server-side prepare/confirm tokens vs elicitation vs relying on client prompts and annotations. Which tools count as outbound and destructive?
7. **Audit.** Table shape and writer (server insert vs DB function), retention, "via Claude" attribution in notifications through the `client_id` claim.
8. **PAT fallback.** Yes or no. If yes: import a signing key (blast radius, rotation), a refresh-token-backed "token" flow, or wait?
9. **Plan gate.** A new `mcp` flag enforced in the DB keyed on `client_id`, and its behaviour on downgrade and Locked (`plan_locked` already applies to writes).
10. **Host.** Edge Function (2 s CPU, 150 s idle) vs a long-running host. Custom domain for the MCP URL (discovery issue)?
11. **Protocol eras.** Support 2025-11-25 (hosted Claude) and 2026-07-28 from one handler. Who tests which client?
12. **Directory listing.** Custom connector only, or submit to the Claude directory (annotations, test account) and ChatGPT?

**Settled in discussion with the Owner (2026-12-07), to confirm in the ADR:**

- **No CLI and no local (stdio) package.** The server is remote: clients connect by URL (Claude connectors, `claude mcp add --transport http`, ChatGPT developer mode), as GitHub, Linear, Stripe and Supabase do. Static tokens stay a later fallback for scripts.
- **TypeScript, not Python.** Edge Functions run Deno/TypeScript only. The tool core is shared with the in-app assistant and reuses `src/lib/domain`, and the official TypeScript SDK v2 implements 2026-07-28 first.

## Checked on the local stack (2026-12-07)

CLI 3.5.0, auth (GoTrue) v2.197.0, with `[auth.oauth_server] enabled = true, allow_dynamic_registration = true` set for the test only and reverted afterwards. The probe ran a full flow: DCR, authorize, consent as the seeded Owner, code exchange with PKCE and `resource`, then PostgREST.

**Discovery document** (`/auth/v1/.well-known/oauth-authorization-server`, identical at `/auth/v1/.well-known/openid-configuration`):

- It advertises `registration_endpoint` (`/auth/v1/oauth/clients/register`), `code_challenge_methods_supported: ["S256","plain"]`, `token_endpoint_auth_methods_supported: ["client_secret_basic","client_secret_post","none"]`, `grant_types_supported: ["authorization_code","refresh_token"]`, `scopes_supported: ["openid","profile","email","phone","offline_access"]`, and `jwks_uri`.
- **No `client_id_metadata_document_supported`**, so Claude and ChatGPT will use DCR.
- **No `authorization_response_iss_parameter_supported`**, so ChatGPT will use its per-connector callback URL.
- The RFC 8414 path-insertion URLs (`/.well-known/oauth-authorization-server/auth/v1`, `/.well-known/openid-configuration/auth/v1`) return 404 locally. Only the path-appended form answers. MCP clients try path-appending last, so discovery should still succeed. Hosted Supabase documents the path-insertion URL; this is a local-only difference to recheck on hosted.
- The local JWKS holds one ES256 key, and OAuth access tokens are ES256-signed.

**Token claims** from the OAuth flow:

- `aud: "authenticated"`, even though `resource` was sent on authorize and token. Confirmed: `resource` is validated but not bound to `aud`.
- `client_id` and `scope: "openid email"` are present, and `amr[0].method` is `oauth_provider/authorization_code`.
- The browser session token has none of these, so RLS and functions can tell the two apart.

**PostgREST and the audience:**

- The OAuth token read `clients` as the Owner (RLS applied).
- Tokens with `aud` set to `authenticated`, to `["authenticated", <mcp url>]`, or to the MCP URL alone were all accepted. Local PostgREST has no `PGRST_JWT_AUD`, so it does not check `aud`.
- Hosted is still unconfirmed. A hook that keeps `authenticated` in the `aud` array is safe either way.

**Loopback redirects under DCR:**

- Supabase matches redirect URIs exactly, port included. A client registered with `http://localhost:33418/callback` was refused (`invalid redirect_uri`) for `http://localhost:40999/callback` and for `http://127.0.0.1:33418/callback`.
- So Claude Code works only if it registers a fresh client with the port it is about to use, or is pinned with `--callback-port`. Re-authorising on a new port with a cached registration would fail. Claude Code's exact behaviour is still to test end to end.

## Could not verify

- Whether hosted PostgREST sets `jwt-aud`. Local doesn't, and keeping `authenticated` in the array makes it moot.
- Whether hosted Supabase answers the path-insertion discovery URL; local returns 404.
- Whether claude.ai renders form elicitation. Whether ChatGPT reliably honours `readOnlyHint`.
- Whether Claude Code re-registers through DCR when its callback port changes (see the loopback findings above).
- Whether a standby (not active) imported signing key can mint tokens Supabase accepts.
- Atlassian, Notion, Sentry and Cloudflare MCP auth and scopes (not researched).
- No dates on the Claude connector docs, the OpenAI Apps SDK docs or most Supabase guides. All were read on 2026-12-07 and may change.
