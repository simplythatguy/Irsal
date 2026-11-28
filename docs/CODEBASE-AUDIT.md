# Luna codebase audit

Audit date: 2026-09-20. Baseline inspected: `c24b2ac` on local branch `staging`.
This was a read-only source/config/test/docs audit. The working tree already had
changes in `.env.example`, `docs/STATUS.md`, `lib/typesafe.ts`,
`tests/deployment-verification.test.mjs`, and `wrangler.local.jsonc`; I did not
modify or treat those edits as deployed-baseline evidence. I did not inspect
secrets, private `work/` evidence, package-lock, node_modules, generated assets,
live services, databases, R2, WorkOS, Cloudflare, or paid providers.

## Follow-through in this change

The staging retirement and documentation findings below are addressed by the current release: production-only Wrangler/deploy/verification tooling, local and production CI builds, an updated README/agent guide and current storage/provider instructions. Historical experiment records remain labelled as historical. The build warnings and large client chunks remain maintenance items; no application-wide refactor was part of this request. File/line references below describe the audited baseline, before these updates.

## Verification performed

- `npm test`: 376 passed, 0 failed, 0 skipped, 11.4 seconds. This is the
  mocked/offline suite selected by `package.json`, not an API fixture or live
  provider test.
- `npm run lint`: completed without reported diagnostics.
- `npm run typecheck`: completed without reported diagnostics.
- `npm run build`: completed. Vinext emitted the application and all listed API
  routes. Warnings: Vite future native config loader does not support the JSON
  import in `vite.config.ts:6`, Node reports deprecated `module.register()`,
  and some client chunks exceed 500 kB. Build output also said it used secrets
  from local `.env`/`.env.local`; these were not printed or inspected.
- No browser, authenticated API, queue, social-provider, or production
  verification was run. Therefore claims about deployed behavior, current
  balances, private corpus installation, live social compatibility, and
  production data are unverified here.

## What is implemented

### Public experience and contact

`app/page.tsx` and `components/landing/*` implement the single public landing
experience, static showcase art, motion/reduced-motion paths, feature sections,
caption examples, and private-studio entry. `app/contact/page.tsx` and
`components/landing/contact-screen.tsx` provide the separate animated contact
screen. `components/landing/public-experience.tsx` keeps home mounted for
reversible contact transitions. CSS is distributed across `app/landing.css`,
`app/brand.css`, and global/mobile styles.

### Auth, accounts, and settings

`lib/auth.ts`, `lib/auth-policy.ts`, `lib/request-user.ts`, `components/auth/*`,
and `app/api/auth/*` implement sealed WorkOS sessions, exact verified-email and
bound WorkOS-ID checks, email/Google sign-in, optional TOTP MFA, origin checks,
rate limits, profile/email/avatar/security changes, sign-out, and durable
account deletion. The schema and cleanup jobs are in `db/postgres/0000_initial.sql`
and the later migrations. Studio APIs use `withAuth`; the
social media fetch route is deliberately unauthenticated but requires an
owner-bound, expiring HMAC delivery grant (`lib/social-media.ts:66-128`).

### Campaigns, designs, canvas, chat, and assets

`components/studio/main.tsx`, `navigation.tsx`, `canvas-board.tsx`,
`poster.tsx`, `design-direction.tsx`, `image-comments.tsx`, `chat-images.tsx`,
`image-drop-target.tsx`, and related CSS implement campaign-group navigation,
multi-poster canvases, pan/zoom/touch tools, autosave, optimistic revisions,
undo/redo, queued pin/lasso comments, attachments, drafts, mobile layouts, and
export UI. `lib/document.ts`, `lib/canvases.ts`, `lib/workspace.ts`,
`lib/image-context.ts`, `lib/image-attachments.ts`, `lib/image-comments.ts`,
`lib/export.ts`, and `lib/svg.ts` define state, geometry, private image inputs,
and PNG/SVG/pack behavior. `app/api/campaign-groups`, `campaigns`, `designs`,
`assets`, and `workspace` provide owner-scoped persistence. New posters are
complete raster images; legacy layered documents remain read-only compatibility
paths.

