# Performance

## 12 October 2026 checkpoint

The [implementation report](PERFORMANCE-IMPLEMENTATION-2026-10-12.md) records the current targeted optimizations and stack trials. Studio loads sign-in and its shell concurrently through one shared code/CSS promise, includes Overview in the shell, and preserves authentication before private reads. Abandoned GET reads cancel without interrupting other subscribers or independent prefetches. Owned-asset validation uses batches of four after its owner/ready registry gate. Native TypeScript 7 is the default checker, with the legacy compiler API and dual CI checks retained. Request tracing is opt-in and uses fixed labels without account/event IDs or inputs.

In five alternating built-Worker runs per profile, cold Studio activation after the public page hydrated fell from a median 968.5 to 350.9 ms on desktop and 998.6 to 446.4 ms in the phone CPU-throttled fixture. The complete auth/shell/Overview graph fell from 402,953 to 364,086 gzip bytes. These are local synthetic-session measurements, not field or provider latency. The startup budget now counts that complete graph under the unchanged 400 kB cap.

No framework or database migration was adopted. TanStack, Convex, Compiler, Bun and alternative checker pilots remain isolated. See the report for measured limits and the existing dependency-audit release blocker. The measurements below retain their 24 September scope.


The implementation improves the existing React 19 / Vinext / Vite 8 / Cloudflare / Neon stack. It does not migrate the application to TanStack, Convex, Vite+, or Bun. The [stack analysis](PERFORMANCE-STACK-ANALYSIS.md) distinguishes tooling speed from user-visible latency; the changes here target actual downloads, rendering, repeated reads and interaction delays.

## Controlled slow-connection measurements

Three fresh Chromium contexts per version, 390 × 844 viewport, device pixel ratio 2, 1 Mbps download, 0.5 Mbps upload, 400 ms latency, and 6× CPU slowdown. Both versions use built local Workers behind the same gzip proxy. The baseline is the source snapshot taken before this performance pass, including the earlier session-read-cache work. Resources are observed until load plus three seconds. Numbers are medians, not production field percentiles or backend latency claims.

| Metric                   |    Before |   After | Reduction |
| ------------------------ | --------: | ------: | --------: |
| First contentful paint   |   3.832 s | 1.608 s |     58.0% |
| Largest contentful paint |   9.164 s | 5.692 s |     37.9% |
| Downloaded bytes         | 1,023,351 | 595,297 |     41.8% |
| JavaScript transfer      |   255,328 | 169,455 |     33.6% |
| CSS transfer             |    78,818 |  13,916 |     82.3% |
| Image transfer           |   530,756 | 275,764 |     48.0% |
| Font transfer            |   147,040 | 123,632 |     15.9% |

Home → contact remained immediate after hydration: median 35 ms before and 35 ms after to commit the open state and paint a frame. The intended 560 ms slide animation remains; this is not a claim that its animation completes in 35 ms. CLS stayed below 0.001 in these samples. There were no JavaScript errors. A first visit on this connection still has real transfer time; AI generation and uploads retain honest operation feedback.

The Studio entry and its static JavaScript dependencies shrank from 531,672 to 375,419 gzip bytes (29.4%). This is a build-graph measurement, not the total transfer for a complete session; optional screens still download when opened.

Ignored evidence: `work/performance-pass/` contains raw samples, browser checks, screenshots, exports and build/test logs. The final navigation comparison is in `work/performance-pass/browser-results.json`: cached desktop openings used no design read and took 30 ms, versus 282 ms with a synthetic 250 ms cold read. With a 390 px viewport and 4× CPU slowdown, the corresponding medians were 90 ms cached and 312 ms cold. These are laboratory fixtures, not customer telemetry.

## Public entry

