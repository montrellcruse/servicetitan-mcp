# Stable read-only validation

## 4.2.0 release validation

Use the [acceptance record](v3-acceptance.json) for the release fingerprint, Node 22 and 24 package checks, and the scope of production reads. The archive hashes identify the candidates tested before adding the final evidence. The fingerprint excludes only the acceptance record among the release evidence files.

The live check covers one company’s module access and report definitions. Synthetic tests cover identifiers, unavailable metrics and deadlines. This is not a live comparison of dashboard totals, a write test or a certification for a second company.

## 4.1.0 release validation

The [acceptance record](v3-acceptance.json) identifies the 4.1.0 source,
installed package checks and production read scope. The package includes
that record, so the tested archive hashes precede the final evidence update.
The source fingerprint covers the code, package metadata and this guide.
It excludes the acceptance record itself.

The read checks cover one company. They don't establish dashboard parity,
access to every endpoint, write support or compatibility with other companies.

## Pre-release read validation, December 13, 2026

The follow-up to `a20e25b` keeps the package at 4.0.0 for development.
Publishing requires an unused version and a new, authorized read-only
production check on the final release source. No tenant calls or writes
were made for this candidate.

Local checks on macOS arm64 used Node 22.23.5 and 24.22.3. Each clean
install passed type checking, lint, the pinned contracts, 766 tests in 55
files with coverage, 29 built wire tests, nine discovery configurations,
two packaging tests and five benchmark harness tests. The Docker test
inspected a synthetic build context, not an image. Both npm audits reported
zero findings. The JavaScript and declarations matched across runtimes,
and regenerating the 458-tool catalog produced no diff.

The built MCP rejected a synthetic page with one invoice and a declared
count of two. Retrying the same request fetched both invoices and returned
the expected total without waiting for cache expiry. When the page size
changed from one to two with no total count, the snapshot rejected the
partial sum of $400. A corrected retry returned $600, and the next read
used that verified result.

The campaign fixture rejected repeated lead calls and counted two distinct
calls on one job. Raw JSON fixtures kept adjacent 64-bit IDs separate in
invoice totals, campaign attribution and stale estimates. On each runtime,
500 large IDs survived parsing and 1,740 simulated changes in declared
or observed page size were rejected. If a server omits both the total
and the page size, a missing row that leaves no detectable change in row
counts or IDs cannot be verified from the response alone.

Additional synthetic
checks per runtime accepted 500 complete lists and rejected 1,000
contradictory totals. Local day boundaries matched the first and last
millisecond of all 365 days of 2026 in 12 time zones. A restricted client
with one active slot and one waiting slot completed four module reads and
18 report definition reads without false readiness failures.

Fresh tarball installs passed the import, strict TypeScript consumer,
five discovery profiles and CLI stdio checks. The archive hashes in the
[acceptance record](v3-acceptance.json) identify the tested packages before
the evidence update, not a published artifact. The runtime refactor results
below describe the earlier build; do not treat its timings as a new
performance comparison.

## Pre-release runtime refactor, December 13, 2026

The working tree retains the 4.0.0 package version and the `readonly-v1`
support boundary. This is a local evaluation on macOS arm64. No tenant
credentials, live reads, writes, image builds, remote CI jobs or publication
were part of this evaluation. A new authorized read-only production check
on the final release source remains pending.

| Check | Node 22.20.0 | Node 24.22.3 |
| --- | ---: | ---: |
| Clean install, lint, types and build | Passed | Passed |
| npm audit findings after lockfile updates | 0 | 0 |
| Unit tests with coverage | 723 in 55 files | 723 in 55 files |
| Built transport and CLI tests | 29 | 29 |
| Packaging tests, including Docker context | 2 | 2 |
| Discovery configurations | 9 | 9 |
| Simulated client load and fault scenarios | 10 + 9 | 10 + 9 |

The pinned inventory covers 580 official operations, 210 request bodies,
474 handler associations and 27 unsupported tools. The export check captured
44 registered requests and verified five exclusions. Discovery retained 264
read-only tools and 458 tools with experimental mutations enabled. Regenerating
`TOOLS.md` produced the same bytes as `ee04b00`.

