# Architecture

ServiceTitan MCP is a TypeScript MCP server that exposes documented ServiceTitan operations and composite analytics through stdio, Streamable HTTP, and a legacy SSE entrypoint.

## Runtime flow

```text
loadConfig -> prepareMcpDeployment
              ├── shared ServiceTitanClient -> pinned routes -> ServiceTitan API
              ├── selected tool catalog -> reusable schemas and annotations
              └── createServer() per session
                  ├── McpServer + transport
                  └── ToolRegistry -> execution limits, handlers, result store
```

`src/server.ts` prepares a deployment for one company. Sessions share a client and a filtered catalog. The registry reuses validators by catalog entry, then binds callbacks and allocates result storage for each new session. Closing a session clears its handles. Embedders can use `createMcpServer` to prepare a deployment and create one server in a single call.

## Transports

- `src/index.ts` serves MCP over stdio.
- `src/streamable-http.ts` serves the current remote protocol at `POST`, `GET`, and `DELETE /mcp`. `GET /health` is an unauthenticated process-status endpoint. `/sse` returns `410 Gone` with migration guidance.
- `src/sse.ts` retains the legacy `GET /sse` and `POST /messages` transport for existing clients. It supports one active stream. A reconnect opens a fresh MCP server and invalidates the previous message address.

`src/http-server.ts` and `src/http-policy.ts` enforce the same request checks for both transports. They validate the host and origin, handle preflight and health requests, then require `ST_MCP_API_KEY` before dispatch. The shared JSON reader limits both declared and streamed bodies to 1 MiB. `ST_MCP_CLIENT_ID` identifies the authenticated shared credential for `ST_ALLOWED_CALLERS`. Streamable HTTP caps active sessions with `ST_MAX_SESSIONS` and reaps idle sessions.

## Configuration

`src/config.ts` validates environment configuration. Required ServiceTitan values are `ST_CLIENT_ID`, `ST_CLIENT_SECRET`, `ST_APP_KEY`, and `ST_TENANT_ID`.

The main optional controls are:

- `ST_ENVIRONMENT`: `integration` by default; `production` is explicit.
- `ST_READONLY`: `true` by default. Mutation tools are omitted from discovery while enabled.
- `ST_EXPERIMENTAL_WRITES`: `false` by default. Mutation adapters require this and `ST_READONLY=false`; they are outside stable v3 support.
- `ST_CONFIRM_WRITES`: requires `_confirmed: true` for visible write tools when enabled.
- `ST_TOOL_PROFILE`: `full`, `crm`, `dispatch`, or `analytics`.
- `ST_TOOLS` and `ST_DOMAINS`: explicit tool and domain selection.
- `ST_REPORT_BINDINGS`: company-specific logical report bindings for intelligence tools.
- `ST_TIMEZONE`: tenant timezone used for date boundaries and rendered timestamps.
- `ST_MAX_RESPONSE_CHARS`: response budget before results move to bounded result storage.
- `ST_MAX_CONCURRENT_TOOLS` and `ST_TOOL_TIMEOUT_MS`: server execution limits.
- `ST_MAX_SESSIONS`, `ST_CORS_ORIGIN`, `ST_ALLOWED_CALLERS`, and `ST_MCP_CLIENT_ID`: remote access controls.

`PORT` or `ST_MCP_PORT` selects the HTTP listen port; `ST_MCP_API_KEY` is required by the HTTP entrypoints.

## ServiceTitan client

`src/client.ts` uses OAuth 2.0 client credentials with the matching integration or production auth and API hosts. It resolves the operation and normalizes query parameters once per logical request. Tokens are cached with an expiry buffer. `src/shared-requests.ts` lets simultaneous callers share token acquisition or report execution. Each caller can leave independently. The last caller to leave cancels any remaining upstream work.

`src/request-limits.ts` owns a bounded FIFO queue, an eight-request concurrency limit by default, and separate cooldowns for authentication and resource requests. `src/api-error.ts` converts failures to sanitized API errors.

The client performs a single controlled refresh after a 401 and a single retry after a 429, honoring `Retry-After` within the configured retry-delay budget. Cancellation, timeouts, queue failures, trace identifiers, retryability, and uncertain mutation outcomes are represented by sanitized `ServiceTitanApiError` metadata. Completed requests can be observed through `onRequestComplete` without exposing credentials or response bodies.

Sent mutations with an uncertain outcome return `outcomeUnknown: true` and `retryable: false`; callers must verify the upstream result before another attempt. The MCP error envelope preserves these flags even at its minimum size budget. The exact pinned `ReportCategoryReports_GetData` POST is classified as a read, using its official operation identity and path rather than caller metadata. Report errors retain API metadata when the executor adds page context. These classifications do not add automatic timeout or 5xx retries.

## Pinned API contracts and routing

The pinned OpenAPI archive and hashes live in `docs/contracts/`. Contract tooling retains the generated operations and routes. During the build, `src/contracts/runtime-operations.ts` selects the fields needed for routing, readiness, and request validation. This keeps response schemas and parameter documentation out of the server bundle.

`src/contracts/operations.ts` indexes operations by identity and groups compiled route patterns by resource. For a short path, `resolve-route.ts` chooses the most specific owning module before checking the HTTP method. This prevents a verb mismatch on a literal path from silently selecting a different module's parameterized route. Unqualified categories belong to Pricebook. Marketing must specify its module.

