# Latency and load measurements

## Runtime refactor, December 13, 2026

The comparison uses the original 4.0.0 checkout at `ee04b00` and the unreleased
working tree on the same Apple M4 Mac. Each checkout used its own locked
dependencies. All ServiceTitan responses were synthetic. See the
[reproduction commands](../benchmarks/README.md) and
[validation scope](releases/VALIDATION-v3.md).

The nine JavaScript files in the built package fell from **2,695,099 to 926,701
bytes** (65.6% smaller). The build extracts the operation fields used at runtime
from the full pinned manifest. The complete source contracts still drive the
contract tests. These sizes exclude npm dependencies, declarations and docs.

| Local operation | Node 22 before | Node 22 after | Node 24 before | Node 24 after |
| --- | ---: | ---: | ---: | ---: |
| TypeScript check, seconds | 70.49 | 8.00 | 67.21 | 7.68 |
| Peak memory during type checking, MiB | 1,699 | 851 | 1,949 | 1,042 |
| Resolve six mixed routes, ms | 0.346 | 0.0030 | 0.329 | 0.0035 |
| Create and close a prepared 264-tool session, ms | 1.426 | 0.174 | 1.474 | 0.200 |
| Render 50 rows in UTC, ms | 0.046 | 0.025 | 0.036 | 0.023 |
| Render 50 rows in Phoenix time, ms | 0.265 | 0.176 | 0.238 | 0.177 |
| Store 1,000 rows, ms | 1.055 | 0.126 | 0.872 | 0.145 |
| Read all stored chunks, ms | 2.028 | 0.207 | 1.211 | 0.209 |
| Compute 1,000 calendar ages, ms | 47.02 | 5.13 | 59.39 | 5.05 |
| Search 1,000 cached technicians, ms | 0.365 | 0.017 | 0.362 | 0.019 |
| Decode 1,000 labor report rows, ms | 0.512 | 0.083 | 0.416 | 0.091 |
| Rank 1,000 technicians across six reports, ms | 7.07 | 2.09 | 6.29 | 2.70 |
| Readiness with 31 simulated 5 ms reads, ms | 183.3 | 50.2 | 182.0 | 50.5 |

Type checking uses one `node node_modules/typescript/bin/tsc --noEmit --extendedDiagnostics`
run per build and Node version, with peak resident memory from macOS
`/usr/bin/time -l`. The runtime rows show the median time per operation across
nine batches after two warmups. The 8,192-character retrieval budget needed
31 chunks instead of 46 and reproduced the original JSON exactly. Readiness
kept the same request count, running up to four independent probes at a time.
These are local costs. Network delays, provider quotas and report cooldowns
still determine much of the time a user waits.

### Built server and MCP client

The SDK launched each build three times per transport and profile. Each steady
scenario ran 180 reads of 50 CRM rows after 16 warmup reads, at concurrency
1, 8 and 16. All 12,960 measured steady reads per Node version succeeded across
the two builds. Times below are medians across the three runs, in milliseconds.
The startup rows include initialization and listing all 264 tools. The other
rows show median request latency with eight concurrent callers.

| Scenario | Node 22 before | Node 22 after | Node 24 before | Node 24 after |
| --- | ---: | ---: | ---: | ---: |
| Start and list, stdio | 186.7 | 166.9 | 196.8 | 170.8 |
| Start and list, HTTP | 221.5 | 195.1 | 213.4 | 184.2 |
| stdio, no upstream delay | 1.800 | 0.964 | 1.421 | 0.678 |
| HTTP, no upstream delay | 2.703 | 2.255 | 2.187 | 1.612 |
| stdio, 20 ms upstream delay | 24.39 | 23.48 | 23.82 | 22.97 |
| HTTP, 20 ms upstream delay | 23.15 | 23.16 | 23.35 | 23.18 |

The largest gains were in local processing. With a 20 ms simulated delay,
HTTP latency at concurrency eight changed by less than 0.2 ms. At concurrency
16, median latency for both transports stayed within 1% of the original
on both Node versions. Three runs cannot establish a reliable difference
of that size.