### Generation, providers, Jev, and references

`app/api/generate/*`, `lib/generation-jobs.ts`, `lib/generation-job-client.ts`,
`lib/design-pipeline.ts`, `worker.ts`, and the generation SQL migration implement
idempotent durable jobs, queue delivery, leases, stale/ambiguous fail-closed
handling, private R2 results, reconnect polling, and revision-aware client
acknowledgement. `lib/poster-generation.ts`, `lib/poster-prompt.ts`,
`lib/image-provider.ts`, and `lib/runware-image.ts` route Sunburst for first/new
ideas and Flare for edits/formats, with bounded Astra text direction where
configured. `lib/typesafe.ts`, `lib/jev-checks.ts`, `lib/jev-assist.ts`, and
`app/api/assist/route.ts` provide text-only semantic assistance and bounded
commission checks. `lib/poster-taste*`, `lib/poster-art-direction.ts`, and
`lib/design-reference.ts` implement owner-scoped reference catalogs and
inference-time conditioning. Historical reconstruction/cleanup modules remain
in the tree for compatibility/tests; stale generation subroutes are still
present and should be treated as retired compatibility endpoints (the active
architecture docs say they return 410, but this audit did not invoke them).

### Copy and captions

`app/api/captions/route.ts`, `lib/copy-request.ts`, `copy-provider.ts`,
`caption-context.ts`, `caption-quality.ts`, and `event-content.ts` provide
bounded text-only copy generation, optional current-context lookup, event facts,
amendments, platform limits, and stale-caption detection. The source contract
excludes poster pixels, geometry, and full campaign payloads.

### Social accounts, publishing, analytics, and comments

`components/studio/social-*`, `app/api/accounts/*`, `app/api/publish/*`,
`app/api/social/*`, `lib/social.ts`, `social-publishing.ts`, `social-contract.ts`,
`social-state.ts`, `social-webhook.ts`, and migrations `0003`/`0004` implement
owner-scoped Postproxy groups, OAuth reservations, signed media URLs, immutable
revision-bound delivery receipts, queue retries/backoff, schedules/cancel,
analytics snapshots, deletion state, external deletion confirmation, webhooks,
and read-only supported-platform comments. `lib/social.ts:15-29` gates
configuration and requires a separate publishing queue and signing key. The
current route code therefore supports publishing when configured; README's
claim that `/api/publish` is always disabled is stale and should be checked
against the intended production configuration before being retained.

### Persistence, ownership, exports, and deployment

Neon PostgreSQL is the authoritative database (`lib/postgres.ts`,
`db/postgres/*`); R2 is private image storage (`lib/asset-storage.ts`,
`owned-assets.ts`). Owner checks cover campaigns/groups/revisions, nested asset
references, generated results, social receipts, and private taste catalogs.
Worker fetch, scheduled cleanup, generation queue, and publishing queue handling
live in `worker.ts`. `vite.config.ts`, `wrangler.local.jsonc`, `wrangler.jsonc`,
`scripts/deploy-cloudflare.mjs`, and `scripts/verify-staging-deployment.mjs`
define local and Cloudflare builds/deployment verification. GitHub Actions is in
`.github/workflows/checks.yml`.

## Historical baseline findings, before retirement

### High priority for the staging retirement

1. **Release instructions describe a retired workflow.** `README.md:7,101-112`
   instructs work on `staging`, testing `staging.irsal.ai`, and merging back and
   forth. `AGENTS.md:69-76` says the same. This directly conflicts with the
   requested local-development + `main` production workflow and can cause an
   agent to deploy or test the retired site.
2. **The repository still defines a complete staging Worker environment.**
   `wrangler.jsonc:66-125` declares `irsal-staging`, its custom domain, separate
   R2 bucket, generation/publishing queues, sandbox provider mode, and cron.
   `package.json:12-14` exposes `deploy:staging` and defaults
   `verify:staging` to the staging origin; `scripts/deploy-cloudflare.mjs:11-33`
   has a staging branch/name path; `scripts/verify-staging-deployment.mjs:8-24`
   defaults to `https://staging.irsal.ai`. These are concrete implementation
   surfaces to remove or rename as part of retirement, not documentation only.
