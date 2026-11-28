# Performance implementation, 12 October 2026

This pass improves the existing React, Vinext, Cloudflare Workers and PostgreSQL application. The integrated changes remove unnecessary startup dependencies, cancel abandoned reads, overlap bounded asset checks and adopt a faster native type checker. Separate runnable trials inform adoption decisions without changing the application framework, database or image backend.

This report covers local source and isolated evidence. Nothing here establishes a production deployment, provider acceptance or live database improvement. The [stack review](PERFORMANCE-STACK-REVIEW-2026-10-12.md) records the earlier research snapshot.

## Integrated application and tooling changes

**Studio dependencies.** Lightweight platform constants, capability predicates, account selectors and canvas selection no longer import the complete social validation and X parser modules. The split retains all existing `social-contract.ts` exports. Actual caption validation still uses `twitter-text` for weighted URLs, Unicode normalization and invalid characters. Zod remains where native protocol, brand and prepared-media validation require it. Source dependency checks support the split; the final built graph and entry-loading decision are recorded separately below. Entry points include [social-platforms.ts](../lib/social-platforms.ts), [share-accounts.ts](../lib/share-accounts.ts) and [social-captions.ts](../lib/social-captions.ts).

**Studio startup.** [Home](../components/landing/home.tsx) starts sign-in and shell downloads together only when entering Studio. [The shared loader](../lib/studio-entry.ts) retains one complete code-and-stylesheet promise. Sign-in can render while the larger shell loads, and authenticated rendering awaits that promise. The default Overview is part of the shell; optional screens remain lazy. Failed downloads offer Reload Studio. Fresh authentication still gates Studio mounting and every private read. Independent review caught a duplicate-import stylesheet race in the first version; the final held-stylesheet browser test fails that version and passes the corrected build.

**Shared reads.** [ReadCache](../lib/read-cache.ts) owns the transport AbortSignal and tracks each subscriber independently. Leaving one view releases that subscriber. The last release cancels the transport, while an independent intent prefetch retains its ownership. Pending reads remain tracked outside the bounded value LRU. Invalidation and session clear revoke pending work, including evicted requests, and late results cannot refill a cancelled scope. [useCachedRead](../hooks/use-cached-read.ts) and shared GET callers pass the transport signal and release their own subscriptions. Known content survives refresh and failures remain visible. Accepted or ambiguous writes keep their existing recovery contracts.

Guest search already committed after 250 ms before this pass. Its URL uses `committedSearch`; this work preserves that debounce rather than adding another one.

**Owned assets.** [validateOwnedAssets](../lib/owned-assets.ts) finishes the owner-scoped ready-registry query before starting R2 checks. It checks every unique nested asset in batches of at most four. Each batch drains all started reads and throws the earliest input-order failure before another batch starts. The cap applies per validation, not globally. No asset existence, ownership or readiness check is skipped.

**Type checking.** `npm run typecheck` now uses the pinned `typescript-native` alias for official TypeScript 7.0.2. TypeScript 5.9.3 remains installed for the JavaScript compiler API used by verification scripts and tests. `typecheck:legacy` retains the previous checker. [check:typecheck](../scripts/check-typecheck-compatibility.mjs) runs both project checks and verifies rejection of five known error codes; CI runs that compatibility command. These checks establish the tested project and diagnostic cases, not general compiler equivalence.

**Request measurements.** [performance-trace.ts](../lib/performance-trace.ts) adds sampled Worker wall times and counts for authentication, SQL, transactions, JSON and asset validation. `IRSAL_PERFORMANCE_SAMPLE_RATE` defaults to zero. Fixed route labels omit event IDs, slugs, query strings, inputs and credentials; a failed log sink cannot fail the request. [The summarizer](../scripts/summarize-performance-traces.mjs) keeps failures visible and withholds p95 below 100 samples. Nested stages overlap, and SQL includes transport and execution. One unauthenticated workspace request returned 401 and emitted a private trace without a Server-Timing response header. This verifies emission only, not successful API latency. Summarize captured JSONL locally with `npm run performance:summary -- work/private-traces.jsonl`; never commit the input logs.

## Local measurement scope

The frozen-source checker trial used five alternating rounds, disabled incremental checking and a warm filesystem on Darwin ARM64 with Node 26.8.2. All project checks succeeded, and each checker rejected the five known error codes.

| Local operation | Median | Range | Adoption |
| --- | ---: | ---: | --- |
| TypeScript 5.9.3 full-project check | 5.154 s | 5.100 to 7.319 s | Retained compiler API and compatibility check |
| TypeScript 7.0.2 full-project check | 0.723 s | 0.669 to 0.809 s | Default checker |
| npm warm-cache clean install | 4.125 s | 3.962 to 4.741 s | Retained package manager |
| Bun warm-cache clean install | 0.555 s | 0.544 to 0.584 s | Isolated trial only |

