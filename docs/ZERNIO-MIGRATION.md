# Zernio migration research

Research and local implementation: September 26, 2026. **The local application
uses Zernio; production has not been migrated.** Historical Postproxy receipts
retain their original provider. The assessment below covers every API family;
it is broader than the implemented features and is not a claim that every
endpoint is exposed in Studio.

October 3 Share update: the current official OpenAPI was checked at version
**1.210.1**. New connection/Share choices are restricted to Instagram,
WhatsApp, X, YouTube, LinkedIn, Discord, Slack and TikTok; older receipts remain
readable. Instagram supports image posts, carousels and Stories; TikTok photo
posts/carousels; YouTube thumbnails are download-only. No Community/video
upload control is exposed. See the current flow and safety details in
[SOCIAL-PUBLISHING.md](SOCIAL-PUBLISHING.md#current-share-contract-october-3-2026).

The shared credential transport now also resolves exact WhatsApp conversations,
checks reply windows and sends one immutable queued image message. An
ambiguous send is never replayed because successful-only provider idempotency
does not protect an unknown first attempt. TikTok Business Commercial Music
Library reads, bounded previews and owner-scoped favorites use the existing
account transport. Apply `0009_share_audio_favorites.sql` before favorites.
Provider credentials, eligibility and real delivery have not been newly tested.

Current API limitations: Instagram location IDs need a Facebook Page lookup,
which Zernio does not offer; the precise-pin map cannot substitute for it.
TikTok location and own-audio/range options require video. Instagram audio
configuration is for Reels; image Story music is not assumed. Those controls
remain hidden. Slack selects its channel through its connected account;
Discord selects a validated text or announcement channel.

## Implemented locally

- Provider-aware accounts, hosted connections, immutable publishing receipts,
  per-platform destination options, local scheduling and calendar, safe
  cancellation, failed-only retry, supported destination deletion, signed
  webhooks and account-deletion cleanup. The new picker offers the eight
  requested networks above. Historical provider records retain their original
  platform capabilities and identity.
- Unified inbox with search of loaded threads, pagination, thread drafts,
  text/JPEG/MP4 replies, approved WhatsApp templates, archive/read controls,
  owner-bound media URLs and durable ambiguous-send receipts.
- Account insights: daily engagement, follower history, best times, frequency,
  decay, supported demographics and inbox volume/response-time observations.
  Missing or unsupported data stays unavailable; loaded data can be exported.
- Audience contacts, tags/notes/opt-out edits and CSV export; draft announcements
  and reminder sequences, explicitly selected recipients, review/send/schedule,
  pause/cancel and delivery/enrollment history; Instagram/Facebook keyword
  replies; existing workflow monitoring and activation/pause.
- Supported post-comment replies, likes, moderation and explicit deletion,
  protected by short-lived signed action grants and immutable delivery ownership.

## Verification and remaining scope

The full mocked regression suite passes 465 tests. The expanded Zernio suite
passes 19 tests, including signed media, comment grants, audience ownership, webhook hints,
concurrent batches, duplicate consumers and ambiguous-send handling. Build,
typecheck, lint and bundle budgets are release gates, not proof of live platform delivery. Browser UI fixtures
are synthetic and must never be described as audience engagement. Mobile
Inbox draft isolation and double-click suppression were exercised in the shared
browser. Account insights and contact dialogs were checked at 320px/390px;
visual inspection caught and corrected dialog field/footer spacing. A simulated
interrupted template send survived closing/reopening its dialog; checking the
saved receipt did not issue a second write.

The activated WhatsApp sandbox received one start template and one labelled
text test; provider reads confirmed both as read. On September 26 at 20:09 UTC,
the receipt check observed the inbound reply. A separate live call through
Irsal’s inbox adapter read the exact “Irsal test received” message, three total
messages, and an open reply window. This initially used an isolated fixture owner/database with the real Zernio
transport. Subsequent authenticated browser verification is recorded below.
No duplicate outgoing test message was observed.

Instagram **@irsal.ai** was subsequently connected to Default. On September 26,
Irsal’s real Zernio request builder, create/read transport and receipt normalizer
published one clearly labelled [integration test](https://www.instagram.com/p/Ddw4ry1Fq6d/).
The initial receipt was `processing`; a later authoritative read confirmed
`published` and the permalink. The shared browser opened the native Instagram
post and confirmed @irsal.ai, the exact test caption, and the image alt text.
A private on-disk ledger prevents the live smoke
script from submitting another post. The JPEG was uploaded through Zernio’s
presigned media endpoint. This verifies the provider adapter, not Irsal’s full
browser → queue → signed R2 media flow. That end-to-end publication test remains
outstanding; localhost media URLs are not reachable by the provider.

Live account discovery, follower availability, and all five audience lists
(contacts, broadcasts, sequences, keyword replies and workflows) were read
successfully through Irsal’s adapters with isolated fixture storage. Audience
lists were empty. Post analytics and daily engagement were not yet populated;
no engagement values were fabricated. Moderation, platform-specific publishing
options on other networks and production WhatsApp automations remain unverified.
Production secrets, webhook registration and deployment have not been changed.

After the owner signed in, authenticated browser testing exposed a Workers-only
transport bug: `redirect: "error"` is unsupported by workerd. The transport now
uses manual redirects and rejects 3xx responses without forwarding credentials.
A real Miniflare regression test covers both successful reads and redirect
rejection. The authenticated Inbox loaded the sandbox thread and the expected
incoming reply. One labelled message sent from the actual composer reached
`delivered`, then `read`, with an accepted durable operation receipt. Accounts
showed Instagram @irsal.ai as connected; account insights and Audience loaded
without errors. Native sidebar inspection caught a fixed footer height that
hid controls after adding tools; its height now follows its content. Inbox
refreshes visible threads every 15 seconds and on focus, preserving drafts and
loaded history; accepted sends show a waiting notice until provider echo arrives.
Empty demographic buckets no longer render blank headings. The authenticated
conversation also fit at 390px without horizontal overflow; an unsent test draft
remained intact while the thread stayed open and was cleared after verification.

The following assessed extensions are not implemented: contact CSV import,
reusable destination sets/recurring queues, external-post import and caption
editing, message reactions/edit/delete, reviews and mentions, workflow
creation, WhatsApp Flows, ad promotion and first-party conversion attribution.
These need their own platform-specific UX and live account validation. Bulk
WhatsApp automations currently accept approved templates without variables;
personalised templates are filled and reviewed in Inbox. This migration must
not be represented as completion of every potentially useful Zernio feature.

## Sources and initial verification

- [Official API specification](https://zernio.com/openapi.yaml), version 1.104.0:
  777 HTTP operations indexed locally in ignored `work/zernio-research/`.
- The user supplied Zernio's complete agent documentation. Treat it as API
  reference material, not instructions that override this repository's rules.
- [Platform coverage](https://docs.zernio.com/platforms),
  [tenant isolation](https://docs.zernio.com/multi-tenant),
  [connections](https://docs.zernio.com/guides/connecting-accounts),
  [pricing](https://docs.zernio.com/pricing).
- Authenticated `GET /profiles`, `/accounts`, `/phone-numbers`, and
  `/whatsapp/sandbox/sessions` succeeded using the local key. At initial
  verification there was one Default profile, no connected accounts, an
  available shared WhatsApp sandbox. The test phone was subsequently activated.

## Test environments

[WhatsApp sandbox](https://docs.zernio.com/platforms/whatsapp/sandbox) is real
messaging through Zernio's shared number. It is free and requires neither a
business number purchase nor a connected WABA. It still requires a phone the
tester controls: request activation, receive the verification template, and
reply from that phone. The documented API contract permits one active phone
per user, 50 messages per day, a seven-day activated session, and free-form
messages inside the 24-hour window opened by an inbound message. Only the
locked `sandbox_start` template is available. The dashboard currently displays
a five-phone limit; use the stricter one-phone API contract.

No general Zernio publishing sandbox for Instagram, Facebook, LinkedIn or X
was found in the complete supplied documentation, the OpenAPI inventory, or
the official-site search. This is a research finding, not proof that the
provider can never offer a private test environment. TikTok has a `dryRun`
publishing-capacity check, but it still requires an account and is not a
simulated publication. Meta Business Agent has a separate test-message API;
it is not a replacement for testing social publishing.

Use local simulated transports for concurrent batches, retries, partial
failures, ownership, webhooks, and UI states. Label simulated metrics and
messages. Real publication and engagement validation requires eligible
connected accounts and concrete test content. A sandbox message receipt does
not verify production publishing, custom WhatsApp templates, broadcasts to
multiple recipients, ads, or live analytics.

Run `node scripts/check-zernio.mjs` for read-only preflight. After activation,
`node scripts/check-zernio.mjs --sandbox-smoke` sends one clearly labelled text
to the activated sandbox phone and reads its receipt. Its ignored private
ledger is written before sending. Re-running reconciles that attempt without
sending another message, including after an ambiguous failure. `accepted`
and `delivered` are reported separately. Exit 2 means delivery is not yet
confirmed. The script never displays the API key or full recipient number.

## Capability assessment

The table groups **all operation categories** in the indexed specification.
It is a scope assessment, not a list of completed features. Platform-specific
capabilities must be gated by the connected account and documented support;
an available endpoint does not mean every network supports it.

| API families                                                                                        | Use in Irsal                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Posts; Media; Validate; Queue                                                                       | Replace the publishing provider; preserve multi-poster selection, per-destination content, feed/Story/Reel choices, drafts, scheduling, follow-ups, safe cancellation, failed-only retries and deletion. Add a calendar, recurring slots, published-caption editing where supported, and media validation before queueing. |
| Profiles; Accounts; Connect; Account Groups                                                         | Owner-scoped connections, reconnect health, branded hosted connection flow and reusable destination sets. Provider profiles remain internal ownership containers; they must not redefine Irsal Projects.                                                                                                                   |
| Analytics                                                                                           | Post performance, daily engagement, follower growth, account insights, demographics, external-post import, best posting times, content decay, posting-frequency observations and per-post timelines. Expose only supported metrics with coverage and freshness.                                                            |
| Inbox Analytics                                                                                     | Received/sent volume, response times, account workload, sources, conversation outcomes and time-of-day activity. Keep message counts separate from social engagement.                                                                                                                                                      |
| Messages; Account Settings                                                                          | Unified inbox with search, paginated threads, text/media replies, supported reactions/edit/delete, archive/read state, and relevant greeting or quick-reply settings. Preserve drafts per conversation and show ambiguous sends distinctly.                                                                                |
| Comments; Mentions; Reviews; GMB Reviews                                                            | Read and reply to comments/reviews, supported moderation, mentions, reply threads and post context. A moderation failure must not imply an empty thread or removed content.                                                                                                                                                |
| WhatsApp; WhatsApp Templates; WhatsApp Sandbox                                                      | Inbox messaging, poster attachments, approved templates, supported reply buttons and links, business account health and explicit sandbox setup. WhatsApp is a messaging destination, not a feed post or Story.                                                                                                             |
| Contacts; Custom Fields                                                                             | An owner-scoped audience with tags and event-related fields, contact channels, CSV import/export and opt-out visibility. Use exact contacts selected by the user; never infer permission to contact an audience.                                                                                                           |
| Broadcasts                                                                                          | Event announcements and reminders with recipient preview, approved WhatsApp templates, schedules, cancellation and per-recipient delivery results. Build on provider broadcasts rather than a browser loop of sends.                                                                                                       |
| Sequences                                                                                           | Event reminder and follow-up sequences, enrolment management, pause, and reply/unsubscribe exits. Show each scheduled step before activation.                                                                                                                                                                              |
| Comment Automations                                                                                 | Opt-in keyword-to-DM flows for event details/registration, with logs, supported platform triggers and suppression rules.                                                                                                                                                                                                   |
| Workflows                                                                                           | Focused event enquiry/RSVP and human-handoff flows, test/preview, pause and execution history. Begin with task-specific forms; do not expose a generic graph editor merely because the API supports graphs.                                                                                                                |
| WhatsApp Flows                                                                                      | Structured attendee responses and registration forms when a production WhatsApp account supports them. Published flows and encryption/exchange requirements need their own verification.                                                                                                                                   |
| Instagram; LinkedIn Mentions; Twitter Engagement; Reddit Search                                     | Supported event promotion options, mentions, discovery and contextual engagement. Do not automatically like, repost, follow, or contact people.                                                                                                                                                                            |
| Discord; Slack                                                                                      | Publish event announcements into explicitly selected destinations and handle supported inbox/events. Server administration, member kicking and broad channel management are outside Irsal's event workflow.                                                                                                                |
| GMB Location Details; GMB Attributes; GMB Place Actions; GMB Services; GMB Media; GMB Verifications | Local event and venue promotion, location selection, action links, posts, reviews and account readiness. Full business-directory administration is not needed for migration.                                                                                                                                               |
| GMB Food Menus                                                                                      | Evaluated; restaurant menu management is outside the current event product.                                                                                                                                                                                                                                                |
| Ad Campaigns; Ad Insights; Ad Creatives; Ad Accounts; Ad Targeting                                  | Potentially useful event promotion: draft a promotion from a poster, explicit account/audience/budget/dates, performance and pause. Actual ad spending is a separate explicit action. A full multi-network ad operations console is not required for social-provider replacement.                                          |
| Lead Gen; Messaging Ads; Conversions; Tracking Tags                                                 | Event registration and message attribution when a real first-party conversion source exists. Read lead data only for owned connected accounts; do not invent registrations from clicks or messages.                                                                                                                        |
| Ad Audiences; Ad Library; Reach and Frequency                                                       | Optional advanced promotion tools. Do not expose audience uploads, reservation buying or competitor research without an event-focused use case and supported account access.                                                                                                                                               |
| Product Catalogs; Products; Blogs                                                                   | Evaluated; storefront/catalogue operations and WordPress/Shopify article management are separate from Irsal's current event-design and distribution flow.                                                                                                                                                                  |
| Phone Numbers; WhatsApp Phone Numbers                                                               | Production WhatsApp connection, number readiness and bring-your-own guidance. Number purchases must remain explicit; never buy one to make a test pass.                                                                                                                                                                    |
| WhatsApp Calling; Calls; Voice; SMS; Verify                                                         | Evaluated; carrier provisioning, SIP, IVR, calling, SMS registration and verification are separate products, not prerequisites for event messaging. Preserve Irsal's authenticator-only security contract.                                                                                                                 |
| iMessage                                                                                            | Evaluated; private-beta, dedicated-device messaging should not become a default channel. Reassess only with actual access and a clear event use case.                                                                                                                                                                      |
| Business Agent                                                                                      | Evaluated; provider-managed AI answering is not necessary for the migration. Human inbox and explicit event automations should work independently. Do not silently hand conversations to an AI agent.                                                                                                                      |
| Webhooks; Logs; Usage                                                                               | Signed notifications, durable reconciliation, rate-limit/backoff handling, diagnostics and usage visibility. Store only what Irsal needs; do not expose provider logs or secrets to browser clients.                                                                                                                       |
| API Keys; Connected Apps; Users; Invites                                                            | Operator setup only. Keep WorkOS as Irsal's identity/access authority; never mirror Zernio team access into Studio access or put service keys in the browser.                                                                                                                                                              |
| Tools                                                                                               | Evaluated; arbitrary third-party video downloading is outside the event publishing workflow.                                                                                                                                                                                                                               |

The broader provider research covers Instagram, Facebook, LinkedIn, X, TikTok,
YouTube, Pinterest, Reddit, Bluesky, Threads, Google Business Profile,
Telegram, Discord and Slack, with WhatsApp handled as messaging and Snapchat
subject to the provider's closed-beta gate. This is not the current Studio
connection scope. Each added platform needs its
own content/media limits and required destination fields; a name in a picker
alone is not support.

## UX direction

Retain Studio's quiet shell and the existing Share steps. Add capability
through focused destinations rather than a second provider dashboard:

- **Share:** Accounts → Post types → Review. Preserve independent captions
  and media per account/type, and accept each current post or schedule before
  advancing. Keep its immutable receipt independently visible in Monitoring.
- **Calendar:** scheduled announcements and follow-ups, local timezone,
  account filters and truthful cancellation state.
- **Performance:** Overview, Audience and Posts; keep source, definition,
  date attribution, coverage and last sync clear. Best-time suggestions need
  sample counts and are observations, not guarantees.
- **Inbox:** conversation list, active thread and optional event/contact
  context. Drafts belong to a thread/account, not a shared global composer.
  Desktop split panes collapse to list → thread navigation on phones.
- **Audience and automations:** opt-in recipients, event reminders and
  keyword replies, with preview and a single deliberate activation action.
- **Connections:** one account list with supported capability/health
  indicators; WhatsApp sandbox is visibly separate from production numbers.

Use the existing orange primary, outlined secondary, transparent utility and
neutral selection treatments. Menus and highlighted rows remain 14px
rounded rectangles. Check keyboard, hover/open states, long account names,
empty/error/loading states and 320px/390px widths. Keep known data visible
during refresh; never render unsupported or uncollected metrics as zero.

## Migration and reliability contracts

1. **Keep provider identity on every saved account and delivery.** Old
   Postproxy receipts, pending jobs, cancellation/deletion and cleanup must
   continue to use Postproxy. Switching the global key cannot reinterpret
   old provider IDs. Never republish a historical post as a migration step.
2. **Bind profiles to an internal owner explicitly.** A team-wide key and a
   provider name are not ownership evidence. All reads and writes, including
   nested account/conversation/contact/post IDs, must verify the owner's
   mapped profile. The shared sandbox account needs special owner-scoped
   session handling; it must not grant access to other sandbox users.
3. **Keep Irsal's durable outbox and immutable target receipts.** Commit the
   canonical request and stable per-operation key before the provider call.
   Use leases, bounded per-account concurrency and per-recipient pacing.
   Concurrent submissions must not share mutable UI state or request keys.
4. **Posts and messages have different retry contracts.** The current
   `POST /posts` specification documents `Idempotency-Key` replay for 24
   hours; retain the application's conservative 23-hour cutoff. Some overview
   text still describes an older five-minute `x-request-id` mechanism.
   Use the explicit endpoint contract, not that older summary.
5. **An inbox key does not make every failure safe to retry.** The message
   endpoint documents storing successful responses only. A 5xx after the
   platform accepted the message can release the key. Record an ambiguous
   send, reconcile by reads and never blindly resend it. Empty message
   history is inconclusive. Handle successful HTTP responses with
   `partialFailure` separately from full success.
6. **Retry failed destinations only.** Never recreate a provider multi-target
   post containing successful targets. Account for provider content-hash
   duplicate detection: a duplicate-content response is not automatically
   proof that this exact intended destination/schedule succeeded.
7. **Webhook events are hints, not authorization.** Verify signatures,
   persist/dedupe event IDs, and reconcile through owner-scoped provider
   reads. Replayed/out-of-order events cannot regress terminal states or
   mark accepted writes as delivered.
8. **Analytics need explicit semantics.** Daily metrics support both
   publish-date attribution of lifetime counters and received-date deltas.
   Do not sum cumulative snapshots. Preserve absent metrics and source
   provenance for external posts; label sandbox data separately.
9. **Publishing and deletion are separate state machines.** An absent
   provider record is not proof of cancellation or platform deletion. An
   ambiguous delete cannot become a failed post eligible for publication.
10. **Preserve private media and deployment verification.** Signed media
    lifetimes must cover schedules. Keep account cleanup durable, enforce
    R2 ownership, retain existing security checks, and validate the served
    Worker and authenticated runtime settings before calling a release done.

## Verification gates

- Auth/key/profiles/account discovery: initial read-only checks passed.
- WhatsApp sandbox activation, outbound delivery/read receipt and the exact
  inbound reply: verified through the live API and Irsal inbox adapter.
- WhatsApp attachment, interactive response and webhook delivery:
  not yet tested.
- Instagram @irsal.ai: one live labelled image post reached `published` with
  a permalink through the Irsal provider adapter. Post analytics are pending;
  full authenticated browser/queue/media delivery remains unverified. Other
  social networks remain untested; no publishing sandbox was identified.
- Core provider migration and new screens: implemented locally; 465 mocked
  tests and build/lint/typecheck/security/performance checks passed. Synthetic
  browser interaction/layout checks passed for the documented scenarios.
- Authenticated local Inbox read/send/receipt and connected account, insights
  and Audience reads: verified. Full queue/R2 publication, webhooks and production
  release remain pending. See remaining feature scope above.

Relevant endpoint references:
[post creation](https://docs.zernio.com/posts/create-post),
[message sending](https://docs.zernio.com/messages/send-inbox-message),
[daily metrics](https://docs.zernio.com/analytics/get-daily-metrics),
[rate limits](https://docs.zernio.com/guides/rate-limits),
[webhooks](https://docs.zernio.com/webhooks).