3. **CI remains staging-triggered and builds staging.**
   `.github/workflows/checks.yml:3-7` runs pushes only for `staging` and PRs to
   `main`; lines `66-70` perform a second `CLOUDFLARE_ENV=staging` build. After
   branch removal, pushes to `main` will not get the intended equivalent trigger
   unless the workflow is changed.
4. **Environment/storage docs encode a second persistent data plane.**
   `docs/STORAGE.md:7-14,40-43`, `docs/STATUS.md:3,31-33`,
   `docs/ARCHITECTURE.md:11,108`, `docs/RUNWARE.md:16,28`, and
   `docs/POSTER-QUALITY.md:191` describe staging databases, buckets, keys,
   corpus installation and staging verification. README references appear at
   `README.md:28,42,73,77,144,150-183`. Root's rewrite needs to decide which
   local-vs-production distinctions remain (local R2/DB isolation, production
   secrets, and any historical experiment evidence) and label historical
   staging evidence explicitly.

### Medium priority maintenance and correctness risks

5. **Verification naming and semantics are staging-biased.** The only verifier
   is named `verify-staging-deployment.mjs`; production is an option flag and
   the default is staging (`scripts/verify-staging-deployment.mjs:8-14`). The
   verifier's browser-bundle checks are useful, but after staging removal its
   default would target a dead domain unless renamed/defaulted to production.
6. **Tests and historical fixtures hard-code the retired origin.** There are
   many unit fixture URLs in `tests/generation-jobs.test.mjs`,
   `tests/social-publishing.test.mjs`, `tests/home-route.test.mjs`, and
   `tests/image-design-route.test.mjs`, plus staging references in quality and
   landing research docs. Most are URL-string semantics rather than live calls;
   this was verified by the passing offline suite. They should be either
   changed to a neutral local/production origin or clearly marked historical so
   they do not imply a live staging dependency.
7. **Build warnings should be tracked.** `npm run build` succeeds, but emits the
   unsupported native-config-loader JSON import warning for `vite.config.ts:6`,
   a Node deprecation warning, and >500 kB client chunks. These are maintenance
   findings, not release blockers proven by this audit.
8. **Current product boundary is internally inconsistent.** README says
   automatic publishing is disabled at `/api/publish` (`README.md:24`), while
   the route enqueues publishing (`app/api/publish/route.ts:11-21`) and the
   implementation has full queue/provider logic (`lib/social-publishing.ts`).
   Runtime publishing is configuration-gated, not unconditionally disabled
   (`lib/social.ts:15-29`). The desired production state needs one authoritative
   statement.

### No confirmed source vulnerability found in this pass

The offline suite specifically passed owner isolation, auth/session refresh,
asset ownership, durable-generation duplicate delivery, stale revision checks,
signed media grants, webhook signature handling, social deletion races, and
provider error sanitization. I found no additional high-confidence security bug
without running authenticated/live services. This is a coverage statement, not
a claim that production is secure.

## Coverage and limits

The inventory covered 602 tracked files, including all app routes, landing/auth/
studio/social components, hooks, `lib/`, SQL migrations, scripts, tests, CI,
wrangler/Vite/package configuration, README, and active architecture/status
docs. Generated UI primitives, research images, font/catalog payloads, package
lock, node_modules, ignored work/private data, and historical research detail
were not individually reviewed. No live domain or deployed Worker was reached;
the five pre-existing working-tree edits were preserved and excluded from
baseline conclusions.

## Suggested rewrite map for root

Describe the product as a private two-account responsive web studio with a
public landing/contact surface, local Vinext/Miniflare development, and one
Cloudflare production Worker at `irsal.ai`. Keep the feature map above, the
Neon/R2/WorkOS ownership contract, complete-image Runware routing, durable
generation, text-only captions/Jev, export limits, social configuration gates,
and explicit unfinished work. Replace two-branch/staging deployment tables with
the actual `main` release path and local isolated DB/R2/API-test instructions.
Retain staging URLs only in historical evidence with dates and a clear
“retired” label, if they are needed for reproducibility.