The install comparison also used five alternating rounds, with lifecycle scripts disabled equally. It measures dependency materialization, not build, runtime or Linux CI compatibility. `tsc-rs` and `bun check` also passed the frozen project and known-error fixtures, but neither becomes authoritative. Compiler and installation timings do not describe browser performance.

The asset benchmark ran seven alternating samples per side with timer-based registry and R2 transports. At 12 unique assets, the serial median was 109.343 ms and the candidate median was 33.526 ms. Their ranges were 109.067 to 121.006 ms and 32.287 to 33.766 ms. Every read and owner check ran. Diagnostics identify timer waiting as the limiter. This proves bounded latency overlap in the fixture; it does not measure an actual save or live R2 and database latency.

## Isolated trial decisions

All trials remain in ignored `work/performance-implementation-2026-10-12/`. Their packages, generated files, logs and media are not application dependencies or release artifacts.

| Candidate | Executed evidence | Decision and missing proof |
| --- | --- | --- |
| TanStack Query | Eight cache ownership, deduplication, cancellation, exact-scope and invalidation cases pass against separate native and Query engines. | Retain ReadCache. In the additional probe, an imperative `fetchQuery` still waiting for its result is cancelled when its temporary final QueryObserver leaves. Native independent intent ownership survives. A replacement needs that ownership behavior and the bounded cache policy. |
| TanStack Virtual | A production React simulation mounts 13 event rows instead of 10,000. Keyboard navigation, retained focus, prepend anchoring, pinned and unpinned appends and narrow overflow checks pass. | Keep the runnable pilot for a measured long-list problem. Synthetic commit timings do not prove current app latency. Physical-device, screen-reader, browser-find and rich streaming-message acceptance remain absent. |
| React Compiler | Annotation opt-in transforms actual LoadingIndicator, CanvasFormatPicker and EventTaskBoard copies using Compiler 1.0.0 with Babel 7. Three spinner SSR cases match byte for byte. | No app activation. The latest Babel 8 trial fails on default destructured parameters; that failure is retained. A standalone spinner bundle grows, but its runtime sharing differs from the app. No app render-speed benefit was measured. |
| Convex | Five synthetic guest-operation tests pass with real schemas and functions invoked by `convex-test`, fake identities and an offline generated-builder shim. | No migration. The mock serializes top-level transactions with a lock. It does not prove live OCC retries, WorkOS authentication, realtime propagation, network races, reconnect or equivalence of inventory, payments and history. PostgreSQL remains authoritative. |
| Queue concurrency | A timer simulator separates queue wait, prompt, image, persistence and discovery for two versus four consumers. | Production remains at two consumers. Simulated backlog improves while simulated execution time stays similar. Cloudflare dispatch, provider limits and ambiguous paid-call recovery were not accepted. |
| Start, Router, DB and Vite+ | No surviving concrete problem justified adding another isolated stack. | No migration or additional app data layer. Existing routing, durable server writes and tooling remain in place. |
| Rust and Wasm | No material application CPU target was established. Asset and queue diagnostics are dominated by waiting. | No toy rewrite or adoption. A real CPU profile is required before a narrow trial. |

Hyperdrive and placement have offline-validated placeholder configuration fragments only. No driver connection, Wrangler validation, provisioning or deployment ran. Completion push has a scoped design gate but no implemented transport. None has live latency, connection-recovery or cost proof, and none changes the generation backend.

## Dependency audit boundary

`npm audit --audit-level=high` fails. The frozen baseline and candidate lockfiles produce identical vulnerability maps: 22 affected packages, comprising 3 critical, 17 high and 2 moderate audit findings. No new finding comes from the native checker dependency. Some fixes require broader tooling changes, and an automatic forced fix proposes an incompatible shadcn downgrade. This pass does not perform that unrelated dependency migration. The CI dependency-audit gate remains a release blocker. Raw reports are `baseline-audit.json` and `current-audit.json` in the ignored evidence directory.

## Final integration receipt

The final runtime source is frozen in `work/performance-implementation-2026-10-12/verified/`, with `verified-hashes.json`. Final documentation was updated afterward. The local client manifest SHA-256 is `c64c52961a40f47d478dc5aa4116c1e773f8cda34232cb4a6d3da692f063b864`.

The browser comparison measures cold Studio activation after the public landing page has hydrated, through the painted Events heading. It uses built local Workers, synthetic authenticated sessions and an empty workspace, with zero-latency API fixtures. Five alternating fresh contexts per build and profile produced 20 samples, with no JavaScript errors or unexpected API calls. Desktop is 1440 × 900 at normal CPU speed; the phone laboratory profile is 390 × 844 at 4× CPU slowdown. Network transport is local and is not throttled. Host load before the final comparison was 2.64/3.88/4.55 on 15 logical cores, and competing verification runs were stopped.

