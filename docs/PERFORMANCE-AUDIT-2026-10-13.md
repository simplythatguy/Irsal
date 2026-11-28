# Performance audit, 13 October 2026

The strongest next improvements are to correct navigation prefetch keys, stop unchanged Chat content rerendering on scroll, reduce repeated database reads, and defer resources that the current view does not use. Irsal already uses React 19.2.8 and React DOM. Faster interactions depend on reducing work and waits inside that application.

This audit traced the current working tree across public pages, Studio, shared hooks, APIs, persistence, storage, social workflows, queues and build tooling. It inventories the whole source tree and follows representative paths in each subsystem. It does not claim a complete semantic review of every file or a production latency certification. The working tree already contained extensive unreleased changes, which were preserved.

The task-board fix below is implemented. The other findings are proposed changes. No dependencies, database, payment/image provider configuration, migration or deployment changed.

## Task moves now save quietly

Moving a task already updated its status optimistically. The shared Plan save banner then mounted above the board, displaced it, and disappeared when the response arrived. A delayed PUT reproduced this exact behavior.

[event-plan.tsx](../components/studio/event-plan.tsx) now records task moves as a distinct pending operation and omits the visible save banner for that operation, including after leaving and reopening Plan. The same request, exact revision, save serialization and retained draft remain. A failure shows the existing unsaved/error recovery. Screen-reader announcements and task focus restoration remain in the board.

Nine isolated recovery tests and four browser tests pass. The browser tests cover desktop light and phone dark, menu and native drag movement, immediate status movement, unchanged vertical board position, navigation during a held response, and failure/retry. The independent source review found no actionable issue in this scoped change. These use synthetic records and blocked real writes; they do not prove production persistence or physical assistive-technology acceptance.

## Evidence collected

An offline probe called the current application functions with fresh in-memory PGlite, stub authentication/provider responses and all network disabled. Returned values were checked. These are executed work counts, excluding real authentication, rather than latency benchmarks:

| Path                                     | Current executed work                                                                     | Verified result        |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------- |
| Read Plan                                | 2 database transports                                                                     | Current plan returned  |
| Update an existing Plan                  | 4 database transports, including 2 complete Campaign reads                                | Plan revision advances |
| List 50 Contacts                         | 100 database transports, comprising 50 inserts and 50 selects, after 1 stub provider read | 50 contacts returned   |
| Create an Organization with 1 owned logo | 2 registry reads and 2 R2 HEAD checks                                                     | Successful creation    |

The probe and raw results live in ignored `work/performance-audit-2026-10-13/backend/`. The parent reran the probe and inspected the relevant callers. PGlite proves executed SQL behavior here, not Neon latency, provider acceptance or production concurrency.

A fresh local production build passed the existing bundle budgets:

| Existing budget measurement          | Gzip bytes |  Budget |
| ------------------------------------ | ---------: | ------: |
| Public entry static JavaScript graph |    121,860 | 150,000 |
| Studio entry static JavaScript graph |    377,519 | 400,000 |
| Shared public index stylesheet       |      8,172 |  16,000 |

The budget has coverage gaps. This same build has a further 3,580 gzip bytes of home-entry CSS and 90,702 gzip bytes in the main Studio stylesheet. The three desktop motion imports add 49,769 separately gzipped JavaScript bytes outside the public static graph. These are deterministic artifact sizes, not measured transfers, LCP, input latency or promised savings. Shared files are deduplicated when counting the additional motion graph. Raw inventories are `build-resources.json` and `motion-resources.json` in the ignored audit directory.

## First implementation pass

These findings identify avoidable work in current source. Priority reflects confidence, expected reach and change cost; real timing determines the final payoff.

### 1. Make Orders prefetch use the receiving cache key

[event-guests.tsx](../components/studio/event-guests.tsx), lines 383–391 and 428–437, builds Orders parameters as `scope, search, refundRequests, page, version`. [event-orders.tsx](../components/studio/event-orders.tsx), lines 57–63, builds `scope, search, page, refundRequests, version`. ReadCache keys the exact URL string. The default hover response therefore cannot populate the receiving key.