As a separate local check, synthetic inputs compared the original and
refactored implementations on 22,932 path and method combinations, 2,832
direct handler calls across 472 API adapters, 512 technician scorecard cases
and 512 labor cases per runtime. Those samples matched, including simulated
failures and partial reports. The fixtures do not cover every possible
input. Dedicated regressions cover invalid reference IDs, inconsistent
pagination, concurrent cancellation, response limits and SSE reconnection.
Additional local checks reassembled 2,000 randomized Unicode payloads from
8,439 chunks per runtime and verified the wire budget for each chunk. A
day-by-day reference calculation agreed with the optimized calendar functions
for 4,000 date ranges across ten time zones.

See [runtime measurements](../BENCHMARKS.md) for the comparison methodology.
The [acceptance record](v3-acceptance.json) keeps earlier production evidence
under `publishedReleaseLiveProduction`.

## 4.0.0 release evidence

The production checks for the published 4.0.0 package were representative and read-only against one company. They don't certify write operations, independent-company compatibility, or dashboard parity. The sections below describe earlier builds.

## Production read corrections

The production audit exposed incorrect scorecard top-N ordering, timezone shifts on provider calendar invoice dates, and conflation of call counts with booking credit. The follow-up ranks the full scorecard before applying its limit, preserves invoice calendar dates, and separates assessed inbound leads from canonically matched job bookings. Completed-job counts remain unavailable in the selected technician reports. Tests cover scoped activity filters, duplicate call IDs, missing booking links, and the distinction between provider calendar days and real instants.

The only intended input-schema addition is the optional accounting invoice list `activeState` filter. Other discovery schemas, profile memberships, and read/write annotations remain pinned. The production acceptance record identifies the candidate and the scope actually rechecked. It does not certify dashboard parity, Claude's interactive UI, or tenant-specific CRM and scheduling permissions.

## Architecture integration candidate for #32

The PR #38 candidate passed the following local checks on darwin-arm64. Both runtimes built the JavaScript and public declarations and exercised the wire and installed package interfaces.

| Node | Tests | Built wire | Packaging | Installed profiles | Synthetic client scenarios |
| --- | --- | --- | --- | --- | --- |
| v22.20.0 | 660 across 48 files | 26 | 2 | 5 | 10 load, 9 fault |
| v24.22.1 | 660 across 48 files | 26 | 2 | 5 | 10 load, 9 fault |

Lint, pinned contract verification, v3 discovery compatibility, and synthetic analytics checks passed. Export verification covered 44 registered operations and five documented exclusions. The report fixtures verify that malformed hours and invoice amounts don't enter the cache, invalid pay preserves valid hours, and a null technician ID leaves other rows usable. Readiness tests cover the estimates feed and reports required by tools added to an embedded server. HTTP wire tests distinguish a clean drain from a deadline that interrupts work, even after the client disconnects. The packed consumer exercised package imports and stdio with synthetic inputs.

The acceptance record identifies the tested source by fingerprint. Earlier dependency-security evidence is recorded separately under `maintenanceRefresh` and below. [Acceptance record](v3-acceptance.json)

The first production check of the merged PR exposed a Report 166 response with all three hour fields null on some rows. The follow-up accepts those rows as having no recorded hours, preserves pay if the report supplies it, and still rejects partially missing or malformed hour values. The acceptance record distinguishes the original run from the follow-up and records each against its tested source.

## November 15, 2026 dependency-security continuity refresh (unpublished)

Based on current GitHub main, this candidate patches runtime lockfile resolutions:
Hono 4.13.13 to 4.13.18, @hono/node-server 2.1.0 to 2.1.8 and follow-redirects 1.16.1
to 1.16.3. The patched Hono release includes follow-up security repairs beyond the
original advisory floor 4.13.16. Application source, MCP SDK, API contracts,
readonly-v1 and package version 3.0.2 are unchanged.

Development-only minimatch security is repaired with supported ESLint 10.15.0 /
config-array 0.23.6 and an override scoped to typescript-estree's minimatch 11.0.5.
The v11 release genuinely removes AST/makeRe/regexp/internal helpers and changes
some advanced glob semantics; compatibility is not assumed merely from version
numbers. The installed estree consumer uses only the retained
minimatch(path,pattern,{dot:true}) function. A public parser project-service test
passes on both old 10.2.6 and patched 11.0.5: top-level configuration and dotfiles
receive type information, while a nested out-of-project file is denied. Supported
Node 22/24 remain covered; removal of Node 18 support does not narrow this package's
Node>=22 contract. The override is not a blanket replacement for other consumers.