- Public CSS contains public/authentication utilities and landing styles. `app/studio-theme.css` loads the Studio cascade with the editor; `app/studio-utilities.css` generates its separate Tailwind utilities. `app/theme-utilities.css` shares their theme mapping, and `app/brand.css` continues to own brand tokens. Studio brand overrides are in `app/brand-controls.css`. Register new source directories explicitly rather than returning to whole-repository CSS scanning. This follows [Tailwind's source configuration](https://tailwindcss.com/docs/detecting-classes-in-source-files#disabling-automatic-detection).
- The 25 commissioned marketing images have 320/640/1080 AVIF renditions, selected with `<picture>` and `srcset`. Existing WebP images remain the fallback. Renditions have content hashes and immutable caching. `npm run build:landing-images` rebuilds the assets and manifest with Sharp; it never reads private R2 objects or changes user posters.
- Only the center hero poster receives eager/high priority. Other images use native lazy loading and low priority. Hidden contact artwork waits until contact has been opened and then remains mounted for the return transition.
- GSAP/Lenis loads after the initial page download and an idle opportunity. Reduced-motion, Save-Data and slow-network clients do not automatically download the animation module; explicit Play still works. Hero content is never hidden again for an entrance fade after first paint. An unused monospace font is no longer preloaded.
- Public previews use native modal dialogs with native focus containment, Escape, focus restoration, backdrop dismissal and existing preview styling. Studio keeps Base UI. The home/contact tree remains mounted with native History API navigation.

## Studio reads and images

The [loading behavior contract](LOADING-STATES.md) covers cached design/profile/analytics reads, hover/focus preparation, concurrent destination reads and saves, and preservation of known content during refresh. Optional Monitoring, sharing, Settings, accounts and Organizations library code loads separately, with local boundaries that keep navigation mounted and import preparation on intent. The Organizations library uses the existing workspace index rather than issuing a new read for its code boundary.

Workspace navigation reuses an indexed revision for 30 seconds. Writes and explicit refresh still revalidate, and stale indexes revalidate on focus, visibility return or reconnect. A failed refresh retains the previous index. Revision/ownership checks remain on every mutation. This is not cross-tab instant synchronization.

Complete poster images and nearby gallery thumbnails share authenticated in-memory blob URLs. Concurrent consumers deduplicate reads, and revisiting a retained image requires no new image download even though private HTTP responses remain `no-store`. Source bytes never enter localStorage, IndexedDB, a service worker, or a public cache. The image cache targets 24 entries / 64 MiB; displayed images stay pinned until released, so active views may temporarily exceed those limits. Offscreen gallery cards release their image references. Leaving Studio clears reads, aborts pending image requests and revokes blob URLs. Different account instances never share these entries. Speculative full-image reads are skipped on slow/Save-Data connections; opening an image still loads it normally.

Complete posters use native SVG fitting without a separate dimension-probe download. Legacy layers retain measurement and typography behavior. Saved documents retain their canonical private asset URLs, and PNG/SVG exports still embed original image bytes.

## Durable generation

The first job read returns the immutable accepted source needed for recovery. Subsequent reads use `?view=progress`, returning only summary fields while queued/running. Successful and failed terminal responses still return the full source, operation, result/error and timing data. The client avoids replacing the transient canvas on every unchanged progress poll.

Expired-lease detection and the owner-scoped job read now share one PostgreSQL transaction/HTTP round trip. The fresh WorkOS/account authorization lookup remains separate: the ordinary poll path drops from three database HTTP round trips to two. Poll frequency and completion discovery timing are unchanged. Tests cover ownership, expired ambiguous leases, complete terminal recovery, idempotency and the no-second-paid-request rule. These changes do not accelerate the external image model itself.

## Event query access paths

Migration `0023` gives event lists and lookups indexed access instead of table scans:

- Guest, order and public-event text search use `pg_trgm` GIN expression indexes over the same lower-cased fields the queries match. Terms shorter than three characters still scan their scoped rows.
- Admission lookups split the check-in code and group admission branches with `UNION ALL`, so each branch uses its own B-tree or `jsonb_path_ops` index.
- Discovery, Orders and Finance accept an opaque `after` cursor, so a page seeks to its position instead of skipping offset rows. Discovery's continuous scroll requests every later page with its cursor; Orders and Finance use it for Next, and their direct page links without a cursor still use offsets. Discovery's live-event index bounds its work to events that have not ended. Its date filters add UTC seek bounds that cover every time-zone offset.
- Orders choose their 50-row page before aggregation. Finance totals and counts still cover every payment in the selected range, because they are report totals.

The expression indexes avoid rewriting rows, so no validation triggers fire during the migration. On a large production table, build the indexes `CONCURRENTLY` outside the transactional migration runner. `tests/query-complexity.test.mjs` checks that cursor pages match offset pages and that the planner can use each index.

## Verification and budgets

`npm run check:performance` checks gzip budgets for public JavaScript dependencies (150 kB), Studio dependencies (400 kB), and initial CSS (16 kB). CI runs it after the Cloudflare build. It complements the private-module/source-map guard; it does not replace browser performance measurement.

Verification includes the full automated suite, lint, typecheck, build, browser-security guard, slow-connection runs, desktop/phone/tablet Studio interactions, cached/offline design navigation, private-image deduplication/reset, actual PNG/SVG exports, and public previews/motion/contact behavior at desktop and 390/320 px. Fixtures intercept API writes and use synthetic images, with no paid generation.

A production release additionally requires matching the active Worker version to the build/deploy result, inspecting the served bundles, exercising live public behavior, and fresh owner-authenticated `/api/status` evidence for `verify:production -- --runtime-status`. Local fixtures or a public homepage cannot establish the live private generation configuration. Keep release evidence in ignored `work/`.
