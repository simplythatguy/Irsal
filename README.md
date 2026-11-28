# Irsal

**Describe an event in one sentence. Irsal fills its page, makes its poster, shares it to your channels, invites and messages guests, and runs the door.**

Irsal combines a public landing/contact experience with a private design studio for two approved accounts. The application runs on [irsal.ai](https://irsal.ai); development runs at [localhost:3000](http://localhost:3000). `main` is the production branch. There is no hosted staging environment.

For coding agents, start with [AGENTS.md](AGENTS.md). For the current code inventory, audit findings and verification limits, see the [Luna codebase audit](docs/CODEBASE-AUDIT.md).

## What the application does

- **Events and organizations:** an Organization (`CampaignGroup` internally) owns optional teams and Events (`Campaign` internally); an event can belong directly to its organization. Each event holds one continuous conversation and up to 12 independent posters (`DesignCanvas`). New events require an owned active organization.
- **Complete poster generation:** Runware Sunburst High creates first posters, new ideas, edits and format adaptations. Flare, direct OpenAI images and FLUX are rejected. Lettering remains part of the image.
- **Chat and references:** type a brief, paste/select/drop PNG, JPEG or WebP references, or queue pin/lasso comments. Images remain attached to saved messages and open in a preview dialog. Attachments and comments reach generation only on Send.
- **Durable generation:** PostgreSQL stores the exact source revision and job before Cloudflare Queues runs the bounded prompt and single image request. Results survive a closed browser and reconnect, then save through the existing revision and undo flow.
- **Home:** one list of every event you host, grouped by day, with each event's poster and one live number (Draft, 42 going, 28 of 42 in, 118 came). Past events collapse at the bottom. Inbox and Settings sit beside it in the top bar.
- **One event page for guests and hosts:** guests at `/e/:slug` and hosts at `#event/:id` see the same page. Only the status line and the main button change. Guests Register, Accept an invitation, join the waitlist or open My ticket. Hosts Publish, Share, Check in or Run it again, with Invite, Message and Manage beside the main button and the next Plan task below it. View as guest shows exactly what is public.
- **Create from one sentence:** New event opens Create, a new event page filled with defaults and one large field. A sentence, typed or spoken, fills the name, date, place, tickets and a first plan, and makes one poster. Publish opens the native review. Empty input creates nothing.
- **Chat and voice everywhere on the event:** the composer sits at the bottom of every host event screen and opens the event's one conversation as a sheet. Agent work never navigates on its own. Poster shows exactly one centered complete poster; `+` creates one explicit additional size.
- **Manage and Inbox:** Manage is one grouped list of every other event tool (details, tickets, questions, page, discounts, orders, posts, emails, sessions, hub, reports, copy, repeat dates, archive, delete). Inbox holds Messages, Activity and Contacts across accounts; its icon shows an orange dot when something is unread.
- **Plan and Guests:** Plan holds a Kanban checklist (To do, In progress, Done), templates, run of show, budget and notes. Guests has List and Scan: live filters, the guest sheet, explicit check-in and a camera scanner that only looks up tickets. The reviewed public page (`/e/:slug`) keeps capacity locks, hashed management tokens, explicit waitlist promotion and formula-safe CSV.
- **Invite and Message:** Invite sends reviewed invitations to exact people; each carries its own accept/decline capability under the same capacity lock as registration. Message sends one reviewed email to a chosen group of guests (Going, Checked in, Not checked in, Waitlist or Invited) and reports sent and delivered counts from provider receipts. Both stay disabled until a verified sender is configured, and Chat cannot prepare or send either.
- **Ticketing and payments:** configurable ticket types, mixed orders, per-attendee forms, QR admission and explicit check-in. Each organizer connects their own Stripe Standard account; price snapshots, atomic holds, signed webhooks and native refunds apply. Checkout stays disabled until verified.
- **Astra and Jev:** bounded text-only `POSTER_PROMPT_MODEL=gpt-6-astra` Fast commissions visual direction for new posters/new ideas. TypeSafe Jev supplies bounded text judgments for routing, branding checks, suggestions and search; it never authorizes writes or certifies image quality. General Chat uses `gpt-6-luna` low/Fast; every GPT text request uses Fast. Voice uses Grok Voice 3, with GPT-Live as fallback; see [Models](#models).
- **Private reference library:** new posters can draw on up to three images from a curated, owner-scoped library that sets the quality bar. The hosted library stays private and outside this repository. Reference images aren't accepted as contributions: one weak image lowers the quality of every poster it's matched with. Without an installed library, posters generate without references. Explicit image attachments and ordinary edits skip the library. This is reference conditioning, not model training. See [why the library is private](docs/POSTER-QUALITY.md#why-the-reference-library-is-private).
- **Captions and export:** generate text-only, platform-bounded captions from current event facts, detect stale captions, and download original complete images as PNG, event pack, SVG utility or YouTube thumbnail JPEG. Self-contained SVG remains an internal rendering/export utility.
- **Social publishing:** connect Instagram, WhatsApp, X, YouTube, LinkedIn, Discord, Slack and TikTok through Zernio/native capability gates; historical Postproxy records stay readable without widening the chooser. Select media/accounts/post types, review captions, publish or schedule, and track durable destination receipts. YouTube is thumbnail-only; WhatsApp targets owned contacts/groups; Slack/Discord target channels. Failed-only retries and scheduled cancellation preserve idempotency. Posts to X, LinkedIn, WhatsApp, Discord and Slack carry the published event link with a per-post `?via=` token, so the host sees how many guests each post brought.
- **Post management:** event-scoped receipts (`designId`) in Manage → Posts, with per-post Going and Checked in, plus account-level Messages and Contacts in Inbox. View supported engagement metrics, sync publication status, request supported platform deletions, confirm external removals, hide deleted receipts and use capability-gated comment reply/moderation. Provider support and missing metrics are represented explicitly; sandbox engagement is labelled.
- **Private accounts:** WorkOS email/Google sign-in, authenticator MFA, cropped profile photos, verified email/security changes and durable account deletion. Access stays restricted to the approved identities and their own data.

The public root is a landing page, with a separate animated `/contact` screen. Studio opens to Home after sign-in through `/#studio`, `#events`, `#event/:id`, `#inbox`, `#settings` and existing editor hashes, which redirect to their new places; there is no public studio-entry button. Editor navigation uses hashes rather than separate page routes. [Redesign](docs/REDESIGN.md) maps every screen and legacy hash.

## Stack and code map

| Area            | Implementation                                                                                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application     | React 19, TypeScript, Vinext / Vite 8; compatible `next/*` imports on Cloudflare Workers                                                                                |
| Interface       | Tailwind 4, Base UI / shadcn, Lucide and custom studio CSS                                                                                                              |
| Persistence     | Neon PostgreSQL via parameterized queries and ordered SQL migrations; private R2 for images                                                                             |
| Background work | Separate generation and publishing queues; scheduled cleanup and delivery reconciliation in `worker.ts`                                                                 |
| Authentication  | WorkOS, approved-account checks, sealed sessions and owner-scoped APIs/assets                                                                                           |
| AI              | Runware Sunburst images, gpt-6-astra Fast art direction, gpt-6-luna Fast chat, Grok Voice 3 (GPT-Live fallback), TypeSafe Jev, Grok 4.7 research; see [Models](#models) |
| Tooling         | Node tests, TypeScript (native + legacy), Oxlint, Oxfmt, Playwright UI and optional Python dataset/training tools                                                       |

| Directory / file                                                | Purpose                                                                                                          |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `app/`                                                          | Public routes, protected APIs, layout and styles                                                                 |
| `components/landing/`, `components/auth/`, `components/studio/` | Public experience, account UI and studio                                                                         |
| `hooks/`                                                        | Workspace, event persistence, agent, voice, keybind and viewport state                                           |
| `lib/`                                                          | Document contracts, generation, providers, ownership, event/ticketing/payments/monitoring/voice/share and export |
| `db/postgres/`                                                  | Authoritative checksummed migrations (production is verified through `0029`; `0030` and `0031` await release)    |
| `worker.ts`, `vite.config.ts`, `wrangler*.jsonc`                | Workers handlers, local emulation and deployment bindings                                                        |
| `tests/`, `scripts/`                                            | Verification, deployment, migrations and offline quality tooling                                                 |
| `docs/`                                                         | Architecture, provider contracts, status and historical research                                                 |

This is not a stock Next.js server or a separate Express application. The Sites Vite plugin is legacy build plumbing; Cloudflare is the production target. Historical layered-document/reconstruction modules remain for compatibility and research, not the active poster-generation pipeline.

## Models

Each job uses the model below. These are the models production runs today ([wrangler.jsonc](wrangler.jsonc) and the code defaults); local defaults are in [.env.example](.env.example). Where a setting is listed, you can change it; the others are fixed in code.

| Job                                                 | Model                                                                                | Setting                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Event chat and the task agent behind chat and voice | `gpt-6-luna`, low reasoning, Fast                                                    | `STUDIO_AGENT_MODEL`, `STUDIO_AGENT_SERVICE_TIER`          |
| Read-only helper agents (up to 3 per turn)          | `gpt-6-luna`, low reasoning, Fast                                                    | fixed                                                      |
| Spoken conversation                                 | Grok Voice 3 (`grok-voice-latest`, voice `carina`)                                   | `XAI_VOICE_MODEL`, `XAI_REALTIME_VOICE`, or `XAI_AGENT_ID` |
| Voice fallback without an xAI key                   | GPT-Live (`gpt-live-1`, voice `marin`)                                               | `OPENAI_VOICE_MODEL`, `OPENAI_REALTIME_VOICE`              |
| Spoken navigation ("take me to the run of show")    | TypeSafe Jev, then `gpt-6-luna` low if Jev is unsure or off                          | fixed                                                      |
| Looking at images shared during voice               | `gpt-6-luna`                                                                         | fixed                                                      |
| Poster art direction (four concepts per new poster) | `gpt-6-astra`, medium reasoning, Fast                                                | `POSTER_PROMPT_MODEL`, `POSTER_PROMPT_SERVICE_TIER`        |
| Poster images, edits and new sizes                  | Runware Sunburst High (`openai:gpt-image@2.5-sunburst`)                              | `RUNWARE_IMAGE_MODEL`, `RUNWARE_IMAGE_EDIT_MODEL`          |
| Captions and copy                                   | `gpt-5.6-luna` when an OpenAI key is set; otherwise `gemini-3.8-flash`, low thinking | `COPY_PROVIDER`, `OPENAI_MODEL`, `GEMINI_COPY_MODEL`       |
| Routing, branding checks, suggestions and search    | TypeSafe Jev (`jev-1.13.0`)                                                          | `TYPESAFE_MODEL`, `TYPESAFE_MODE`                          |
| Public web research                                 | Grok 4.7 with web search, low reasoning                                              | fixed                                                      |

Every GPT text request uses the Fast service tier (`OPENAI_SERVICE_TIER=fast`). Poster quality also depends on the private reference library (`POSTER_TASTE_RELEASE`); without it, posters generate without references. See [why the reference library is private](docs/POSTER-QUALITY.md#why-the-reference-library-is-private).

## Run locally with no keys

You can run the whole app on your machine without any accounts or API keys. Use Node.js 22.13 or newer and [Bun](https://bun.sh) for installing dependencies.

```sh
bun install --frozen-lockfile
npm run dev:offline
```

Open http://localhost:3100/#studio and choose **Continue with Google**. You can also enter `organizer@example.com` with any 6-digit code. The first run adds a sample organization and an event with a poster.

Offline mode replaces each external service with a local stand-in:

| Service                            | Offline behaviour                                                                                                                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database                           | PGlite, an embedded PostgreSQL. The same migrations apply unchanged.                                                                                                                                  |
| Sign-in                            | A local session for `organizer@example.com`. It works only on `localhost`.                                                                                                                            |
| Posters                            | A plain poster with the event name, date and venue, drawn locally after a short delay. It runs through the real generation queue and storage.                                                         |
| Chat, captions and poster planning | Fixed replies. A message about a poster starts one. A message about a plan or tasks adds tasks.                                                                                                       |
| Social accounts                    | Sandbox accounts that connect, publish, schedule and report metrics. They are labelled Sandbox.                                                                                                       |
| Voice, payments and email          | Off.                                                                                                                                                                                                  |
| Maps                               | Off, so places are text only. To use the real 2D/3D picker, start with your own key: `GOOGLE_MAPS_BROWSER_KEY=… GOOGLE_MAPS_KEY_MODE=demo npm run dev:offline`. Maps load from Google in the browser. |

The devcontainer works with a local Docker host. GitHub Codespaces is not supported, because the local sign-in works only on `localhost`.

Offline data is stored in `.wrangler/offline/`, apart from the regular `.wrangler/state/`. To start again from empty, stop the server and delete `.wrangler/offline/`. Set `PORT` to use a different port. To add the sample event again, run `npm run dev:seed` while the server is running.

Offline mode ignores your `.env` files and refuses to start while a `.dev.vars` file exists. It also blocks every request to a service it does not replace, so it never uses a paid provider. Production builds leave out the offline code, and `npm run check:browser-security` checks this after a build. The offline code lives in [lib/dev-offline/](lib/dev-offline/install.ts) and [scripts/dev-offline.mjs](scripts/dev-offline.mjs).

## Run locally

Use **Node.js 22.13 or newer** and [Bun](https://bun.sh) to install dependencies; `npm run` scripts work as usual. The repository has no `package-lock.json`, so `npm ci` fails. If `.env.local` already exists, preserve it. Otherwise copy [.env.example](.env.example) and configure private credentials before using the studio.

```sh
bun install --frozen-lockfile
npm run db:init
npm run dev
```

Open **http://localhost:3000**. Use `npm run dev`, not `next dev`. Vinext and Miniflare emulate both queues and private R2 locally. Images persist in ignored `.wrangler/state/`; never reset that directory in a working checkout.

| Private configuration                                          | Purpose                                                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                 | Restricted runtime connection to an isolated local database                                                    |
| `DATABASE_MIGRATION_URL`                                       | Owner connection to that same database, used only for migrations                                               |
| `WORKOS_API_KEY`, `WORKOS_CLIENT_ID`, `WORKOS_COOKIE_PASSWORD` | Test sign-in environment and a separate local cookie secret                                                    |
| `RUNWARE_API_KEY`                                              | Sunburst image generation (generate, edit and adaptations)                                                     |
| `OPENAI_API_KEY`                                               | Astra art direction, Luna chat and configured OpenAI text features                                             |
| `OPENAI_SERVICE_TIER`                                          | Fast for every GPT text request                                                                                |
| `POSTER_PROMPT_MODEL`, `POSTER_PROMPT_SERVICE_TIER`            | `gpt-6-astra` + `fast` for new posters/new ideas                                                               |
| `STUDIO_AGENT_MODEL`, `STUDIO_AGENT_SERVICE_TIER`              | `gpt-6-luna` + `fast` general Studio assistant                                                                 |
| `OPENAI_VOICE_MODEL`, `OPENAI_REALTIME_VOICE`                  | GPT-Live WebRTC voice fallback (server exchanges SDP, key stays private)                                       |
| `XAI_API_KEY`, `XAI_VOICE_MODEL`, `XAI_REALTIME_VOICE`         | Grok Voice 3 WebSocket voice (`grok-voice-latest`, default voice `carina`; server mints ephemeral token)       |
| `XAI_AGENT_ID`                                                 | Optional preconfigured xAI Voice Agent (`agent_...`); console owns prompt/voice, app attaches native-task tool |
| `GEMINI_API_KEY`                                               | Gemini caption/copy features                                                                                   |
| `TYPESAFE_API_KEY`                                             | Optional Jev text assistance                                                                                   |
| `SOCIAL_PROVIDER`, `ZERNIO_API_KEY`, `ZERNIO_PROFILE_ID`       | Zernio social connections (`sandbox` locally)                                                                  |
| `ZERNIO_WEBHOOK_SECRET`, `ZERNIO_SANDBOX_OWNER_ID`             | Zernio webhook verification and local sandbox identity                                                         |
| `GOOGLE_MAPS_BROWSER_KEY`, `GOOGLE_MAPS_KEY_MODE`              | Restricted browser Maps/Places key; demo locally, provisioned in prod                                          |
| `STRIPE_MODE`, `STRIPE_SECRET_KEY`, `STRIPE_CONNECT_CLIENT_ID` | Organizer-owned Stripe Standard OAuth (test/live separate)                                                     |
| `STRIPE_PUBLIC_BASE_URL`, `STRIPE_WEBHOOK_SECRET`              | Stripe callback/webhook origins and verification                                                               |
| `STRIPE_TICKETS_ENABLED`                                       | Keep `false` until verified; checkout stays disabled otherwise                                                 |
| `POSTPROXY_API_KEY`, `SOCIAL_MEDIA_SIGNING_KEY`                | Legacy sandbox connections/publishing (readable only)                                                          |
| `POSTPROXY_WEBHOOK_SECRET`                                     | Signature verification when a webhook is configured                                                            |

Production's generation recipe is versioned in [wrangler.jsonc](wrangler.jsonc); local defaults live in [wrangler.local.jsonc](wrangler.local.jsonc) and [.env.example](.env.example). Local uses `SOCIAL_PROVIDER=zernio` with sandbox social publishing. Provider keys and environment files are server-only and Git-ignored. Hosted Worker secrets are configured separately from local files and build variables.

`npm run db:init` applies and checksum-verifies migrations. It does not seed or re-enable accounts. Sign-in requires an existing approved account with its current verified email and bound WorkOS identity; missing credentials never open access. A private reference release also requires its catalog, image objects and ownership registrations in the selected database/R2 environment. A release name alone does not install the library.

The local environment provisioned and verified on 20 September 2026 uses `irsal_local`, with its own restricted runtime role in the retained development Neon project (historically named `irsal-staging`). It is separate from both production and the former staging database. Event migrations `0008` (workspace/teams/defaults/pins), `0009` (audio favorites), `0010` (conversation), `0011` (operations), `0012`–`0018` (ticketing/discovery/orders/payments/links) and `0019` (agent runs) are applied to `irsal_local` only. The 11 October event product remains local and unreleased. See [storage and isolation](docs/STORAGE.md) before changing connections.

## Develop and verify

Develop and test locally. `main` is the only long-lived GitHub branch and deploys the public website. A temporary review branch may be used for a PR; remove it after merging. Do not recreate a staging branch, Worker or domain.

Before releasing a normal source change:

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

The unit suite uses mocked providers and isolated fixtures; it requires no paid AI calls. GitHub Actions checks pushes to `main` and PRs targeting `main`, builds both production and local configurations, and runs the Python data/training mechanics suite. Review changes and pass local checks before pushing to `main`, because Cloudflare Builds can deploy that push independently of GitHub Actions.

`npm run test:api` writes fixtures to a running localhost server. Use a separate temporary Neon branch/database and `IRSAL_STATE_PATH`, with AI/social credentials unset. Never run these tests against the working local or production database. See [verification details](docs/ARCHITECTURE.md#verification).

For optional offline dataset tests, use Python 3.11:

```sh
python -m pip install -r scripts/poster-quality-requirements.txt
npm run test:poster-training
```

## Production deployment

| Cloudflare resource / Builds setting | Value                                               |
| ------------------------------------ | --------------------------------------------------- |
| Worker                               | `irsal-studio`                                      |
| Custom domains                       | `irsal.ai`, `www.irsal.ai`                          |
| GitHub production branch / root      | `main` / `/`                                        |
| Private R2 bucket                    | `irsal-studio-files`                                |
| Generation / publishing queues       | `irsal-generation` / `irsal-publishing`             |
| Build command                        | `bun run lint && bun run typecheck && bun run test` |
| Deploy command                       | `bun run deploy:cloudflare`                         |
| Build variable                       | `NODE_VERSION=22.23.2`                              |

Keep non-production branch builds disabled. The deploy script builds with production bindings before uploading; `npm run build` and `npm start` alone are local operations. The production runtime URL and service credentials belong in Worker secrets. Keep the database-owner migration URL off the Worker.

Apply pending migrations with an explicitly selected production `DATABASE_MIGRATION_URL` before a release that needs them. For an authorized manual deployment:

```sh
npx wrangler login
npm run deploy:cloudflare
npm run verify:production
```

After **every deployment or Worker-secret update**, compare the active Worker version with the Version ID from the successful build/deploy output. The verifier fetches the actual browser bundles and rejects the retired reconstruction pipeline; a healthy homepage alone is insufficient.

For a release, also capture a fresh authenticated `/api/status` response in an ignored file with the envelope `{ "origin": "https://irsal.ai", "checkedAt": "<ISO timestamp>", "status": { ... } }`, then run:

```sh
npm run verify:production -- --runtime-status work/production-runtime.json
```

Without that evidence, the verifier reports `runtimeVerified: false`; browser-bundle checks do not establish provider configuration. Verify an installed owner's reference catalog and image hashes separately. Deploying code never copies designs, uploads, account records or private reference data.

## Limits and deeper documentation

Posters are complete images: rendered lettering cannot be edited as native text. Additional aspect ratios are explicit one-at-a-time generation actions. The generation pipeline has no post-image reconstruction or automatic visual-review loop; a returned image is not proof of quality.

Public share links, portable editable-project bundles, CMYK prepress and native mobile binaries are not implemented. PNG export is RGB, including A4 at 300 dpi. Social actions/metrics/comments depend on platform and provider support. The current private reference collection does not establish a trained personal preference model or human-validated general quality; see the frozen experiments and limitations in the quality documentation.

| Need                                          | Documentation                                                                                                                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Find task entry points and invariants         | [Agent guide](AGENTS.md)                                                                                                                   |
| Event product, Studio contract and UI         | [Redesign](docs/REDESIGN.md), [Event product](docs/EVENT-PRODUCT.md), [Event Studio](docs/EVENT-STUDIO.md), [Studio UI](docs/STUDIO-UI.md) |
| Ticketing parity and payments                 | [Eventbrite parity](docs/EVENTBRITE-PARITY.md), [Event payments](docs/EVENT-PAYMENTS.md)                                                   |
| Chat agents, loading and publishing           | [Chat agent](docs/CHAT-AGENT.md), [Loading states](docs/LOADING-STATES.md), [Zernio migration](docs/ZERNIO-MIGRATION.md)                   |
| Architecture and verification                 | [Architecture](docs/ARCHITECTURE.md)                                                                                                       |
| Implemented features and limitations          | [Status](docs/STATUS.md)                                                                                                                   |
| Current inventory and audit findings          | [Luna codebase audit](docs/CODEBASE-AUDIT.md)                                                                                              |
| Database, ownership and environment isolation | [Storage](docs/STORAGE.md)                                                                                                                 |
| Images, prompts and reference learning        | [Runware](docs/RUNWARE.md), [Poster quality](docs/POSTER-QUALITY.md)                                                                       |
| Branding and semantic assistance              | [TypeSafe](docs/TYPESAFE.md)                                                                                                               |
| Publishing, receipts, analytics and comments  | [Social publishing](docs/SOCIAL-PUBLISHING.md)                                                                                             |
| Clipboard, drops and message images           | [Image attachments](docs/T3-ATTACHMENTS.md)                                                                                                |
| Copy and event synchronization                | [Copy/event boundary](docs/COPY-INPUT-AND-EVENT-SYNC.md)                                                                                   |
| Asset attribution                             | [Assets](docs/ASSETS.md)                                                                                                                   |

`poster:ingest`, `poster:annotate`, `poster:compile`, `poster:benchmark` and `poster:evaluate` support offline quality research. Paid generation benchmarks are a separate, explicit workflow. Keep credentials, private corpora, images, model artifacts, browser evidence and experiment output under ignored local paths such as `work/`. Historical staging measurements remain evidence of those dated experiments, not instructions for a hosted environment.

## Licence and contributing

Irsal is free software under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a network service, you must offer its users the source of that version. The Irsal name and logo aren't licensed under the AGPL. [Open source](docs/OPEN-SOURCE.md) explains what stays private, including the poster reference library, and why. [Provenance](docs/PROVENANCE.md) lists the source and licence of every tracked image and the dependency licences.

Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request: features need approval first, each pull request solves one problem, and reference images aren't accepted. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