Clean scripts-disabled installations on darwin-arm64 Node 22.23.5 and 24.22.1 each
pass dependency-tree validation, zero-finding full npm audits, contracts, types,
lint, 604 coverage tests in 45 files, 18 actual built-wire tests, nine discovery
profiles and two packaging fixtures. Docker CLI context exclusion uses a fake
local engine, not a real image build. Fresh deterministic analytics checks and
ten client-load / nine fault scenarios pass per runtime. These fixtures do not
contact ServiceTitan and are not a production-capacity or stable-percentile claim.

Fresh actual npm archives are compared file-by-file with the built candidate and
installed in isolated consumers on both Node majors. Imports, Node ambient types,
public declarations, five profile/safeguard checks and installed CLI stdio execution
pass with zero upstream calls and zero consumer audits. Discovery membership,
validation/output schemas and annotations match the unchanged fixture; no fresh
full-prose identity claim is made. Generated JavaScript files match the preserved
runtime-only candidate digest, but patched dependency implementations differ.

This is the established local dependency-compatibility continuity procedure, not
fresh production acceptance. Business handlers/routes/contract snapshots and
confirmation/authentication policy are unchanged; fresh transport, correctness,
load/fault and package checks support carrying forward the explicitly historical
bounded read-only production evidence. Earlier protocol-v2 comparison,
retained-memory and production latency measurements were not rerun. Integration
writes and second-company certification remain scoped out. No version bump,
remote Linux CI, push/PR/merge, publication, deployment, credential or tenant change is
included. Release acceptance is rebound to these source bytes only after local
verification; gate implementation, requirements and discovery fixture are unchanged.

## October 25, 2026 compatibility-preserving Zod security repair

Zod is pinned to 4.6.6. Application schemas use the local v3-compatible facade,
which rejects arrays above an existing max or exact-length bound before parsing
their elements. The bundled legacy parser needs this explicit backport; importing
`zod/v3` alone leaves the vulnerable traversal intact. SDK protocol schemas use
the patched native v4 implementation. No installed dependency source is patched.

Fresh clean local matrices on Node 22.23.3 and 24.22.1, with npm 11.19.1, pass
contracts, typecheck, lint, 602 coverage tests in 44 files, 18 built-wire tests,
all nine discovery profiles, two packaging tests, package dry runs and full
zero-finding dependency audits. Nineteen schema regressions cover size-chain
cloning, synchronous/asynchronous parsing, nested records/unions, generated
official schemas, ordinary errors and valid controls. Three added built-process
tests exercise the actual journal-entry array inputs over stdio, HTTP and SSE.
Oversized inputs visit zero child validators and remain bounded to one size
issue per failing branch. Both complete SDK discovery captures exactly match
the preserved pre-migration output for all 458 tools, including descriptions.
The pinned discovery fixture is unchanged.

Fresh focused synthetic protocol checks also pass on both runtimes: 32 samples,
one repetition, three-second soak and 24 steady scenarios each. Row/amount,
overload, recovery, session-churn and controlled-upstream assertions pass. The
historical v2.6.4 comparison has its own locked installation; dependencies are
not shared with the candidate. These are bounded fixture measurements, with no
production-capacity or percentile-stability claim. Final packed-consumer results
and release-policy checks are recorded separately in the acceptance record.

The business handlers, routes, official contract snapshot, tool membership,
confirmation/authentication policy and support policy are unchanged. Existing
source edits outside the facade are mechanical import routing. Accepted array
sizes delegate to the same legacy validator; the new early return applies only
to already-invalid oversized arrays. Legacy integer, UUID, date-time, default,
optional, strip/passthrough and strict-object controls pass. Upstream legacy
runtime differences were reviewed: comment changes, emoji-regex spelling and
intersection/error-format prototype handling. The application does not use the
changed emoji, intersection or error-format helpers. This review supports
continuity of the explicitly historical bounded readonly production evidence.
It does not claim fresh production acceptance or identical dependency files.