Use one canonical URL builder for hover, focus and mounted reads. Verify hover completion followed by a click makes one Orders GET in total and immediately renders the prepared response. Retain owner/event/filter/revision scope.

### 2. Prefetch the destination navigation actually restores

[studio-switcher.tsx](../components/studio/studio-switcher.tsx), lines 64 and 113, prepares a generic screen URL. Guests restores its event-specific subview, while [studio-prefetch.ts](../lib/studio-prefetch.ts), lines 57–65 and 211–222, reads only the URL view. Monitoring can restore Inbox or Contacts while screen preparation defaults to Posts. Reports hover can prepare attendance while the receiving Reports view restores payments.

Resolve the destination once and use it for both navigation and preparation. Replay Orders, Tickets and both report modes through Canvas and back; do the same for Monitoring Inbox/Contacts. Assert the exact receiving module and cache key were prepared. Do not widen account choices or prefetch writes.

### 3. Stop unchanged Chat content rerendering during scroll

[event-chat.tsx](../components/studio/event-chat.tsx), lines 353–360, creates a new scroll-state object on every event even when the bottom state has not changed. Its render walks every loaded message at lines 490–532. [chat-markdown.tsx](../components/studio/chat-markdown.tsx), lines 7–39, reparses unchanged assistant text without memoization.

Keep the previous state when the event, cache and bottom flag match; isolate and memoize immutable message/Markdown rendering. Use a React profiling build with 100 rich messages and accumulated history. Compare scroll, typing, markdown work and long tasks. Preserve the bottom control, live runs, voice messages, older-message loading and prepend anchoring. Virtualization should follow only if this simpler change leaves a measured list problem.

### 4. Return the saved Plan row directly

[event-operations-store.ts](../lib/event-operations-store.ts), lines 27–41 and 52–71, checks ownership by reading the entire Campaign, updates with `RETURNING event_id`, then reads that Campaign and the plan again. The probe confirms four database transports for an ordinary successful update.

Return the saved payload, revision and update time from the write. Retain the fallback read on no-update/conflict paths for exact lost-response replay. Narrow the ownership/archive projection where possible. Test archive/owner rejection, revision-zero creation, conflicts and canonical retries before measuring the actual browser-save path. The active-event database guards remain required.

### 5. Batch Contacts ownership registration

[social-audience.ts](../lib/social-audience.ts), lines 62–90 and 167–172, waits for a guarded UPSERT and a separate ownership SELECT for each provider item before moving to the next. Fifty accepted Contacts execute 100 database transports.

Use guarded UPSERT `RETURNING`, then batch validated observations. Deduplicate provider IDs before bulk conflict handling and preserve the provider's display order. Test foreign owner/profile rows, malformed IDs, duplicates and failures. Account/profile membership verification remains mandatory. Measure the end-to-end Contacts read with provider time recorded separately.

### 6. Validate nested assets once per request

[server.ts](../lib/server.ts), lines 70–75, validates private asset references during `readJson`. Organization routes repeat validation, and [event-conversation-store.ts](../lib/event-conversation-store.ts), line 115, repeats it for voice history. One owned organization logo receives two registry queries and two R2 HEADs in the probe.

Consolidate the duplicate boundary work or carry a request-scoped validated result. Direct store callers must retain validation. Test nested foreign assets, readiness, missing objects and every direct caller. Do not use a long-lived authorization/readiness cache. Voice vision can also reuse validated metadata before its bounded R2 reads.

## Loading, images and foreground requests

### 7. Defer hidden landing screenshots

[landing-page.tsx](../components/landing/rebuild/landing-page.tsx), line 85, sets every Studio screenshot to eager loading. Lines 177–187 mount all three feature panels, including hidden ones.

Keep the visible hero's priority, load the selected feature near the viewport, and prepare other tabs on hover/focus. Keep panels mounted after preparation. Verify cold-page image requests before scrolling and tab switching under a slower phone/network profile. Source proves eager activation; its contribution to LCP still needs a trace.

### 8. Restore the existing decorative-motion download policy

