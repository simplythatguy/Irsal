# Irsal stack review, 12 October 2026

**Recommendation: keep the current runtime and database, make focused performance refactors, and trial development-tool upgrades separately. There is no measured case for a complete rewrite.** TanStack Query and Virtual are plausible incremental additions. TanStack Start and Convex deserve a migration only if a representative trial demonstrates a benefit that the optimized existing stack cannot provide economically.

This is a research review, not a stack migration or a production performance certification. It combines current source inspection, a fresh check of existing build artifacts, official documentation, and explicitly historical repository measurements. No application code, dependencies, database, provider configuration or deployment was changed. The shared working tree already contained substantial unreleased work.

This review records the pre-implementation snapshot. The subsequent [implementation report](PERFORMANCE-IMPLEMENTATION-2026-10-12.md) separates integrated changes, isolated trials and pending final measurements.

## What is actually installed

Installed packages inspected locally: React 19.2.8, Vinext 1.0.0-beta.9, Vite 8.2.2, TypeScript 5.9.3, Oxlint 1.76.0 and Oxfmt 0.61.0. The application runs on Cloudflare Workers with Neon PostgreSQL over HTTP, private R2 storage, WorkOS authentication and separate generation/publishing queues. Node runs development and verification commands. See [package.json](../package.json), [Vite configuration](../vite.config.ts), [Postgres transport](../lib/postgres.ts) and [Worker configuration](../wrangler.jsonc).

Vite 8 already uses the Rust-based Rolldown bundler. Adopting another Rust-branded build tool does not automatically provide another equivalent gain. The deployed Worker remains on Cloudflare's runtime when Bun installs packages or launches development commands. [Vite 8](https://vite.dev/blog/announcing-vite8), [Cloudflare runtime](https://developers.cloudflare.com/workers/reference/how-workers-works/).

## Evidence and remaining uncertainty

`npm run check:performance` passed against the existing `dist/client` artifacts. Its manifest was last modified at 00:17:51 MDT on 12 October. This review did not rebuild that snapshot or establish that it matches every current source file. `main.tsx` changed concurrently during the review; its relevant social imports were rechecked and still support the finding below.

| Existing artifact | Gzip bytes | Repository budget |
| --- | ---: | ---: |
| Public entry and recursive static JavaScript imports | 122,049 | 150,000 |
| Studio entry and recursive static JavaScript imports | 394,995 | 400,000 |
| Initial public CSS | 7,977 | 16,000 |

The Studio graph has only 5,005 bytes of headroom. These are deterministic compressed artifact sizes, not actual session transfer totals, request latency, rendering speed or production measurements. The [budget script](../scripts/check-performance-budget.mjs) does not time browser interactions. Raw graph sizes and inspected-source hashes are in ignored `work/stack-research-2026-10-12/evidence.json`.

The [September analysis](PERFORMANCE-STACK-ANALYSIS.md) and [implemented performance pass](PERFORMANCE.md) are useful historical evidence. Several old recommendations are already implemented: optional screen splitting, exact-scope session caching, GET-only prefetch, private image deduplication, compact generation progress responses, and batching the job read with lease expiration handling. The old three-database-phase poll description and proposed analytics split must not be presented as current opportunities.

We still lack a fresh authenticated end-to-end baseline for the current event/ticketing product: browser interaction percentiles, API stage timings, Worker-to-Neon latency, slow-query plans, queue backlog and provider-stage timings. Code structure identifies candidates; it does not prove which one dominates users' wait time.

## What to improve first

1. **Reduce eager Studio dependencies.** [main.tsx](../components/studio/main.tsx) imports account-choice and canvas-selection helpers. [share-account-choice.ts](../lib/share-account-choice.ts) reaches [share-review.ts](../lib/share-review.ts) and [social-contract.ts](../lib/social-contract.ts); the latter imports both Zod and `twitter-text`. [social-designs.ts](../lib/social-designs.ts) also imports a runtime platform schema alongside the canvas-selection helper. The saved Studio graph includes a 36,819-byte gzip social-contract chunk. Separate lightweight constants and selection logic from caption parsing and runtime schemas, then compare builds. That chunk size is not a promised saving: other consumers may still need part of it. Preserve exact X caption validation at its actual entry points and on the server.