| Measurement | Baseline | Final |
| --- | ---: | ---: |
| Desktop Studio activation, median | 968.5 ms | 350.9 ms |
| Desktop range | 954.6 to 976.1 ms | 344.3 to 361.2 ms |
| Phone laboratory activation, median | 998.6 ms | 446.4 ms |
| Phone laboratory range | 994.9 to 1006.0 ms | 438.7 to 467.0 ms |
| JavaScript transferred during activation | 254,939 bytes | 215,646 bytes |
| JavaScript requests during activation | 34 | 35 |
| Complete cold Studio dependency graph, gzip | 402,953 bytes | 364,086 bytes |
| Public entry dependency graph, gzip | 122,397 bytes | 123,149 bytes |
| Public CSS, gzip | 7,977 bytes | 7,977 bytes |

Desktop activation took 63.8% less time in this fixture. The complete Studio graph is 9.6% smaller, while the public graph grows by 752 bytes for concurrent entry loading. These are separate measurements: the build graph counts dependencies already downloaded by the public page, while the browser transfer counts requests after Studio activation. The budget now includes sign-in, shell and Overview dependencies once each; comparing only the old main chunk would undercount the previous cold entry. The existing 400,000-byte limit is unchanged.

A separate diagnostic identified successive auth, shell and Overview loading stages spaced roughly 300 ms apart. The initial dependency-only optimization reduced bytes without a measurable startup-time change. Removing those serial loading stages explains the later improvement. The profiler run was excluded from reported samples. This does not establish whole-page LCP, internet/device performance, real sign-in, successful database latency or production behavior.

Cloudflare-target checks also pass, at 123,239 public JS bytes, 364,193 complete Studio JS bytes and 7,977 public CSS bytes. Its browser security scan checks 136 text assets. Both build targets pass; no deployment ran.

| Check | Evidence |
| --- | --- |
| Automated behavior | 1,070 main-suite tests plus both new loader tests pass. The loader tests are registered in `npm test`; the main suite includes the 152 security-suite cases. |
| Types and lint | Full lint and both native/legacy project checks pass; both reject the five known diagnostic fixtures. |
| Browser regression | All 52 browser cases pass in the final combined run. The final built Worker separately passes all four startup cases: public isolation, authenticated reads, real failed-module reload recovery and held-CSS gating. The held-CSS case fails the preceding build. |
| Review | Independent review of the implementation and corrected startup found no remaining material source finding. |
| Visual inspection | Desktop and phone guest search survives Canvas navigation and retains the exact result. The final built module-failure screen exposes Reload Studio. The parent inspected the saved PNG files. All sessions and data are fixtures. |
| T3 demo | Unavailable. Repeated captures returned `Preview automation snapshot timed out after 15000ms.` Repository Playwright supplied supplemental screenshots; no T3 recording is claimed. |
| Dependency audit | Fails with the same 22 affected packages as the baseline; no new finding. This remains a CI release blocker. |
| Production and providers | No production release, migration, real provider request, paid generation, hosted Convex, live Hyperdrive or authenticated production-status verification. |

Reproduce the startup comparison with two separately built local Workers and `npm run benchmark:startup -- http://localhost:3101 http://localhost:3104 work/studio-startup-results.json`. It blocks external requests and real API writes. Use isolated local state for each Worker. `startup-verified-results.json` retains every sample; `startup-verified-summary.json` contains the medians and ranges. Navigation retention screenshots are functional evidence, not a new cached-navigation timing claim.

One earlier dev run exposed a test deadlock: Vite reports CSS imports as scripts, so the test counted the stylesheet it deliberately held as unfinished JavaScript. The corrected counter excludes CSS paths while preserving the explicit CSS gate. An unrelated public-discovery navigation wait timed out once; three isolated reruns and the final combined run passed without a product change. Two concurrent diagnostic reruns initially collided in Playwright's default artifact directory; those runs are retained as infrastructure failures and excluded from passing evidence. Corrected reruns used separate output directories. Final logs are `ui-final-combined.log`, `ui-startup-built-isolated.log` and `ui-discovery-isolated.log`.

The newly required workflow maintenance check ran with T3 version `0.0.46-nightly.20261011.2967`. It could not compare files because `~/.local/share/t3-workflow/backups` was absent. The parent read UPDATE-SAFETY.md and verified live browser/orchestrator availability and the selected models. No workflow restoration or configuration change ran.

Local raw evidence includes `startup-handoff.md`, `read-handoff.md`, `asset-handoff.md`, `tooling-results.json`, `install-results.json`, `frontend-trials/README.md` and `backend-trials/backend-handoff.md` under the ignored evidence directory. Those files can be absent from a fresh checkout. The asset benchmark remains reproducible through [benchmark-owned-assets.mjs](../scripts/benchmark-owned-assets.mjs); the native and legacy compatibility check remains a project command.