[use-landing-motion.ts](../components/landing/rebuild/use-landing-motion.ts), lines 179–187 and 258, starts desktop GSAP/ScrollTrigger imports after hydration and then imports ScrollSmoother serially. It respects desktop/reduced motion but omits the older load/idle and constrained-network policy in [use-ambient-motion.ts](../hooks/use-ambient-motion.ts) and [network-policy.ts](../lib/network-policy.ts).

Use the existing policy and begin the necessary modules together after the gate. The three modules add 49,769 gzip artifact bytes beyond the current static public budget. Verify hero painting before decorative activation and no decorative downloads when the policy excludes them. Native phone scrolling and all reduced-motion content must remain usable.

### 9. Gate Overview poster retention near the viewport

[studio-overview.tsx](../components/studio/studio-overview.tsx), line 109, retains every rendered preview immediately. The session cache begins the fetch before native image lazy loading can help. [library.tsx](../components/studio/library.tsx), lines 51–76, already uses near-viewport retention.

Apply that existing pattern to Overview. Test phone Overview with eight artwork events and Show more. Count asset requests, decoded memory and scroll behavior while preserving complete, uncropped previews and newest-completed-poster selection.

### 10. Share the authenticated image cache with attachments and export

[chat-images.tsx](../components/studio/chat-images.tsx), lines 71–79 and 139–145, uses raw private URLs for thumbnails and dialogs. [export.ts](../lib/export.ts), lines 22–63 and 101–123, has a separate unbounded base64 cache; an initial export loads image dimensions and then fetches bytes again. These paths bypass or duplicate the bounded session image owner.

Provide one bounded, account-cleared byte/blob resolver for these consumers. Preserve pending local previews, source ownership, upload retries and private-cache teardown. Check repeated thumbnail/dialog/export requests, decoded memory, account switches and actual PNG/SVG output. Evaluate original-byte PNG export only when requested dimensions and rendering semantics exactly match. ZIP compression of already compressed PNGs is a separate CPU profiling candidate.

### 11. Shorten public event read chains

[event-registration-store.ts](../lib/event-registration-store.ts), lines 232–266, serializes registration, held totals, organizer lookup and ticketing. [event-ticketing-store.ts](../lib/event-ticketing-store.ts), lines 101–102, further serializes counts and payment availability. After the reviewed registration supplies the event, these reads can share a coherent SQL snapshot or start independently.

Prefer a coherent joined snapshot where counts must agree. Also split saved ticket configuration reads from native counts-bearing reads: registration saves calculate counts they do not use. Preserve hidden-ticket codes, live holds, enabled-host/publication gates and checkout configuration. Display availability never replaces locked reservation checks.

### 12. Remove outbox dispatch from foreground response waits

[social-publishing.ts](../lib/social-publishing.ts), line 1232, waits for dispatch after listing results; its dispatcher can send 40 queue messages. [generation-jobs.ts](../lib/generation-jobs.ts), lines 438–449, waits for global dispatch before reading the current owner's recovery jobs.

Use the supported request background lifecycle and retain a durable scheduled fallback. Keep exact accepted-operation enqueue/replay recovery immediate. Test failed queue sends, interruption, concurrent refresh, stale leases and scheduled cancellation. Removing recovery or relying only on the existing cron would change correctness. Queue wait and foreground response time need separate traces.

### 13. Request only the Monitoring metrics the view uses

[social-publishing.ts](../lib/social-publishing.ts), lines 1324–1338, permits 200 posts with 365 snapshots each, a source upper bound of 73,000 metric rows. Compact [event-monitoring.ts](../lib/event-monitoring.ts), lines 24–29, uses the newest snapshot.

Add a typed latest/history mode. Keep full history for consumers that require it, and bound history by the requested interval plus any preceding cumulative baseline. Measure real response bytes, JSON time and rendering. Preserve missing-versus-zero values, cumulative deltas, account/event filters and sandbox labels. The upper bound is not an observed production payload.

### 14. Budget the activated resources and their styles

[check-performance-budget.mjs](../scripts/check-performance-budget.mjs), line 23, follows static imports; lines 48–59 count only the public index CSS. Activated dynamic desktop motion, the home CSS module and Studio CSS escape these checks.