The HTTP driver gives each fetch a signal linked to the SDK session. This
removed a Node 22 listener warning seen with the original load generator.
Both builds used the same revised driver. No listener thresholds were raised.

### Overload and memory

At 100 scheduled arrivals per second, both builds handled all 300 requests
on each runtime. At 500 per second, the original and revised builds completed
1,172 and 1,177 of 1,500 on Node 22, and 1,176 and 1,179 on Node 24.
The remaining calls received the expected busy response. All recovery reads
succeeded, including after closing 40 sessions. The separate 30-second runs
at eight concurrent calls completed without errors.

A follow-up sent bursts of 64 concurrent HTTP requests to 12 fresh processes
per build and Node version, alternating which build ran first. Each process
handled one cold burst and three warm bursts, with 16 recovery reads after
each burst. On Node 24 the median first burst completed **16 calls versus 24**
on the original. Node 22 had a median of 24 for both. Warm bursts had a
median of 16 on both builds and runtimes. The session limit remains 16
concurrent tool calls. The number accepted across a burst also depends on
whether earlier calls finish while later calls are arriving. Every rejected
call reported busy, and every recovery read succeeded.

After three 1,000-read rounds and 24 closed sessions in a separate process,
post-GC heap use fell from 42.63 to 35.44 MiB on Node 22 and from 41.50 to
36.79 MiB on Node 24. First-to-last round heap growth stayed below 1 MiB
for both builds. These short diagnostics cannot establish long-term memory
behavior. The latency runs used normal garbage collection.

## October 25, 2026 focused security-patch protocol check

The compatibility-preserving Zod candidate passes a fresh local synthetic
stdio/HTTP protocol comparison on Node 22.23.3 and 24.22.1. Each runtime uses
32 samples, one repetition, a three-second soak and 24 steady scenarios against
the independently installed, locked v2.6.4 baseline. Row/amount, expected-overload,
recovery, session-churn and controlled-upstream assertions all pass. Real traffic
is loopback-only; the fixture adapter and proxy isolation prevent ServiceTitan
access. No tenant credentials or live API requests are used.

This short run checks protocol correctness and recovery for the changed build.
It does not establish production capacity, stable percentile comparisons, a
retained-memory/leak result or a latency SLA. Earlier broad load/cache/memory
results below remain historical. The new runtime build has SHA-256
`b6f2ee1ed26fe7b67fa871ae3603151527f98785fe3d2f571105330560a49ed6`
(sorted JavaScript paths and bytes, separated by NULs). It is not byte-identical
to earlier accepted runtime artifacts.

## Local security-maintenance focused refresh — September 13, 2026 (Arizona)

The unpublished 3.0.1 security candidate passes a new focused protocol run on
Node22.23.2 and Node24.19.0: 32 samples, one repeat, three-second soak, 24 steady
scenarios per runtime, with successful row/amount comparisons, expected overload
only, recovery, session churn, and controlled-upstream-only assertions all true.
The v2.6.4 (`f6becd5`) baseline uses its own pinned npm installation; unlike the
historical equal-lock comparison, candidate and baseline dependencies differ in
the explicitly reviewed security patch. No shared dependency shortcut is used.

The first independent-baseline attempt failed warmups because the old preload
instrumented the harness checkout's Axios rather than the baseline's own instance.
The preload now resolves the launched variant's ESM Axios from its working
directory. Both complete reruns pass with unchanged correctness assertions and
synthetic credentials. Real ServiceTitan access remains blocked; only loopback
HTTP and fixture adapters are used. Node22 repeats the documented benchmark-driver
abort-listener warnings; no listener limits were changed. These short runs do not
measure production capacity, stable tail percentiles, or long-duration leak freedom.

