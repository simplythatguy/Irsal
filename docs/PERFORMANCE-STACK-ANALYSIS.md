**Irsal performance analysis — 24 September 2026**

Implementation follow-up: [PERFORMANCE.md](PERFORMANCE.md) records the subsequent website changes and measured slow-connection improvements. The stack experiments below describe the earlier comparison snapshot.

The proposed tools have different effects. Bun materially reduced cached dependency-install time. Vite+ made unchanged builds much faster after configuring its task cache, while fresh builds stayed effectively unchanged. TanStack Query would standardize server-state management, but the current local navigation cache already delivers its central latency benefit. Convex could substantially improve update freshness and reduce repeated database work. A TanStack Start/Convex migration has not been benchmarked, so there is no measured percentage improvement for that complete stack.

This analysis distinguishes local measurements, existing benchmark records, source-derived behavior, and hypothetical calculations. They should not be combined into an overall website speed multiplier.

**Scope and measurement conditions.** Trials ran in isolated copies of the current working tree. The baseline includes the loading-state changes made earlier in this conversation; those changes have not been deployed. Production observations below cover only the public, unauthenticated homepage. No production database was modified and no new paid image generation was requested. Application files in the working checkout were not changed by this analysis.

The machine was an Apple M5 Pro with 24 GiB memory, macOS arm64, Node 26.8.2, npm 11.19.1, Bun 1.4.2, and Vite+ 1.0.0-rc.0. Library probes used TanStack Query 5.103.2 and Convex 1.46.0. Current CI uses Node 22.23.2 on Linux, so local timings do not establish CI timings. Samples are small descriptive experiments, not statistically established production percentiles.

**Measured developer-tool performance.**

| Operation                                                      | Current npm/Vite setup |                    Alternative | Result                                                                                       |
| -------------------------------------------------------------- | ---------------------: | -----------------------------: | -------------------------------------------------------------------------------------------- |
| Clean dependency install, populated package cache; median of 5 |                4.958 s |                   Bun: 1.260 s | 74.6% less time; 3.70 s saved                                                                |
| Install when dependencies are already present; median of 5     |                 307 ms |                     Bun: 31 ms | 89.9% less time; 276 ms saved                                                                |
| Cold package-cache install; 2 samples                          |        20.83 / 67.57 s |           Bun: 32.81 / 80.72 s | Bun was slower in both; network variation is too large for a general cold-install conclusion |
| Repeated application build; median of 3                        |                4.666 s |     Bun script runner: 4.728 s | No demonstrated improvement                                                                  |
| Repeated application build; median of 3                        |                4.666 s |                 Vite+: 4.663 s | Effectively identical                                                                        |
| Unchanged, explicitly cached Vite+ build                       |  Initial task: 4.781 s | Cache hits: 217 / 219 / 222 ms | About 95.4% less time on a cache hit                                                         |

Install trials used the same source npm lockfile. Bun migrated it before timing. Each clean install removed only the isolated project's node_modules, and trials alternated tool order. Warm trials reused tool-specific package caches. npm audit/funding calls were excluded. All 57 direct dependency versions matched between npm and Bun. Dependency lifecycle-script behavior differs between package managers; the resulting installations were checked with lint, typechecking, the 430-test suite, and builds. Both ordinary installations passed.