Add separate budgets for the full public initial activation and cold Studio resource graphs, including associated CSS. Cross-check manifest inventories with browser resource entries. Keep genuinely deferred screen code outside initial budgets. The current main stylesheet is 90,702 gzip bytes and imports styles for optional/legacy screens; split those only after a trace establishes useful parsing/transfer savings and stylesheet ordering remains correct.

## Candidates that require representative profiles

### 15. Bound long histories and event lists

Chat accumulates history pages and renders every loaded message. The sidebar mounts active and settled event rows, including collapsed settled content. Profile realistic accounts and long conversations after eliminating unchanged renders. If mounted rows dominate, trial windowing with preserved keyboard focus, browser find, screen-reader access, scroll retention and older-message anchoring. API payload bounding and DOM bounding are separate concerns.

### 16. Reduce composer-driven shell work

[main.tsx](../components/studio/main.tsx), lines 3853–3855, updates both brief and Campaign on typing. [design-direction.tsx](../components/studio/design-direction.tsx), lines 82–90 and 358–363, measures textarea layout before paint when the brief changes. Profile actual input latency, component work and forced layout before moving state or changing sizing. Keep autosave, IME, keyboard submission, persistent voice/composer and drafts intact. File extraction alone does not reduce renders.

### 17. Check indexes and deep pagination at meaningful scale

[event-ticketing-store.ts](../lib/event-ticketing-store.ts), lines 164–173, uses indexed `checkin_code` or JSON admissions containment. Admissions has no containment index in the migration set. Guest/order substring searches and deep OFFSET paths can become costly; public discovery sorts by a start-time expression that differs from its index ordering.

Use real query plans for realistic 1,000/10,000/100,000-record fixtures before adding indexes. Compare admissions GIN with a normalized admission-code lookup and measure write/import costs. Evaluate keyset paging where arbitrary page-number jumps are unnecessary. Keep owner/event scope, status/search semantics and exact admission confirmation boundaries. Many existing ownership/inventory/payment indexes are already appropriate.

### 18. Measure queue wait and completion visibility separately

[worker.ts](../worker.ts), lines 73–93, handles publication messages serially within a five-message batch. Generation has its own one-message batch and two-consumer setting. Browser generation polls after a 1.5-second delay, and the idle recovery timer also checks periodically without a known job.

Measure enqueue-to-start, provider work, persistence and browser-visible completion separately. Trial publishing batch/concurrency changes with stub providers and matched total outstanding calls. Visibility-aware idle backoff must still recover immediately on foreground/reconnect. Durable push may improve result visibility only if it replaces repeated polling work with safe owner-scoped reconciliation and fallback. No source-only evidence justifies changing paid-call concurrency or the image backend.

### 19. Extend traces before changing infrastructure

[performance-trace.ts](../lib/performance-trace.ts) covers seven route classes and a limited stage set; sampling defaults to zero. Public event, social, ticketing/payment, voice, R2 and queue stages need visibility. Neon transport currently uses its own timeout rather than explicitly propagating read-request cancellation.

Use fixed safe labels and bounded stages with successful/failed counts. Verify actual Worker abort behavior before cancelling abandoned server reads. Accepted/ambiguous writes and durable jobs must retain their identities and recovery. Measure database locality and transport/execution separately before a placement, transport, push or database decision. Credentials, private inputs, event IDs/slugs and reasoning do not belong in diagnostics.

### 20. Remove an asset HEAD only where GET already supplies the needed metadata

[app/api/assets/[id]/route.ts](../app/api/assets/[id]/route.ts), lines 14 and 41, performs HEAD then GET for a plain asset download. A normal GET result may supply the same metadata without that extra request. Range/HEAD paths and readiness/owner checks require separate handling. Private no-store policy and the authenticated session cache are deliberate; global private-image caching would change account-disable and account-switch isolation.

## Coverage and established improvements