Built JavaScript SHA-256 remains
`b9029359130a290ad67fbf3d6a7481f1cb3d644cfb089357a06b994c9605e629`
(sorted repository-relative JavaScript path, NUL, contents, NUL), byte-identical
to the reviewed v3.0.1 runtime. The Hono websocket helper loaded through the
unchanged Node adapter is also byte-identical between Hono4.13.0 and4.13.5.
Broader client-load, analytics-cache and retained-memory results below remain
historical, not rerun; reuse is based on their unchanged implementation and
executed dependency paths plus this focused transport refresh. This is not a
claim that the entire dependency inventory is unchanged.

## Historical v3.0.1 focused protocol refresh

On September 6, 2026 UTC, the unchanged protocol harness was rerun on Node 22.23.2 and 24.20.0 with v2.6.4 as its retained baseline and v3.0.1 as the candidate. Each run uses 32 samples, one repetition, and a three-second soak, covering 24 steady scenarios plus discovery, overload/recovery, arrival load, and session churn. All five correctness assertions pass, with synthetic upstream adapters only. Full stdio initialization/discovery totals are 176.3 ms and 164.9 ms respectively; single startup observations and shortened runs do not establish a latency SLA or stable tail percentiles.

The measured v3.0.1 JavaScript build SHA-256 is `b9029359130a290ad67fbf3d6a7481f1cb3d644cfb089357a06b994c9605e629`, computed over sorted JavaScript paths plus NUL-separated contents. Only the aggregate results are retained here. Broader client-load, analytics-cache and retained-memory measurements below were not repeated for this description-only patch.

Measured September 4, 2026 against v2.6.4 (`f6becd5`) on an Apple M4 with 10 logical CPUs, 16 GiB RAM, macOS arm64, and Node 22.23.2 / 24.20.0. Each comparison uses the same runtime and locked dependencies. See [benchmark instructions](../benchmarks/README.md) to reproduce the workloads.

The full comparison below measured v3.0.0 at `786f15b`, before the PR review fixes. Its built JavaScript identity is `6f749dae3e0e85ddf4a69838583ff60c6e319469503c87c99c277b574d03f846`, calculated from the sorted paths and SHA-256 values of the eight runtime JavaScript files. Documentation edits do not alter that runtime identity.

V3 avoids repeated upstream work through complete-report caching and bounds overload. Ordinary reads remain close to v2; startup, structured responses, validation, and queueing add costs. These results do not establish a universal latency improvement.

## Protocol latency

The table uses built HTTP MCP processes on Node 24, a synthetic 20 ms Axios upstream delay, and identical 50-row customer results. Each case has three repetitions of 180 measured calls per version. Timing stops when the SDK call resolves, before result assertions and byte counting. Values are milliseconds.

| Concurrent calls | v2 median / p95 / p99 | v3 median / p95 / p99 |
| ---: | ---: | ---: |
| 1 | 26.33 / 28.46 / 28.87 | 27.40 / 29.54 / 30.49 |
| 8 | 24.35 / 27.44 / 31.52 | 23.33 / 26.86 / 35.28 |
| 16 | 23.21 / 31.17 / 37.22 | 43.22 / 45.75 / 52.42 |

At 16 callers, v3 queues behind its eight-active upstream limit. V2 has no equivalent bound. The fixture excludes real ServiceTitan networking, response decoding, and upstream contention; its throughput is not a production operating target.

Full readonly stdio startup plus discovery had Node 24 medians of 130 ms for v2 and 155 ms for v3, with only three cold-process samples each. The full catalog shrank from 526,200 to 283,769 serialized bytes; the same CRM domain filter shrank from 68,568 to 35,387 bytes. V3 hides mutating tools in readonly mode. These byte counts are not model-token estimates.

The fixed customer response grew from 8,227 to 12,845 bytes because v3 provides both text and structured JSON. Both versions returned the same 50 rows and verified total. No model reasoning-accuracy claim follows from this benchmark.

## Load, caching, and retention