Generated runtime/declaration output changes, so prior JavaScript build hashes
are historical. Unbounded arrays retain their existing behavior; this repair
does not add a universal request-resource cap. Future schema work must use the
facade and keep its size-clone, all-tool and transport regressions. Version 3.0.1
and `readonly-v1` remain unchanged. No live tenant call, credential change,
publication, deployment or Linux CI run occurred in this local verification.

## October 18, 2026 dependency-security maintenance

This candidate updates three lockfile resolutions: MCP TypeScript SDK 1.30.0 to
1.32.1, proxy-addr 2.0.7 to 2.0.8, and source-map-js 1.2.1 to 1.2.2. Package
version 3.0.1, direct dependency ranges, application source and the readonly-v1
support policy are unchanged. The SDK and proxy-addr records are runtime
dependencies. The server uses native HTTP and shared-key authentication; the
advisories' OAuth-client and Express trusted-proxy paths were not found in the
application. Updating the dependencies also protects future callers.

Clean installs on local Node 22.23.3 and 24.21.0 passed contracts, typecheck, lint,
583 coverage tests in 43 files, 15 built-wire tests, nine discovery configurations,
two packaging tests and package dry runs. Both full npm audits report zero
vulnerabilities. Local constructor-only source-map and mapped-address trust tests
reproduce the vulnerable behavior in the original dependency versions and verify
that the patched versions reject it. Valid mappings and intended trusted subnet
behavior remain covered. These local checks use synthetic configuration and make
no ServiceTitan calls.

The generated JavaScript digest remains
`b9029359130a290ad67fbf3d6a7481f1cb3d644cfb089357a06b994c9605e629`, matching the
previous acceptance record. Runtime dependency implementation has changed.
Historical production and broad load/latency evidence is carried forward within
its existing scope, supported by unchanged application code and renewed local
protocol, authorization, request and package checks. Those historical live and
load exercises were not repeated. Linux CI is recorded separately when it runs.
No npm publication, live tenant call or production-runtime update was performed.

## October 4, 2026 dependency-security maintenance

This unpublished default-branch maintenance candidate keeps package version 3.0.1,
the `readonly-v1` support policy, application source, supported Node majors, and
direct dependency ranges unchanged. The lockfile refreshes five resolved packages
within those ranges: Axios 1.18.1→1.20.0, brace-expansion 5.0.9→5.0.12,
fast-uri 3.1.7→3.1.8, Hono 4.13.5→4.13.13, and ip-address 10.4.0→10.7.3.
Axios, Hono, fast-uri, and ip-address are runtime dependency records; this is not
a development-only or byte-identical-installed-dependencies update. The previous
sections below describe earlier candidates and remain historical.

On local Node 22.23.3/npm 10.9.9 and Node 24.21.0/npm 11.19.0, clean locked
installs and full low-threshold npm audits reported zero vulnerabilities.
Contracts, typecheck, lint, 583 coverage tests in 43 files, 15 built-wire tests,
nine discovery configurations, two packaging tests, and npm pack dry runs passed
on both runtimes. All 141 generated JavaScript/declaration files on Node 24
were byte-identical to an independently built intermediate ip-address-only
candidate using the same application source and build tooling. The comparison
does not imply the externally loaded runtime packages are identical. The
client-runtime tests exercise real Axios request boundaries with local adapters;
wire/discovery/packaging checks used synthetic configuration and no ServiceTitan
tenant calls. A separate Node 22.23.3 controlled-adapter client-load run passed
five load scenarios and nine fault scenarios with 960 offered requests, 904
successful requests and 56 accounted queue-cap rejections. It exercised auth
single-flight, 401/429 recovery, cancellation, bounded retry delay, and no replay
of ambiguous writes against synthetic fixtures; no upstream calls or production
throughput claim resulted. Linux CI is reported only after it runs and is not
inferred from these local checks.

Historical readonly production and broad latency/load evidence below was not
rerun. Carry-forward is limited to the unchanged application contracts, request
code and generated package files, the compatible dependency ranges, and renewed
deterministic request, interface, protocol, package and focused synthetic-load
checks. This is a reviewed continuity
argument, not proof of identical dependency behavior or fresh production/load
certification. No live tenant read/write, npm publication, or deployment occurred.