| Area reviewed                           | Paths traced                                                                                      | Relevant result                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Public landing/contact/SSR and assets   | landing rebuild, public experience, motion/network policy, layout and manifest                    | Eager hidden screenshots, decorative activation and budget coverage   |
| Studio shell/navigation                 | main, switcher, screen loaders, workspace, navigation, read cache and prefetch                    | Receiving-route mismatch; shell typing/CSS profiling candidates       |
| Plan/Guests/ticketing/public invitation | planning UI and stores, Orders, reports, registration/ticketing/public routes                     | Quiet task fix; duplicate read chains; exact cache keys               |
| Chat/voice                              | conversation pagination, Chat rendering/Markdown/images, composer, voice/orb and API paths        | Scroll render work; duplicate validation; voice startup needs traces  |
| Social/Share/Monitoring                 | audience, inbox, analytics, publishing, accounts, prepared media and native routes                | Serial observation registration; payload scope; foreground dispatch   |
| Ownership/persistence/payments/copy     | auth, server/Postgres, owner/workspace stores, payment/order/finance/copy stores and migrations   | Keep security/financial/receipt checks; query-plan candidates         |
| Storage/export/cleanup                  | private/public assets, registry, session images, export/image metrics and maintenance             | Duplicate bytes/metadata work; bounded private cache opportunities    |
| Generation/queues/tooling               | generation jobs/client, prompt/image transport references, Worker/config, package/build/CI checks | Existing generation contract preserved; queue/trace/budget candidates |

Current optimizations verified and excluded from new work include concurrent authentication/shell startup, lazy optional screens, exact-scope read caching, independent subscriber cancellation, 250 ms guest-search debounce, bounded poster image reuse, four-at-a-time asset checks, compact generation progress, native TypeScript checking and the lightweight social startup split. Several old performance documents describe earlier snapshots; they are not current findings.

The voice orb already limits drawing to 30 fps and stops under hidden/reduced-motion conditions. Fresh account eligibility checks, exact revision/ownership gates, capacity locks, immutable payment/publishing receipts and ambiguous paid-call recovery perform necessary work. This audit does not propose removing them or migrating React, Vinext, Postgres or the image provider.

## Verification and limits

- Passed: task recovery tests, desktop/phone task-move browser tests, independent scoped review, lint, native typecheck, fresh local build, current bundle budgets and browser-security scan.
- Full `npm test`: 1,175 passed, 1 failed out of 1,176. The isolated rerun reproduces `Unmocked dependency: ./screen-modules` in `tests/social-monitoring-scopes.test.mjs`, outside the changed Plan module.
- Full `npm run test:ui`: 161 passed, 10 failed, 1 did not run, in 19.5 minutes. Nine failures are in `tests/browser/public-workflows.spec.mjs`: white `#ffffff` on orange `#ff4500` at 3.44:1 contrast on `.public-event-primary`, below the 4.5:1 check. The audit does not weaken those checks or change the unrelated palette. The tenth failure is `task-move-feedback.spec.mjs` exiting at 0 ms with `Playwright detected inconsistent test.use() options` because that file sets `video: 'on'`. The same file’s isolated run passed all 4 tests, covering desktop light, phone dark, drag, and failure/retry.
- Saved desktop/phone PNGs and a short Playwright fixture video were inspected. T3 snapshot failed twice with `Preview automation snapshot timed out after 15000ms.` Its recording connection reported no available automation host; a retry did not complete. Media therefore comes from the repository's browser runner, not T3-native capture.
- Evidence uses local synthetic state and blocked real writes. No production performance, real login/provider/payment, physical device, real browser zoom, screen-reader or deployment acceptance is claimed.

For timing comparisons, first establish a frozen build and representative dataset. Record cold/warm entry, exact cached navigation, rich Chat scrolling/typing, asset-heavy saves and large Contacts/guest lists. Alternate baseline/candidate runs, check outputs and failures, retain at least five samples for small local comparisons, and report median/range. Collect enough field samples before claiming p95. Separate external provider time, queue time, SQL transport/execution, R2/JSON and browser work.

Methods used: pstack performance playbook and benchmark checklist; Matt Pocock bug diagnosis and independent code review; project TypeScript/type discipline; better-ui for stable interaction geometry; unslop. Child audits also applied pstack how within their read-only limits. The shared T3 workflow maintenance check was healthy with no local issues. Its snapshot does not certify every live capability.