2. **Shorten save-request dependency chains.** [readJson](../lib/server.ts) validates nested owned assets. [validateOwnedAssets](../lib/owned-assets.ts) batches the database registry check, then awaits each R2 `head` sequentially. Measure saves with different asset counts; trial bounded parallel checks while preserving every ownership/readiness check. [Event saves](../app/api/campaigns/[id]/route.ts) also read the stored event and validate workspace references before the revision transaction. Coalesce compatible SQL work without weakening fresh access checks, transaction locks or optimistic revision checks.

3. **Bound data and rendering as accounts grow.** [The workspace endpoint](../app/api/workspace/route.ts) batches reads, but returns all owned organizations, events and teams. Add purposeful pagination/search and bounded active-event summaries if realistic account sizes make this expensive. For guests and accumulated conversation history, profile rendering independently of API pagination. A virtual list reduces mounted rows; it does not reduce an oversized database response by itself.

4. **Measure database locality before changing databases.** No placement setting appears in the checked-in production Worker config. That does not establish live dashboard settings or the actual database region. Measure representative user regions, Neon cold/warm compute, query execution and transport time. Test placement near the database on the relevant backend path if repeated network trips dominate. Keep the public asset path fast. [Cloudflare placement](https://developers.cloudflare.com/workers/configuration/placement/).

5. **Improve status delivery when freshness matters.** [Generation polling](../lib/generation-job-client.ts) waits 1.5 seconds after each response. Push can reduce the wait after a result is ready and avoid repeated reads. A Cloudflare Durable Object WebSocket service is one option; it needs an owner-scoped channel, durable notification/reconciliation design, reconnect support and polling fallback. Postgres remains the authority. Convex subscriptions are an alternative described below. A socket around an unchanged polling loop would not remove the underlying work. [Durable Object WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).

6. **Separate queue delay from model execution.** The generation queue is configured for two concurrent consumers. A burst can wait even when individual requests are healthy. Measure enqueue-to-start, prompt preparation, image provider, persistence and browser-visible completion separately. Tune concurrency only against provider limits, costs and the paid-call-safe recovery contract. Framework or compiler changes do not shorten the external model's computation. Keep the existing image backend and quality recipe unchanged during these trials.

The Studio component has more than 4,200 lines. That is a maintenance and profiling concern, not proof that React is slow. Extracting files alone does not accelerate execution. Useful refactors change import timing, state-update scope, repeated computation or I/O.

Guest search already uses a 250 ms debounce: [the input](../components/studio/event-guests.tsx) updates local `search`, then `committedSearch` changes the read URL. The earlier claim that every keystroke changes the URL was incorrect. The remaining read opportunity was transport cancellation: [useCachedRead](../hooks/use-cached-read.ts) discarded stale completions without forwarding cancellation to `fetch`. The subsequent implementation adds cache-owned cancellation with independent subscriber and intent-prefetch ownership, while preserving the existing debounce. See the [implementation report](PERFORMANCE-IMPLEMENTATION-2026-10-12.md). This applies to reads, not accepted or ambiguous writes.

## Candidate-by-candidate decision

| Candidate | What it can improve | Recommendation for Irsal |
| --- | --- | --- |
| Official TypeScript 7 | Type checking and editor feedback | First compiler upgrade to trial. Compare diagnostics against 5.9.3 and preserve the existing release checks. |
| `pingdotgg/ts-rust`, npm `tsc-rs` | Type checking in a Rust compiler | Run as a parallel experimental check before considering it authoritative. It does not compile the application into a Rust service. |
| Bun | Package installation and selected development commands | Good isolated package-manager trial. Do not couple it to changing the test runner, bundler or production host. |
| TanStack Query | Server-state cache, stale data, pagination and mutation coordination | Pilot one read-heavy screen. Replace that screen's cache ownership rather than layering two caches over the same records. |
| TanStack Virtual | Rendering long lists | Trial on the measured slow list, preserving keyboard focus, scroll anchoring and accessibility. |
| TanStack Router / Start | Typed routing, loaders, SSR, route splitting and server functions | Consider when routing/framework maintenance is a demonstrated problem. No proven speed gain from replacing Vinext alone. |
| TanStack DB | Reactive client collections and incremental client queries | Consider for complex synchronized guest/planning views. It adds a data layer and still needs a backend/synchronization design. |
| Convex | Reactive database subscriptions and transactional backend functions | Strong option if live collaborative state becomes central. A substantial backend migration, not a performance toggle. |
| Rust / Wasm | CPU-intensive computation | Use for a measured hot operation only. No evidence currently supports rewriting ordinary I/O-heavy APIs in Rust. |
| React Compiler | Avoidable React recomputation and renders | Trial on a profiled component after checking Vinext/Vite integration. A compiler lint rule alone is not compiler activation. |
| Vite+ / task caching | Repeated development and CI work | Evaluate cache correctness and command compatibility; Vite 8/Oxc are already present. |

**Compiler research.** Microsoft's official TypeScript 7 release is a native compiler written in Go. Its published speedups are measurements of other projects, not Irsal. Compiler API compatibility is a separate check: the 7.0 release does not ship the former JavaScript compiler API and documents side-by-side operation for dependent tools. [TypeScript 7 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).

That distinction already matters here: [generation-bundle-checks.mjs](../scripts/generation-bundle-checks.mjs) and several tests import `typescript` programmatically. Trial the native checker alongside the existing API dependency; do not blindly replace the package used by release verification. Preserve those checks before declaring the upgrade compatible.

I interpreted "ts-rust" as `pingdotgg/ts-rust`. It is an early Rust port of the native TypeScript compiler, published as `tsc-rs`. Its current README records known differences and benchmarks against specific compiler revisions. Test on Irsal's complete project and known-error fixtures before replacing the existing checker. Do not transfer its benchmark multipliers to browser performance. [ts-rust repository](https://github.com/pingdotgg/ts-rust).

Bun now documents `bun check`; the old statement that Bun has no type checker is outdated. It follows TypeScript 7 semantics, so replacing Irsal's 5.9 checker needs compatibility validation. Keep runtime-specific Bun APIs out of Worker application code. Bun's dependency lifecycle behavior also differs from npm. [Bun type checking](https://bun.com/docs/runtime/check), [Bun installation behavior](https://bun.com/docs/pm/cli/install).

The September Irsal trial measured warm-cache clean installs at 4.958 seconds with npm versus 1.260 seconds with Bun, with five samples per side. Ordinary fresh builds showed no demonstrated improvement. Those are historical local results for an older dependency snapshot, not current CI performance. Retest the actual lockfile and Linux release pipeline before adoption. See [the original methods and limits](PERFORMANCE-STACK-ANALYSIS.md).

**TanStack research.** Query's defaults include stale queries and automatic refetch triggers, so adding it without configuration can increase traffic. Preserve owner/event keys, known content during refresh, explicit invalidation, exact revision checks and native review for external writes. Existing cache hits already avoid a request. Query's clearest initial value is reducing custom cache maintenance. [Query defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults).

Start provides a full-stack routing and server-function model. Irsal's hash navigation, persistent composer/voice, WorkOS gate, Worker bindings and legacy routes all need equivalent behavior during migration. Query does not require adopting Start. [Start overview](https://tanstack.com/start/latest/docs/framework/react/overview).

Virtual controls which list items mount while leaving markup and styling to the application. DB adds normalized client collections and incremental queries over API or synchronization data. Neither replaces server authorization, durable writes or API pagination. [Virtual introduction](https://tanstack.com/virtual/latest/docs/introduction), [DB overview](https://tanstack.com/db/latest/docs/overview).

Vinext itself warrants monitoring: its maintainers acknowledge remaining compatibility gaps, and Irsal has a beta version installed. That is a support/reliability reason to run a focused framework trial if those gaps affect us. It is not evidence that TanStack Start, stock Next.js or a plain Vite SPA will be faster for this application. [Vinext status](https://github.com/cloudflare/vinext).

**Convex research.** Convex automatically updates subscribed query results and provides serializable transactions with optimistic concurrency control. These are useful capabilities for shared check-in and planning. External service calls run in actions; database atomicity does not make payment, publishing or image-provider effects exactly-once. [Realtime](https://docs.convex.dev/realtime), [transactions](https://docs.convex.dev/database/advanced/occ), [actions](https://docs.convex.dev/functions/actions).

Moving Irsal would require mapping SQL constraints and functions, event revisions, inventory holds, financial receipts, allowlisted identities, private R2 assets, append-only history and recovery semantics. Keeping Postgres and Convex authoritative over the same records would add synchronization and failure cases. For a fair isolated proof of concept, compare equivalent guest-list/check-in behavior against the optimized current implementation using synthetic data. Measure cold reads, concurrent writes, update propagation, connection recovery, query invalidations, transfer and operating cost. Prefer Convex only if that result and the product's collaboration needs justify the migration.

**Rust research.** Cloudflare supports Wasm and Rust Workers, but larger Wasm binaries can increase startup cost and Worker Wasm does not support threads. Database/network wait remains after a language rewrite. For browser CPU work, first test algorithms and a Web Worker; then compare a narrowly scoped Wasm implementation if computation still dominates. [Cloudflare Wasm](https://developers.cloudflare.com/workers/runtime-apis/webassembly/).

**Other useful options.** React Compiler supports incremental opt-in and can be assessed without changing the framework or database. Vite+ caches tasks based on tracked inputs and can restore outputs; test local/Cloudflare target separation, environment changes, source changes and browser-security verification. [React Compiler adoption](https://react.dev/learn/react-compiler/incremental-adoption), [Vite+ task caching](https://viteplus.dev/guide/cache).

Hyperdrive is an optional transport experiment, not a setting to add to the existing `neon()` HTTP transport. Its Postgres path uses TCP drivers. Switching requires a compatible driver and preservation of the transaction adapter; disable query-result caching for fresh access, inventory, revision and payment decisions during evaluation. Compare against batched Neon HTTP under the same conditions. [Hyperdrive drivers](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/), [query caching semantics](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/).

## An improvement plan with decision gates

**First pass: establish the baseline and remove confirmed unnecessary work.** Freeze an isolated source snapshot. Record public loading, authenticated cold entry, cached navigation, typing/scrolling, asset-heavy saves and large guest lists. Attribute server time to authentication, SQL transport/execution, R2 validation and serialization. Existing Worker observability is enabled; custom browser/stage measurements remain to be added. [secureResponse](../lib/http-security.ts) strips `Server-Timing`, so use private traces or a deliberately reviewed diagnostic mechanism rather than assuming those headers reach the browser.

Then make the social import split and trial bounded R2 checks independently. Preserve correctness and compare the same production builds and data. A new smaller file count or passing bundle budget is not enough; verify actual initial transfer, interaction time and complete save behavior.

**Second pass: improve the limiting layer.** If reads dominate, optimize SQL plans, payloads and locality. If rendering dominates, narrow state updates, virtualize the affected list and trial React Compiler. If completion visibility dominates, compare durable push against polling. If queue backlog dominates, load-test safe concurrency with a stub provider. Keep provider execution time separate.

**Third pass: trial tools with low migration cost.** Evaluate official TypeScript 7, then `tsc-rs` as a parallel check; test Bun installation separately. Pilot Query only where it removes enough existing cache code or fixes a measured read problem. Recheck startup graph size before broad client-library adoption.

**Framework/database migration gate.** Run an isolated, equivalent vertical slice only after the narrower work establishes the remaining limit. Keep a migration if its representative improvement exceeds run-to-run noise, its operational/maintenance benefits justify the transition, and it passes ownership, recovery, concurrency, payment and browser acceptance checks. Preserve a rollback path. Do not migrate frontend framework, backend, compiler and runtime simultaneously.

Measure desktop and a slower phone profile, cold and warm paths, realistic posters and list sizes. Alternate baseline/candidate runs, retain at least five samples for small local comparisons, report medians/ranges and failures, and collect enough requests to estimate p95 honestly. Use field p75 targets of LCP at most 2.5 seconds, INP at most 200 ms and CLS at most 0.1; these are goals, not results of this review. [Core Web Vitals](https://web.dev/articles/vitals).

The concrete next implementation should be **measurement plus the startup import split and asset-save trial**. It is small enough to compare and revert, and it directly tests two current Irsal code paths before committing to a stack migration.