- Across both runtimes, 25,920 measured steady calls cover v2/v3, stdio/HTTP, 0/20 ms fixture delays, concurrency 1/8/16, and three repetitions. Results are checked; failures do not count as successful throughput.
- The v3 client suite offers 7,680 requests across concurrency 1/8/32/128/192, verifies no more than eight upstream requests and 128 queued requests, and checks overflow classification, cancellation, and recovery. Fault cases cover authentication, stale 401s, 429 timing, and ambiguous write outcomes using synthetic adapters.
- Three-second arrival workloads at 100 and 500 calls/s deliberately test overload. Thirty-second HTTP soaks at concurrency eight completed 9,344–9,728 calls for v2 and 9,472–9,728 for v3 across the two runtimes, with no request failures. These are short local tests, not long-running production evidence.
- A synthetic three-page report with 20 ms/page latency has Node 24 medians of 66.53 ms cold and 0.025 ms from a complete warm cache, with zero additional upstream calls. The corresponding Node 22 medians are 66.84 ms and 0.032 ms. Twenty identical callers share three page requests and receive all rows. Expiry reloads and separate clients retain distinct values. The reporting cooldown uses an explicitly synthetic clock in this fixture.
- Separate diagnostics force garbage collection after three equal 1,000-call rounds and 24 closed sessions. V3 round-three retained heap was 42.6 MB on Node 24 and 46.2 MB on Node 22, without exceeding the exploratory growth threshold. This is not process RSS, a deployment memory limit, or proof of long-duration leak-free operation.

Node 22's benchmark driver emitted abort-listener warnings during sustained HTTP work, including against v2. A separate raw-fetch control showed settled-request listeners returning to zero after garbage collection on both runtimes, consistent with GC-dependent client cleanup. The smaller control did not reproduce the warning itself. No listener limit or dependency was patched. Node 22 soak timing may include warning-output overhead; steady latency comparisons finished before the warnings.

## Focused refresh after review fixes

On September 5, 2026 at `d4801c6`, the client-load and analytics harnesses were repeated sequentially on Node 22.23.2 and 24.20.0 after correcting completed-mutation delivery semantics, query filters, and official-operation lookup precedence. The measured package identity is `a3f20d142ac0dbbfdb17367e9679e03ca285a7f1a08291de9c822c540d218701`; the harnesses bundled the corresponding client/executor source. The full protocol, soak, and retained-memory comparison above remains evidence for `786f15b` and was not repeated for these error-handling changes.

The refresh passed three statistics checks, 20 client-load scenarios, and 18 fault scenarios across both runtimes: 7,680 offered requests, 6,688 successful requests, and 992 expected queue-overflow rejections. Concurrency, queue bounds, cancellation, and recovery invariants passed. Both timeout and HTTP 503 mutation faults made exactly one mutation attempt and returned `outcomeUnknown: true` with `retryable: false`; the harness now asserts that pair explicitly.

Analytics checks passed with 40 local samples and ten modeled samples at 20 ms per page. Three-page cold/warm medians were 66.427 / 0.034 ms on Node 22 and 66.190 / 0.018 ms on Node 24, with no added upstream requests for warm results. Duplicate fan-in, complete pagination, expiry, and per-client isolation checks passed. These measurements confirm the tested behavior under synthetic load; they do not add a production latency or capacity claim.

The later audit-sink isolation fix was validated by synchronous/asynchronous failure regressions and built-package SDK checks. These benchmarks were not repeated for that fix and do not measure custom audit-sink latency or delivery.

## Operating limits

Retain bounded concurrency, reuse MCP sessions, and cache only complete reports. ServiceTitan documents default limits of 60 regular calls/s per application per tenant and one execution of the same report per minute per tenant. The MCP uses concurrency bounds and reactive 429 cooldowns; it has no distributed tenant-wide requests-per-second limiter. Multiple processes need coordinated request and report budgets. See [ServiceTitan rate limits](https://help.servicetitan.com/v1/docs/default-api-rate-limitsfor-regular-apis-and-reporting-apis).

The benchmark acceptance criteria cover correctness, limits, accounting, cancellation, and recovery. They do not impose an invented millisecond SLA. Public cloud/proxy effects, real upstream saturation, integration writes, and a second live company remain outside this measurement scope.