## September 13 compatible development-tool maintenance

A separate unpublished maintenance candidate advances `@types/node` 22.19.13 to 22.20.2, both TypeScript ESLint packages 8.65.0 to 8.70.0, ESLint 10.8.0 to 10.10.0, and esbuild 0.28.1 to 0.28.2. Package version 3.0.1, supported Node major versions, runtime source, and direct runtime dependency ranges remain unchanged. The Axios 1.18.1 to 1.20.0 lockfile candidate is intentionally outside this development-only batch and requires separate runtime-acceptance review; no major dependency migration is included.

Clean local installs on Node 22.23.2 and 24.19.0 with npm 10.9.9 pass dependency-tree validation, zero-vulnerability audits, contract checks, typechecking, lint, 583 coverage tests in 43 files, 15 wire tests, nine discovery configurations, and both packaging tests. All 106 non-development lock records and all 141 generated runtime/declaration files are byte-identical to the preceding tested security artifact. This is local macOS arm64 evidence, not a Linux CI or publication result.

Historical production, broad load, and focused synthetic protocol evidence below was not rerun. Reuse is limited to the unchanged runtime/declaration artifact, unchanged runtime dependency records and request/contracts/profile implementation, and the renewed deterministic matrix. The dependency inventory as a whole is not unchanged: development tooling was updated. Final archive identity, fresh consumer installs, zero-upstream import/profile/stdio smokes, and release-policy validation are checked separately for the local maintenance candidate. Existing source-lock evidence does not imply older consumer installations were updated, and fresh consumer ranges are audited separately.


Version `3.0.1` retains stable read-only support under the `readonly-v1` policy in [v3-acceptance.json](v3-acceptance.json). Stable support covers read-only use subject to each company's scopes, modules, separate runtime/configuration, and readiness/report validation. Live integration writes and independent-company acceptance are explicitly scoped out with reasons; neither is recorded as passed. Mutations remain experimental, and dashboard parity is not certified.

## Local security-maintenance candidate — September 13, 2026 (Arizona)

This is an unpublished local candidate retaining package version 3.0.1, not a new
npm release or a claim of remote Linux CI success. Hono is patched from 4.13.0 to
4.13.5 within MCP SDK 1.30.0's existing range. The development-only Vitest and
coverage-v8 family is aligned at 4.1.11. Every other source-lock dependency entry,
ServiceTitan request handler, contract, profile, and runtime source file is
unchanged. The generated JavaScript build remains byte-identical to the reviewed
v3.0.1 build: SHA-256 `b9029359130a290ad67fbf3d6a7481f1cb3d644cfb089357a06b994c9605e629`.

Fresh local Node22.23.2 and Node24.19.0 runs pass clean install, dependency-tree
validation, zero full and production audit findings, contracts, typecheck, lint,
583 tests in 43 files with coverage, fifteen wire tests, nine discovery
configurations, and two packaging tests. Fresh installed candidate archives pass
imports, five profiles, experimental safeguards, and actual stdio smoke with zero
upstream calls on both runtimes. Fresh consumers resolve dependency ranges
independently of this repository lock; they are audited separately, not assumed
to reproduce old installations. Final documentation-bearing archives are repacked
and checked after evidence updates.

The Hono patch is an inventory repair, not a finding of demonstrated exploitability
in this application. Official 4.13.0/4.13.5 tarballs show the `hono/ws` helper
imported by the unchanged `@hono/node-server`2.1.0 adapter is byte-identical and has
no imports. The SDK's direct Hono application imports occur in examples, not our
stdio or HTTP entrypoints. This narrow import-path review, unchanged built code,
unchanged ServiceTitan client dependencies and renewed deterministic checks
support reuse of the explicitly historical readonly production and broader
client-load/cache/retained-memory evidence below. We do not claim that all
installed dependency files are unchanged, or that the old live checks were rerun.

A fresh focused synthetic stdio/HTTP protocol matrix also passes on both runtimes:
32 samples, one repetition, three-second soak, 24 steady scenarios and all five
correctness/overload/recovery/session-churn/controlled-upstream assertions. The
historical baseline has its own pinned installation because the locks differ.
The benchmark preload now resolves each variant's own ESM Axios instance; the
first independent-baseline attempt exposed the old harness's wrong-instance
fixture binding and was not counted as a passing measurement. Loopback proxy
isolation blocked real upstream access. No product or acceptance assertion was
weakened. Node22's benchmark driver retains the previously documented abort-listener
warning; no listener threshold was changed. See [benchmark evidence](../BENCHMARKS.md).