Resolution validates both method and final path and fails closed for unknown or ambiguous operations. Explicit module-qualified paths are also checked against the pinned contracts. `src/contracts/request-schema.ts` converts official request JSON Schema into Zod schemas for operation-bound mutation bodies. `src/contracts/unsupported-tools.ts` records legacy tool names without an operation in the pinned public documents; the registry does not expose them.

The contract check verifies registered export operations against the pinned snapshot and their resolved requests using a synthetic adapter. It checks the other domains through the existing inventory during the export pilot. Run `npm run contracts:generate` only after deliberately replacing the pinned inputs, then run `npm run contracts:check`.

## Domains and registration

`src/domains/loader.ts` loads 15 domain modules explicitly. For a single request, `registerApiTool` in `src/api-tool.ts` infers input types from the schema and handles the standard result and error envelopes. Composite operations and tools with custom output register their own handlers. `src/tool-mutations.ts` isolates confirmation checks and auditing. The registry sets mutation context only for authorized handler execution.

The tool catalog applies unsupported-operation exclusion, readonly mode, experimental-write opt-in, profiles, explicit tool selection, and domain filters before transport startup. MCP registration, readiness, and startup tool counts use the resulting selection. Readonly discovery contains 261 ServiceTitan-facing read tools backed by pinned API contracts plus three built-in system tools. This 264-tool surface is eligible for stable `readonly-v1` support subject to each company's scopes/modules and readiness/report validation, with a separate runtime/configuration per company. Live checks sampled representative reads. The 194 mutation adapters require both `ST_READONLY=false` and `ST_EXPERIMENTAL_WRITES=true` and remain experimental. For enabled mutations, deletes require `confirm: true`. Writes can require `_confirmed: true`. Confirmation is an accidental-action safeguard and does not replace transport authorization.

Each session limits concurrent tool calls and gives every call its own deadline. During HTTP shutdown, clients can still retrieve stored results while an admitted call holds the last slot.

After a write or delete handler executes, the registry makes one best-effort audit attempt with sensitive values redacted. Audit-entry construction and sink calls have a separate failure boundary: synchronous exceptions and rejected promises leave the original result intact, and pending audit promises are not awaited. Failures trigger a fixed diagnostic without customer data or exception text; errors from that diagnostic sink are also contained. Audit delivery through custom sinks is not guaranteed. MCP annotations derive from the operation classification; `readOnlyHint` cannot be overridden.

The built-in logger also sanitizes diagnostic messages and nested data at the final stderr sink, using common credential/contact patterns and the secrets explicitly supplied by its runtime. Serialization failures use a sanitized fallback. This does not anonymize arbitrary business output or replace access controls on client transcripts and log storage.

## Responses and large results

`src/result-delivery.ts` formats tool results and errors as equivalent text and `structuredContent`. A large result becomes a session-owned handle only if the complete serialized payload can be stored and the handle fits the response budget. Each session retains at most four results and 4,000,000 bytes for up to five minutes. `st_result_read` accounts for JSON escaping and preserves Unicode boundaries while returning the original text. Expiry, eviction, and session close release the stored text.

For completed mutations, `RESPONSE_TOO_LARGE` and `INVALID_RESPONSE` describe a delivery failure: their error object includes `mutationCompleted: true` and `retryable: false`, even at the minimum response budget. Stored mutation results carry the same flags beside their retrieval handle. The registry sets mutation context only around the authorized handler, after confirmations. A private weak reference map tracks delivery failures for audit classification; an upstream or custom error code cannot establish successful execution. Expired handles never advise replaying the original mutation.

Domain adapters otherwise preserve the ServiceTitan response contract. Pagination helpers remove undefined values before serialization.

## Intelligence and caching

The intelligence domain combines reporting and reference endpoints into ten business-facing tools. Each logical report key has a configured default category and report ID that `ST_REPORT_BINDINGS` can override for a company. Readiness fetches those selected report definitions and validates their fields and parameters without executing report data; it does not discover replacement report IDs automatically.

- `src/pagination.ts` follows ordinary list pages in order up to the caller's limit. `src/cache.ts` caches complete reference datasets by client. `src/reference-data.ts` builds ID indexes, search terms, and sorted lookup summaries on demand. They expire with the dataset.
- Within `src/domains/intelligence/`, `report-contracts.ts` defines logical reports and validates their bindings. `report-executor.ts` schedules requests by client, category, and physical report ID. Identical executions share work. Distinct requests to the same report observe the same cooldown, including between pages.
- `report-pages.ts` checks page continuity and field names, then decodes rows in the order declared on each page. Only complete executions enter the report cache. `result-cache.ts` separately caches complete inline answers, excluding errors, warnings, and session handles.
- `calendar.ts` uses tenant-local days for age, date ranges, and weekday counts. `src/timezone.ts` bounds the set of reusable formatters. `technician-scorecards.ts` aggregates report rows by technician before ranking.

`st_health_check` verifies authentication and a representative tenant read. After authentication, `st_readiness_check` runs module probes followed by optional report-definition checks. Each phase runs at most four independent reads concurrently and returns results in plan order. Neither tool certifies write scopes, live mutations, or business-metric parity.