A single exploratory build forcing the Bun runtime also succeeded in 4.401 s. One sample is insufficient to infer a runtime speedup. Ordinary bun run commands in this project continue executing scripts that explicitly invoke Node. Neither package-manager choice changes Cloudflare Workers into a Bun server. [Bun migration documentation](https://bun.com/guides/install/from-npm-install-to-bun-install)

The Vite+ result is consistent with Irsal already using Vite 8, Oxlint, and Oxfmt. Vite 8 already includes Rolldown and Oxc. Headline improvements over older Rollup-based builds are not an additional gain available simply by installing Vite+. [Vite 8 architecture](https://vite.dev/blog/announcing-vite8)

The initial Vite+ cache experiment did not cache the build: the build read and rewrote generated files under dist. A scratch task then excluded generated inputs, declared output restoration, and included IRSAL_DEPLOY_TARGET and IRSAL_STATE_PATH in its environment fingerprint. The cache restored a deleted dist directory. Switching from local to Cloudflare triggered a cache miss; returning to local reused its cache. Editing a source CSS file also triggered a miss. Restoring that source triggered another build in this trial, so arbitrary historical-source cache reuse is not claimed. [Vite+ task configuration](https://viteplus.dev/config/run)

These cache savings apply when inputs are unchanged and the cache is retained. A source change still required roughly five seconds. CI currently builds both production and local targets; they need separate valid cache entries. A rough local model of cached install + lint + typecheck + tests + two fresh builds is 32.39 s. Changing only installation to Bun reduces that model to 28.69 s, an 11.4% reduction. This excludes audit, Python checks, runner setup, deployment, and verification. It is not a measured GitHub Actions or Cloudflare Builds duration.

The Vite+ trial built successfully and passed the existing 430 tests. An explicit ViteUserConfig return type repaired the migrator's widened configuration types. Its bundled linter still rejects our existing react/react-compiler rule. That check was not removed. The trial therefore remains short of a release-ready migration. The browser-security check passed, including after cached output restoration.

**Browser bundle results.**

| Build                           | JavaScript chunks across all routes | Aggregate gzip bytes |
| ------------------------------- | ----------------------------------: | -------------------: |
| npm installation / current Vite |                                  18 |              626,647 |
| Bun installation                |                                  18 |              626,650 |
| Vite+                           |                                  18 |              626,632 |

The difference is negligible. These are all emitted JavaScript chunks, not the bytes downloaded by every page. gzip was calculated locally at compression level 9. Small differences include generated manifests; this is not evidence of faster user-facing execution.

Separate production-mode library bundles, with React external, measured 505 gzip bytes for the current ReadCache class, 10,419 bytes for selected TanStack Query APIs, and 20,302 bytes for selected Convex React APIs. These are standalone probes, not net application deltas: a migration can remove other code, share dependencies, or select different APIs. Adding both clients would not inherently make the first download smaller.

**What the existing cache already accomplishes.** A built local Worker was exercised with synthetic API responses delayed by 250 ms. All APIs were intercepted. The fixture used twelve designs and a small synthetic image. Timing starts at the navigation event and ends after the destination title is present for two animation frames; it excludes realistic full-resolution poster download time. Each category has five samples.

| Navigation                          | Desktop, 1440 px | 390 px, 4x CPU slowdown | Design requests after click |
| ----------------------------------- | ---------------: | ----------------------: | --------------------------: |
| Uncached design                     |         282.6 ms |                320.5 ms |            1 per navigation |
| Previously visited design           |          30.1 ms |                 95.4 ms |                           0 |
| Design prefetched on keyboard focus |          26.8 ms |              Not tested |                           0 |

Desktop cached navigation took 89.3% less time than the controlled cold case; the narrow viewport took 70.2% less time. Prefetch was allowed 500 ms before the click, so it finished before navigation. A shorter lead only hides part of the request. Workspace-index refreshes can still occur in the background: zero design requests does not mean zero API traffic. All 25 navigation samples completed without browser errors or unexpected writes.

These numbers demonstrate the benefit of caching and prefetching already present in the local implementation. They are not a TanStack-versus-current comparison. Replacing a fulfilled in-memory cache hit with another fulfilled in-memory cache hit has little latency left to remove.

TanStack Query remains a useful maintenance choice for shared reads, stale data, pagination, mutation handling, and diagnostics. Its defaults need deliberate configuration: cached queries are stale by default and can refetch on mount, focus, and reconnect. A default installation could increase requests relative to the current manually invalidated cache. Preserve account isolation, revision checks, and explicit invalidation. Optimistic mutation behavior also requires implementation; a library does not make a server write complete sooner. [Query defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)

**Where Convex could improve user-visible performance.** The clearest gain is live update delivery. Current intervals are visible in the source:

| Surface                          |          Current interval | Idealized average timer delay before a newly available update is observed |
| -------------------------------- | ------------------------: | ------------------------------------------------------------------------: |
| Active generation job            | 1.5 s after each response |                              Approximately 0.75 s, excluding request time |
| Recovery/discovery of other jobs |                      30 s |                                                        Approximately 15 s |
| Delivery activity                |      8 s while applicable |                                                         Approximately 4 s |
| Analytics while refreshing       |                      15 s |                                                       Approximately 7.5 s |
| Analytics otherwise              |                      60 s |                                                        Approximately 30 s |

The averages assume a completion uniformly distributed over the timer interval, an active page, and negligible request duration. They are calculations, not observed production latencies. Browser timer throttling and offline periods change them. The active-job loop waits after receiving a response: its actual request cadence is 1.5 seconds plus request duration.

Convex subscriptions can deliver database changes over an existing connection instead of waiting for these timers. Its TanStack Query adapter updates subscribed results reactively. Connection setup, authentication, initial reads, reconnects, server execution, and network delivery still take time. [Convex realtime](https://docs.convex.dev/realtime), [TanStack Query integration](https://docs.convex.dev/client/tanstack/tanstack-query)

For active generation, removing the idealized 0.75-second timer delay would save about 0.7% of a 108-second process. For social activity, removing a four-second delay after the database changes can be very noticeable. Convex cannot accelerate a social provider that has not supplied new status or analytics yet; background provider synchronization/webhooks would still be required.

There is also a concrete database-efficiency opportunity. In the ordinary bound-account path:

| Request                      | Sequential Neon HTTP database phases                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Read one design              | Approved-account lookup, then owned design lookup: 2                                                       |
| Read one active job          | Approved-account lookup, expired-job update, then job read: 3                                              |
| Save a design in its project | Approved-account lookup, stored design lookup, project ownership lookup, then save/revision transaction: 4 |

The active-job response also includes the source design and operation repeatedly. With an illustrative 250 ms response time, one active job makes about 34.3 status requests per minute, corresponding to about 103 sequential database calls per minute on that path. An idle open Studio also checks recoverable jobs every 30 seconds. These are code-derived rates, not production request counts.

A well-designed Convex backend can co-locate those reads with its functions and subscribe to small status documents. The same findings also identify improvements available on the present backend: reduce serial database phases while retaining authorization, return compact progress data, and use a durable push channel where it pays off. Cloudflare placement near a regional backend can reduce repeated network trips; our checked-in production configuration has no placement setting. Actual dashboard settings and production topology were not measured. [Cloudflare placement](https://developers.cloudflare.com/workers/configuration/placement/)

Cold-read improvement is not yet quantifiable. It depends on the client's distance from the backend, current Worker-to-Neon latency, indexes, query shape, warm/cold compute, and payload sizes. Convex currently documents regional deployments in US East and EU West; it is not a database replicated to every Cloudflare edge location. A regional move can improve or worsen a particular user's first read. [Convex regions](https://docs.convex.dev/production/regions)

Moving the existing large design payloads one-for-one would also retain unnecessary transfer and invalidation work. Small owner-scoped subscriptions and suitable indexes/pagination matter more than the database name. WorkOS and R2 have Convex integrations, but preserving the allowlist, current verified identity, private assets, revisions, recovery, and publication receipts remains application work. [WorkOS integration](https://docs.convex.dev/auth/authkit/), [R2 integration](https://www.convex.dev/components/cloudflare-r2)

**Poster generation has a different bottleneck.** Existing records from the stopped 24 September local benchmark contain 50 Sunburst originals. No new benchmark generation was started. These records describe a benchmark harness, not live production request timing, and are not a random sample of future user workloads.

| Recorded stage                               |   Median |     Mean |
| -------------------------------------------- | -------: | -------: |
| Prompt rewrite                               |  52.40 s |  54.26 s |
| Image API                                    |  44.00 s |  45.38 s |
| Image ready, including other recorded stages | 108.32 s | 110.55 s |

Do not add the stage medians. Using summed times, prompt rewrite plus image API account for 90.1% of the recorded duration. The remainder includes reference/brief preparation, checks, transfer, and other harness overhead; it is not all framework overhead. Changing npm, Vite, routing, or the database does not make those external model computations run faster.

An intentionally generous upper-bound calculation holds those two model stages fixed and accelerates every other recorded stage:

| Hypothetical acceleration of all other stages | Modeled mean total | Duration reduction |
| --------------------------------------------- | -----------------: | -----------------: |
| 2x                                            |           105.09 s |              4.94% |
| 5x                                            |           101.82 s |              7.90% |
| All other stages eliminated                   |            99.64 s |              9.87% |

This is an Amdahl-style sensitivity calculation for the recorded harness, not a forecast or upper bound for a loaded production queue. Browser delivery, real production queueing, and actual user workload can add other delays. External actions still require safe handling of ambiguous failures; a reactive backend does not establish whether a paid image request already executed. [Convex action error handling](https://docs.convex.dev/functions/actions)

Under load, the current generation queue permits two concurrent consumers. In an illustrative burst of ten jobs taking exactly 110 seconds each, with two slots and no other delays, completions occur in pairs at 110, 220, 330, 440, and 550 seconds. Increasing safe concurrency could reduce that queue wait considerably on the current platform too. Provider limits, cost rate, and idempotency would determine the appropriate setting; no concurrency setting was changed.

**TanStack Start and first-load performance.** Start offers routing, data loading, SSR, and server functions, but Irsal already has SSR and client navigation through Vinext. Its public home/contact transition retains mounted content, and editor navigation uses hashes. A framework migration would need an equivalent route/data-loading design; a hash-selected design is not directly visible to a server request. There is no tested basis for promising a Start-specific percentage improvement. [Start overview](https://tanstack.com/start/latest/docs/framework/react/overview)

A smaller experiment found a measurable opportunity within the current framework. Moving only the eagerly imported analytics component to a lazy import in a scratch copy changed the Studio entry's static JavaScript dependency graph:

| Metric                                              |       Current | Lazy analytics experiment |
| --------------------------------------------------- | ------------: | ------------------------: |
| Main Studio chunk, gzip                             | 308,603 bytes |             211,580 bytes |
| Studio entry and its recursive static imports, gzip | 528,892 bytes |             431,623 bytes |

That defers 97,269 gzip bytes, an 18.4% reduction in this dependency graph. It corresponds to about 156 ms of ideal transfer time at 5 Mbps or 778 ms at 1 Mbps, before considering parallel downloads, prior cache hits, RTT, parsing, and rendering. It moves work to the analytics visit rather than removing the feature. This is a bundle-sizing prototype, not a verified UI implementation: an implementation needs a local Suspense boundary and intent prefetching to preserve the quiet navigation contract. The reported graph excludes CSS, bootstrap modules outside that graph, poster files, and later analytics loads.

**Observed public website baseline.** Three fresh-browser visits per profile to the actual irsal.ai homepage returned HTTP 200 and had no page errors. No authenticated Studio metrics were collected from production.

| Profile                                                           | Median observed LCP | Observed range | Median JavaScript transfer |
| ----------------------------------------------------------------- | ------------------: | -------------: | -------------------------: |
| Desktop, unthrottled, 1440 px                                     |             1.052 s |  0.456–1.060 s |                   260.6 kB |
| 390 px, 4x CPU slowdown, 5 Mbps download, 120 ms emulated latency |             2.712 s |  2.340–2.732 s |                   260.6 kB |

The Studio main chunk was not downloaded on the public page. Convex therefore has no demonstrated benefit to that page's current data path. These are short lab observations from one machine and network, with five/eight-second observation windows, not real-user Core Web Vitals percentiles or a measured framework comparison. The first-byte timings varied substantially and were not separated into server processing versus connection/network delay.

**Decision supported by this evidence.**

| Choice                     | Performance case                                                                                              | Current confidence                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Bun as package manager     | Save about 3.7 s per clean install with a warm package cache on this machine                                  | Measured; normal checks/builds passed                                                   |
| Vite+                      | Save about 4.6 s when reusing an unchanged build; fresh compilation stayed the same                           | Measured after cache configuration; lint compatibility still needs resolution           |
| TanStack Query             | Preserve fast cached navigation with less custom state-management code; broader use may avoid redundant reads | Architectural benefit; no incremental navigation speedup measured                       |
| TanStack Start             | Could improve how routes split/load data if the application is redesigned accordingly                         | Unmeasured; framework replacement alone has no established gain                         |
| Convex                     | Faster propagation of changed data and potentially fewer database/network round trips                         | Timer benefit supported by source; full cold-read latency and capacity gains unmeasured |
| Focused current-stack work | Defer analytics code, compact/batch reads, paginate large indexes, then measure placement and push updates    | Specific measurable opportunity without requiring a complete migration                  |

For user-visible speed, prioritize bytes and request paths before deciding that the full stack must change. For developer turnaround, Bun and correctly configured task caching have demonstrated benefits. Convex becomes especially attractive if live collaboration, status synchronization, and reducing custom backend maintenance are central product goals.

A fair migration trial should compare the same owned project/design workload, actual poster sizes, authentication rules, and revision guarantees against an optimized current backend. Measure cold and warm entry, p50/p95 reads and writes, update propagation, transferred bytes, React interaction time on a slower device, and queued throughput at two versus more active jobs. Use a stub image provider for load/retry testing; external model time should be reported separately. Preserve all existing checks, then verify a complete authenticated production path before claiming a release improvement.

**Evidence and source map.** Detailed local evidence is ignored under work/stack-performance. It includes install-results.json, dependency-parity.json, build-results.json, browser-results.json, public-results.json, library-bundle-sizes.json, build-bundle-comparison.json, viteplus-configured-cache-results.json, viteplus-source-invalidation.json, split-bundle-results.json, historical-generation-summary.json, modeled-scenarios.json, command logs, screenshots, and the experiment scripts. These files are local artifacts and will not be present in a fresh clone.

Relevant application sources: [generation polling](../lib/generation-job-client.ts), [job reads](../lib/generation-jobs.ts), [authentication](../lib/auth.ts), [design reads/writes](../app/api/campaigns/[id]/route.ts), [workspace index](../app/api/workspace/route.ts), [Neon transport](../lib/postgres.ts), [Studio imports](../components/studio/main.tsx), [current read cache](../lib/read-cache.ts), [workspace refresh](../hooks/use-workspace.ts), [queue configuration](../wrangler.jsonc), [CI](../.github/workflows/checks.yml), and [loading-state audit](LOADING-STATES.md).