No tenant credentials, live API reads, live writes, report data execution, fresh
production/latency certification, or independent-company validation occurred.
Historical liveProduction remains explicitly not rerun, the readonly-v1 policy is
unchanged, and integration/independent-company exclusions remain unchanged.

## Historical v3.0.1 description and discovery patch

All 264 read definitions were reviewed against pinned API contracts and their handlers. The patch preserves tool names, profile membership, defaults, validation constraints, annotations, request handlers, API routes, and response behavior. Dependencies and pinned contracts are unchanged. The retained `discovery:check` compares nine actual SDK configurations with the v3.0.0 contract fixture without upstream requests.

| Profile | Tools | v3.0.0 discovery bytes | v3.0.1 discovery bytes |
| --- | ---: | ---: | ---: |
| Full/default | 264 | 283,857 | 336,710 |
| CRM | 33 | 35,377 | 39,823 |
| Dispatch | 75 | 83,450 | 95,942 |
| Analytics | 34 | 36,706 | 43,244 |

Bytes measure UTF-8 `JSON.stringify(tools)`, excluding the protocol envelope. Full discovery grows 18.6%; focused profiles remain materially smaller. The employee, activity, activity-code, and tag-type export pairs preserve equivalent request mappings and retain both names with reciprocal guidance. Media descriptions distinguish upstream audio/redirect contracts from the existing JSON/text wrapper; faithful binary delivery requires separate work.

After artifact cleanup, local validation on Node 22.23.2 and 24.20.0 passes 583 tests in 43 files, packaging/link/exclusion checks, and all nine discovery configurations. The repacked 154-file archive passes installed imports, five-profile discovery, experimental safeguards, and stdio smoke checks on both runtimes with zero upstream requests. Runtime source, generated tool descriptions, dependencies, and declarations are unchanged by cleanup. The fifteen wire tests, typechecking, lint, and coverage from the original patch validation remain applicable; CI reruns these gates on every PR update.

The focused synthetic protocol refresh on Node 22.23.2 and 24.20.0 passes 24 steady scenarios per runtime plus row/amount, expected-overload, recovery, session-churn, and controlled-upstream assertions. It uses 32 samples, one repetition, and a three-second soak against the retained v2.6.4 baseline. Aggregate results and measurement limits are in [BENCHMARKS.md](../BENCHMARKS.md).

The sections below retain the original v3.0.0 validation identities and limits. Production, broad client-load, report-cache, and retained-memory measurements were **not rerun for v3.0.1**. Reuse relies on reviewed unchanged request logic, schemas, profiles, dependencies, and runtime safety behavior, together with renewed deterministic interface tests. It does not certify new live scopes, companies, dashboard totals, mutations, or binary media delivery.

## Historical v3.0.0 automated coverage

The runtime implementation at `af7f347` passed the local matrix on Node 22.23.2 and 24.20.0 on macOS arm64. Each runtime passed 581 tests across 42 files, fifteen MCP wire tests (eleven built-process cases and four built-factory SDK cases), and two packaging exclusion tests. Contract checks, TypeScript checking, lint, builds, package installation, ESM imports, and declaration consumption also pass. [GitHub CI](https://github.com/montrellcruse/servicetitan-mcp/actions/workflows/ci.yml) runs the automated gates and release-policy check on Linux with Node 22 and 24. The stable aggregate check named `ci` runs after the matrix and passes only on matrix success; failure, cancellation, and skipped work cannot satisfy it. Consult the release commit's checks for its result.

| Area | Coverage |
| --- | --- |
| API contracts | 580 official operations, 210 JSON request bodies, 474 handler operation associations, and 27 unsupported tools excluded. Every request schema has valid-fixture and required-field removal checks; dispatch tests cover corrected high-risk adapters. |
| Client | OAuth/resource separation, concurrent authentication, stale-token recovery, bounded concurrency/queueing, cancellation, 429 cooldowns, and no automatic replay of ambiguous writes. Sent POST/PUT/PATCH/DELETE timeout, network, 500/503, and cancellation failures pair `outcomeUnknown: true` with `retryable: false`; pre-dispatch auth/queue failures do not imply a sent mutation. The pinned report-data POST keeps read semantics and API metadata through report execution. |
| Date filters | The four standard creation/modification date keys exposed by 102 stable read tools are checked against their pinned GET query parameters, with no unmatched or ambiguous mappings. Seven captured-dispatch cases check supported forwarding and unsupported-key removal. This is not exhaustive validation of every query parameter. Literal operation paths take precedence over matching placeholders. |
| Analytics | Complete pagination, inconsistent/missing fields, failed-page handling, cache isolation/expiry, independent callers, DST boundaries, and name/filter/metric semantics. |
| MCP interface | SDK discovery/execution, profiles/allowlists, structured output, response budgets and retrieval, authenticated identity/origin policies, and transport/session lifecycle. |
| Support policy | Default discovery contains 261 ServiceTitan-facing read tools plus three built-in system tools (264 total). All 194 mutations are labeled experimental and require explicit configuration; readonly takes priority. Missing opt-in fails startup in all four entrypoints. Embedded configurations and execution after configuration changes are checked, and fixture writes/deletes still require the configured confirmations and emit audits. |
| Packaging | Fresh isolated installed consumer, command entrypoints, library exports, declarations, dummy-credential wire calls, and npm/Docker credential-file exclusion canaries. |

Whole-source coverage is 59.83% statements, 70.21% branches, 59.35% functions, and 59.40% lines. Client line coverage is 96.90%, registry 94.30%, readiness 100%, and HTTP policy 100%. Coverage does not establish that every domain handler or write adapter has been executed.

Review regressions reproduce contradictory retry flags and false report-write classification with real Axios adapters. They cover both report consumers, exact operation matching, all four mutation methods, pre-dispatch failures, and preservation of safe flags in both JSON representations at the minimum 256-character response budget.

Completed-mutation delivery regressions cover write/delete handlers through direct and SDK calls, circular/BigInt serialization failures, a result exceeding the four-megabyte store limit, retrieval handles that cannot fit the minimum response budget, stored-result retrieval/expiry, confirmation guards, and concurrent read/write isolation. Three built-stdio cases prove exactly one mutation and successful audit classification; failed delivery preserves `mutationCompleted: true` and `retryable: false`. Code-only custom errors cannot forge audit success.

Audit-sink isolation adds 31 direct/SDK regressions for successful, failed, uncertain, and undeliverable results; synchronous exceptions; asynchronous rejection; pending promises; entry/serialization failures; and confirmation/read guards. Four built-package factory cases reproduce injected `audit`, fallback `info`, and diagnostic `error` failures, preserve the original MCP outcome, and prove exactly one mutation and one audit-sink attempt. Diagnostic messages carry neither sink exception text nor business data.

Diagnostic regressions cover configured-secret canaries, nested errors, unsafe serializers, fallback paths, query-free SSE logging, and suppression of untrusted configuration values in all four built entrypoints' startup errors. Packaging tests use synthetic files with the real npm and Docker CLIs; the Docker test uses a loopback mock engine rather than a running daemon. The final locked-dependency audit reported zero known vulnerabilities.

A fresh 154-file npm archive installed in an isolated consumer. Both supported runtimes passed five-profile discovery, the experimental opt-in/labeling/confirmation checks, package imports, and actual stdio CLI calls with dummy credentials and zero upstream requests. A TypeScript consumer also checked the installed declarations and public experimental-policy error export. The six additional files are maintained public documentation: contribution instructions, contract provenance, validation, acceptance, benchmark results, and benchmark reproduction instructions. Relative Markdown links resolve within the archive; raw benchmark results, snapshots, scripts, and credential files remain excluded.

The release-metadata preflight reruns the complete npm prepublication hook in dry-run mode on Node 24, the release-policy regressions, package-content and documentation-link checks on both supported runtimes, and fresh installed-package smokes. No runtime source changed from `af7f347`; the recorded runtime build identity and earlier benchmark measurements remain unchanged. A matching version tag triggers npm publication; creating the GitHub Release from that existing tag remains a separate manual step documented in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Live validation boundary

The built `3.0.0` stdio refresh at `786f15b` on September 5, 2026 UTC passed authentication, health, representative reads for CRM, dispatch, settings, and reporting, and all 18 configured report definitions. Discovery contained only read operations. The check executed no report data requests or business mutations and retained no customer records.

The subsequent PR review fixes were validated using deterministic fault adapters and local package tests; this live refresh was not repeated after those changes. No live timeout or failed mutation was induced.

Earlier validation of the initial candidate exercised additional representative modules, repaired read tools, and report behavior for the same production company. Labor aggregates matched an independent sum of all paginated API source rows; missing gross-pay data remained null. The corrected CSR date filter succeeded. Those amount/filter results were not repeated in the final readiness refresh. Scheduling Pro previously returned HTTP 403; its scope, entitlement, or policy cause remains unresolved and was not retested.

The November 15 dependency-compatibility continuity review drew on earlier production evidence and recorded zero fresh tenant calls. Its original source revision and fingerprint are recorded under `historicalLiveProduction`. [Acceptance record](v3-acceptance.json)

No live business mutation was tested. Integration write behavior and cleanup, dashboard parity, all possible scopes, and an independent second company remain unverified. Synthetic company fixtures demonstrate isolation in their tested cases. Every additional installation still needs its own scopes/modules, readiness, report definitions, and representative result validation. Live write/cleanup validation would be required to expand stable support to mutations; independent-company live evidence would be required to make that certification claim.

Public validation material retains only aggregate statuses, counts, timings, and sanitized failure classifications. Credential files, secrets, tokens, tenant identifiers, local paths, and raw customer responses are not release evidence. Known credential/JWT scans found no matches in the current tracked files, final package, or new validation logs; earlier published-history, PR, and CI checks were also clean. Temporary output remains access-restricted and must be removed when no longer required. ServiceTitan's [API Terms](https://www.servicetitan.com/legal/api-terms) govern credential security and customer-content handling.

The [benchmark summary](../BENCHMARKS.md) documents the methodology and available synthetic latency/load, caching, short-soak, and retained-memory evidence. The acceptance record identifies the full earlier runtime measurements and the focused client-load/report-cache refresh at `d4801c6`. These were not repeated for the later audit-sink isolation fix; its callback failure behavior is covered by the new direct/SDK and built-package tests. These do not establish production capacity or a latency SLA.

## Revalidate before publication

Run the commands in [CONTRIBUTING.md](../../CONTRIBUTING.md), regenerate the tool catalog, and inspect the package contents. Run `node scripts/package-smoke.mjs /path/to/isolated/consumer` after installing the packed package in that consumer. Keep readiness checks bounded and read-only; experimental writes require separate authorization and disposable integration fixtures.

The fixed `readonly-v1` policy requires maintenance, contracts, analytics, interface, runtime-matrix, package-smoke, bounded read-only production, and latency/load evidence. The checker cannot scope these core gates out. Integration and independent-company checks must either have verified passing evidence or an explicit `scoped_out` status with a reason and the broader support commitment they would validate. Expanding the support policy requires a reviewed code change and supporting evidence.

CI for pull requests and `main` runs `npm run candidate:check`. This mode accepts a `pending` production gate and enforces the remaining gates, scope, support policy, package version, and current source fingerprint.

For publication, finalize the package version and all fingerprinted files, including this guide. Compute the source fingerprint with `node scripts/check-release.mjs --fingerprint` and complete an authorized bounded read-only production check on that exact source. Record sanitized results in `v3-acceptance.json`. Set both the top-level `sourceFingerprint` and `gates.liveProduction.sourceFingerprint` to the computed value. Set the production status to `passed` and record the verified positive integer in `gates.liveProduction.freshTenantCalls`. The acceptance record is outside the fingerprinted inputs so it can record these results. If fingerprinted files change, recompute the fingerprint and revalidate the changed source before recording new evidence.

Run `npm run release:check` before tagging. The tag-triggered release workflow and the npm prepublication hook use this strict check. Reviewers remain responsible for verifying that the recorded results support the gate.

Contract provenance and regeneration instructions are in [docs/contracts](../contracts/README.md). API definitions are pinned so contributors can reproduce contract checks without credentials or live API access.
