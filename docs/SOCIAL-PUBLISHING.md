# Social publishing

Zernio migration implemented locally September 26, 2026. See
[ZERNIO-MIGRATION.md](ZERNIO-MIGRATION.md) for current capabilities, limitations
and test evidence. Set `SOCIAL_PROVIDER=zernio` and private `ZERNIO_API_KEY`;
optionally bind the original owner's `ZERNIO_PROFILE_ID` and local
`ZERNIO_SANDBOX_OWNER_ID`. `ZERNIO_WEBHOOK_SECRET` authenticates raw-body HMAC
notifications. Keep legacy credentials while Postproxy receipts need syncing
or cleanup. Migrations 0006/0007 preserve provider identity and add durable
operation/resource ownership records. A Zernio schedule stays in Irsal until
its due time; deleting a provider draft is never assumed to stop publication.

## Current Share contract, October 3, 2026

Share now follows **Accounts → Post types → Review**. Each connected account
has one selectable circle; selected accounts retain their spatial order in the
post-type rows. Each account/type has its own caption, ordered posters and
receipt. Share or Schedule accepts the current combination before advancing,
and Skip removes it. An accepted receipt is pending, never a green publication
confirmation.

The review shows one post as one card on one left edge: the caption edited in
place, its link line, the poster with Replace and Download on its corner, and
Rewrite, Copy and the count as the card's footer. One action row follows: Skip
as quiet text, Schedule as an icon and Share as the only filled button. On
phones that row is the Share sheet's footer outside the page scroll.
Every step opens scrolled to its top. [STUDIO-UI.md](STUDIO-UI.md) has the
full layout.

New choices are Instagram Post/Carousel/Story, WhatsApp contact/group messages,
X posts, LinkedIn posts, Discord/Slack channel posts and TikTok photo
posts/carousels. YouTube offers a 1280 × 720 thumbnail download only. Historical
receipts and connections remain readable. Reels, video upload, YouTube
Community and other new connection choices are absent from this flow.

The newest created compatible poster is the default, independently of the
active Canvas. Missing sizes require an explicit New size or Choose poster
action. Manual carousel groups retain exact membership and order; otherwise a
bounded text-only metadata request can suggest a coherent set. The original
complete images remain intact, with containment when an explicit selection
needs a destination frame.

Actual account selection starts caption preparation, with at most two jobs at
once. A late response cannot overwrite a manual edit. Event facts, poster
selection/content and saved Event brand overrides mark captions stale. The
caption route resolves the owned, saved `organizationOverrides.brandBrief`,
including an intentional empty override, then falls back to the organization's
brand brief. It sends bounded text to the writer, never pixels or the Event
document. Captions keep the no-em-dash, at-most-one-emoji rules.

TikTok photo audio supports automatic music and eligible Business accounts'
Commercial Music Library song/clip IDs. Favorites are owner scoped; previews
use an authenticated bounded proxy. No own-audio upload, trim range or image
Story music is exposed. Instagram collaborator/user tags use native provider
fields. Location stays hidden: Zernio has no Instagram location lookup, and
TikTok location tags require video. A precise map pin is never a provider
location ID. See [Zernio Instagram](https://docs.zernio.com/platforms/instagram)
and [TikTok](https://docs.zernio.com/platforms/tiktok).

WhatsApp requires an exact existing owned conversation and an open 24-hour
reply window, checked before acceptance and again at the due time. Eligible
groups become selectable when they appear in the provider's conversation list.
New/closed conversations require the existing approved-template Inbox flow.
HTTP acceptance or `sent` remains pending; delivered/read/played confirms
delivery. Any ambiguous first message attempt fails closed without automatic
resubmission, including inside the general 23-hour window. See
[Zernio WhatsApp](https://docs.zernio.com/platforms/whatsapp).

`createShareAgentAdapter` in `lib/share-agent-adapter.ts` prepares native saved
drafts for Chat. `/api/social/review` shares publishing validation while
creating no receipt, queue message or external post. Confirmation binds exact
destination, ordered media, caption, options and timing; native confirmation
supplies TikTok consent evidence. Model arguments cannot supply preview or
consent flags. `operationId` is the native request ID; lost responses retain
the exact canonical request. Later draft edits do not alter accepted receipts.

## Post links and guest attribution, October 30, 2026

Each accepted post that carries the event link gets its own link,
`/e/<slug>?via=<token>`, so the host can see how many guests each post brought.

**Which posts carry the link.** A target carries the link only when the event's
guest page is open or closed (never a draft) and the platform makes caption URLs
clickable: X, LinkedIn, WhatsApp, Discord and Slack. Instagram posts and
carousels, TikTok photo posts, Stories (which have no caption) and YouTube
thumbnails (which are never posted) carry no link. Share review shows this as
one short reason, where the host chooses the post, instead of inventing
attribution. Manage → Posts then simply shows no guest figures. A guest who arrives through an Instagram bio link or a
copied-and-pasted URL counts under the page's other sources, not under a post.

**What review binds.** `link` is an optional field of the reviewed publish target.
Its value is the page URL itself (origin plus custom alias, otherwise the
immutable slug), the same rule the QR code follows. Share review shows it in the
post's card under the caption as `<host>/e/<slug>?via=…`. Chat's sharing review lists it as Link.
The caption counter and `targetIssues` measure the posted text, using a stand-in
token of the real length, so platform limits hold. On X a URL always weighs 23
characters. Elsewhere the full URL counts. The server rejects a link that no
longer matches the current public page with 409, so a renamed alias needs a
fresh review. Native, Chat and replayed requests keep their exact canonical
bytes. A request without `link` is unchanged from before.

**What is sent.** When the receipt is created, `enqueuePublishing` mints one
16-character alphanumeric token per delivery, inside the same transaction. It
stores the full tracked URL in the delivery payload (`trackedLink`) and inserts
the token in `social_post_links`. The reviewed caption stays in the receipt
unchanged. At dispatch, the posted text is the caption with the link added. If
the caption already contains the plain page URL, that URL takes the token.
Otherwise the tracked link follows the caption on its own paragraph. The
persisted provider request holds those exact bytes, so retries of failed sends
and ambiguous replays resend the same token. Caption rules still apply: the link
adds no em dash or emoji. Receipts show the exact posted text. Copy caption
still copies only the reviewed caption, so a pasted copy does not borrow the
post's attribution. The caption writer's budgets leave room for the link: X
drafts stay within 250 characters and WhatsApp within 880. Before a scheduled
or queued post is first sent, the server checks that its event page is still
public. If the page went back to draft, was archived or was deleted, the post
fails without contacting the provider, and it can be retried once the page is
published again.

**Receipts never change.** `social_post_links` rows are append-only. A database
trigger rejects updates, and the runtime roles receive only SELECT and INSERT.
Links cascade away with their delivery or event. Guest and order rows keep the
plain token without a foreign key, so removing a receipt never rewrites a guest
or an order. A token that no longer resolves counts nowhere.

**Results.** Manage → Posts adds **Going** and **Checked in** to each post's
row and detail when they are above zero. Guests → Reports lists, under Where
guests registered, each post that brought at least one guest, with Going and
Checked in. The CSV export includes the same rows. Going counts people on
`going` guest rows (waitlist and cancelled are excluded). Checked in counts
admitted people. See [EVENT-PRODUCT.md](EVENT-PRODUCT.md#post-attribution-30-october-2026)
for how the token reaches a registration and for the privacy limits.

Apply `0030_social_post_links.sql` to production **before** this code reaches
`main`. Every public RSVP and the Guests report read the new columns, and
Cloudflare Builds can deploy a push to `main` before anyone runs a migration.
If the code ships first, every public registration fails until the migration
runs. Release steps for production, not yet run:

1. Create a Neon recovery branch of the production project
   (`irsal-production` / `mute-art-57713916`) and record its name and time.
2. With the private `DATABASE_MIGRATION_URL` for production, run
   `npm run db:init`. It applies only `0030` and verifies every applied
   checksum.
3. Confirm, as the restricted runtime role, that `social_post_links` allows
   SELECT/INSERT but not UPDATE/DELETE, and that `event_guests.post_link` and
   `event_orders.post_link` exist. Compare existing guest, order and delivery
   counts with the counts taken before the migration.
4. Deploy, then run `npm run verify:production` with fresh authenticated
   runtime status, as described in AGENTS.md.

Apply `0009_share_audio_favorites.sql` alongside the Event workspace migration
before using music favorites. Verification for this implementation uses mocked
transports and isolated PGlite databases; no live messages or posts were sent.

The remainder records the existing publishing architecture and **historical
Postproxy verification**, reviewed September 15, 2026. The interaction plan is in [SOCIAL-PUBLISHING-PLAN.md](SOCIAL-PUBLISHING-PLAN.md). The retired staging environment used actual Postproxy sandbox credentials; the verified scenarios below are simulated publications, not live audience posts.

## Historical product flow

Share separates preparation into **Media → Accounts → Post types → Review**, alongside the Activity view. Media shows one complete preview at a time, existing sizes, ordered poster selection, or one MP4. Accounts selects connections only. Post types offers independent Feed post, Story and Reel checkboxes for each selected account; image uploads clearly mark Reels as requiring video. Deselecting an account retains its per-type captions and choices. Review opens one destination at a time, with its exact prepared media, caption and format. Multiple selected posters use a looping drag/swipe carousel, with keyboard and arrow controls and reduced-motion support. Event details stays directly under the preview when More options expands into Less options. Missing captions are drafted in parallel when advancing to Review; manual edits made during drafting are preserved. Up to eight scheduled occurrences support announcements and follow-ups. Local times are converted to absolute timestamps. The immediate receipt means the batch is durably queued; it does not mean publication has finished.

Media has no caption field; caption editing and copying live in Review. Poster choices identify both the ratio and the saved poster name, so two posters of the same ratio remain independently selectable. Media previews preserve each selected poster's native ratio unless the user explicitly chooses a fit frame; Review shows the destination's prepared frame. Image alt text starts with a concise description of known event facts, without guessing at artwork or making an extra AI call. Manual edits and intentionally cleared alt text are preserved.

Existing design sizes are selectable per destination. Use current poster persists its selected frame and source immediately; preparation contains the complete image and Review applies the destination’s verified frame limits. If a Story size is missing, users choose Generate size or Use current poster. Generating uses the existing durable one-poster image workflow and preserves the source. Current artwork is contained with padding when necessary; lettering is never cropped. The studio size picker provides Instagram, Facebook, LinkedIn and X tabs, visual standard-ratio presets, exact dimensions and custom dimensions. 3:4 is available for native-app Instagram photos; connected feed delivery conservatively fits the complete image inside the verified 4:5–1.91:1 frame. A size described for video creates artwork, not a video.

Action buttons and tool groups are capsules; dropdowns remain rounded rectangles. Visible selection controls use custom Base UI menus, including analytics filters and media sizes. Scheduling and analytics dates use a custom calendar with custom hour/minute menus; browser-native date/time popups are not used. Laptop chat starts as one line and grows with wrapped text. The selected poster has an animated white-background fullscreen presentation, with focus and canvas position restored on exit. Video previews have custom transparent controls inside the bottom corners of the video, retaining the same video element and playback position. The browser Fullscreen API is used where available; unsupported browsers retain a full-viewport presentation. [Fullscreen API requirements](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen).

Copy image writes a PNG through a deferred ClipboardItem so the click gesture remains valid in Safari. Copy caption and PNG downloads remain independent. The navbar has one orange Share action and a quiet download icon before the options menu; Share has a back action. The former Caption route opens Share. Downloads offer PNG only, individually or in a ZIP. Video download returns the original MP4. Unsupported networks, including WhatsApp, use this manual path. Each selected complete poster is exported without replacing its lettering. Videos are uploaded media, not invented animations of still posters.

Activity shows each destination independently. Only confirmed failed deliveries can be retried. Successful destinations are never included in that retry. Cancelling is available before sending or while a provider schedule is safely in the future. A cancellation that loses the publishing race displays the actual result.

One vocabulary names a post's state in Share, Manage → Posts, Inbox → Activity and the event page (`deliveryLabel` and `postsLive` in `lib/social-platforms.ts`): a post is Live only once its platform confirms it, and Going live, Sending or Checking delivery before that; a confirmed WhatsApp message reads Delivered. Provider acceptance or `processed` never reads Live.

Published posts remain eligible for status checks five minutes after a successful sync, including destinations without analytics. Activity/Performance refreshes dispatch due checks; background maintenance runs every fifteen minutes when the app is closed. Performance also polls while visible after publication, and refreshes on reconnect or return to the tab. A platform `pending_deletion` receipt shows **Deleting**; only `deleted` shows **Deleted**. **Check status** requests an earlier check. Automatic detection of deletions made in a native app depends on Postproxy reporting the change; its API does not guarantee detection of every external deletion. Missing provider records, expired access, absent metrics and expired Stories are not proof of deletion. **Already deleted on [platform]?** lets the owner explicitly record a removal and labels it as user-confirmed.

**Delete post** requires confirmation and deletes only the selected destination on Facebook, LinkedIn and X. Instagram requires native-app deletion. The durable queue saves deletion intent and the attempt before contacting Postproxy; ambiguous attempts are reconciled with reads and never automatically resubmitted. An accepted request remains Deleting until confirmed. Failed deletion never becomes a retryable publication. **Remove from view** hides deleted receipts from Activity, Performance and CSV while retaining their original content and request IDs, preventing a replay from publishing them again. Loaded Activity pages receive hidden-row updates when refreshed.

**Comments** reads Facebook and Instagram post comments, replies and attachments inside Activity and Performance details, with pagination and explicit refresh. Story replies are messages and are not included. LinkedIn and X comment reading is unavailable through this connection; limitations and fetch failures are shown separately from an empty comment list. Sandbox comments are labelled simulated. This reader does not send replies or perform moderation. Provider capabilities were checked against the [post deletion reference](https://postproxy.dev/reference/posts/#delete-on-platform) and [comments reference](https://postproxy.dev/reference/comments/#platform-support) on September 19, 2026.

Performance provides date and platform filters, caption/design/account search, sorting, per-post snapshots, original metrics and CSV export. The selected date range identifies posts; metrics are their latest lifetime counters. Snapshots are cumulative and must never be summed over time. Missing data remains missing. Views/impressions use different platform definitions. These are descriptive observations, not causal evidence of caption effectiveness or registration attribution.

Studio poster labels use Design rather than Version/Canvas. Double-click or F2 renames a poster in place; the navbar title also supports double-click and keyboard editing. Enter/blur saves, Escape cancels, and empty names retain the previous title. Renames use the existing undo and autosave path.

## Platform coverage and limits

Limits below are Irsal's conservative publishing limits. They can be lower than the provider's maximum. All image sets are capped at 12; videos at one H.264/AAC MP4, 50 MB. The provider performs additional network validation and moderation. A sandbox success does not establish live network eligibility.

| Platform  | Publishing                                   | Required choices                                                   | Analytics boundary                                                        |
| --------- | -------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Instagram | Feed images/carousels, video, Stories, Reels | One media item for Stories/Reels; Stories have no separate caption | Feed/Reel metrics when reported; no Story metrics through this connection |
| Facebook  | Page posts, Stories, Reels                   | Page destination; Stories have no separate caption                 | Views, reactions, clicks, comments and public shares when reported        |
| LinkedIn  | Personal/company posts with images or video  | Company page or personal destination                               | Company-page analytics only                                               |
| X         | Image/video posts                            | Weighted 280-character validation using official twitter-text      | Impressions and engagement when reported                                  |

No other platform is offered for connection or direct publication. Unsupported networks use clipboard/download. Reels require an uploaded MP4. Ordinary event posters have no blanket AI label; an explicit advanced disclosure remains for relevant realistic synthetic Instagram video/audio. The legacy `madeWithAi` draft field is accepted for compatibility but is never sent for poster images.

Primary integration references: [Postproxy posts](https://postproxy.dev/reference/posts/), [profiles](https://postproxy.dev/reference/profiles/), [profile groups](https://postproxy.dev/reference/profile-groups/), [platform parameters](https://postproxy.dev/reference/platforms/), [webhooks](https://postproxy.dev/reference/webhooks/).

## Caption research and editorial decisions

Captions can provide relevance, searchable context and a useful invitation. Public evidence does not justify a guaranteed ranking boost, a universal hashtag count or a magic caption length. Feed recommendations, search results, subscriber delivery and custom feeds are different mechanisms. The implementation makes platform-specific editorial choices without claiming hidden ranking weights.

| Platform  | Evidence and resulting guidance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instagram | [Instagram's search explanation](https://about.instagram.com/blog/announcements/break-down-how-instagram-search-works) supports relevant wording; [Meta's feed explanation](https://transparency.meta.com/features/explaining-ranking/ig-feed/) describes personalised ranking. Use recognisable event/topic/place language and readable paragraphs. Do not treat search keywords as guaranteed feed reach or invent “link in bio.” These Meta pages were rate-limited during the September review; they remain historical context, not a claim of a newly verified weighting change. |
| Facebook  | [Meta's spam-content announcement](https://about.fb.com/news/2025/04/cracking-down-spammy-content-facebook/) targets unrelated captions, excessive hashtags and distribution manipulation. Keep caption and event aligned. Useful long captions are allowed; length alone is not treated as a penalty.                                                                                                                                                                                                                                                                                |
| LinkedIn  | [LinkedIn's March 2026 engineering explanation](https://www.linkedin.com/blog/engineering/feed/engineering-the-next-generation-of-linkedins-feed) describes semantic professional relevance and personalised recommendations. Name the actual skill, audience or professional outcome, without jargon lists or manufactured thought leadership.                                                                                                                                                                                                                                       |
| X         | [X's timeline explanation](https://help.x.com/en/using-x/x-timeline) describes recommendations informed by interaction and network signals; [character-counting rules](https://docs.x.com/fundamentals/counting-characters) specify weighted lengths and URL treatment. Keep a standalone invitation with one next step. Trends are not a universal caption formula.                                                                                                                                                                                                                  |

`lib/copy-guidance.ts` holds the bounded, versioned text instructions. `/api/captions` receives only current event facts, text amendments, channel, tone and an optional caption. It never receives poster pixels, geometry or the complete campaign. Share's parallel drafting uses the researched channel guidance with optional trend research off, so connecting eight accounts does not trigger eight unrelated web-research calls.

Generated captions must pass punctuation, emoji, link, currency and platform-length checks. Em dashes/horizontal bars are rejected. The default is no emoji, with a maximum of one useful emoji grapheme. Family emoji and flags are counted as single graphemes. URLs are preserved rather than truncated. Invalid output gets one bounded correction attempt and then a visible failure. This validates objective constraints; factual nuance and persuasive quality still require review. Caption edits made while drafting are preserved, and changed event facts mark existing copies stale.

## Durability and ownership

- `social_groups` and `social_accounts` are owner-scoped. Only the legacy owner can import `POSTPROXY_PROFILE_GROUP_ID`. New owners provision separate groups with the account-level key. Every returned profile must match an explicitly owned group; absent group metadata does not imply ownership. OAuth intents reserve a platform slot during the same-tab connection flow. Drafts are saved before redirecting; success and cancellation return to the preserved route. Reconnect is offered for unhealthy connections; a healthy-profile request refreshes without opening a duplicate provider authorization.
- `social_batches` and `social_deliveries` save the exact source revision and immutable per-destination content before any queue message. A request ID has one canonical payload hash. A durable outbox recovers queue transport failures. The separate `PUBLISH_QUEUE` never consumes image-generation messages.
- Consumers lease one delivery and persist its exact canonical provider request before submission. Retries reuse the same idempotency key and request bytes inside a conservative 23-hour window. Unconfirmed requests outside that window stop resubmitting and remain visibly unconfirmed. Provider `processed` is not proof of publication; individual platform statuses control the receipt.
- Manual retry requires a fresh confirmed failure and appends attempt history. Scheduled cancellation checks current provider state and a time buffer. Already-published posts cannot silently become cancelled. Explicit confirmed deletion uses the platform deletion endpoint, scoped to the saved owner group and profile; it preserves the provider record for reconciliation.
- Media is registered in the existing owned-asset ledger before writing private R2. Metadata is derived from JPEG/MP4 bytes. Public fetch grants contain an exact delivery ID, asset ID and expiry signed with HMAC. Every fetch checks the delivery, asset owner and enabled account, with GET/HEAD and single-byte-range support. Cancelled/deleted/failed deliveries revoke access. Media URLs are never arbitrary user URLs.
- Webhooks authenticate timestamp plus raw body using the provider secret. They trigger a group-scoped authoritative fetch; event payload metrics and status are not trusted as state. Duplicate/out-of-order hints cannot regress published results. A short delayed queue chain continues near-term status checks even after the browser closes; future schedules avoid continual polling. Periodic outbox recovery and page polling cover delayed webhooks. Analytics also refreshes due pending receipts.
- Account deletion waits for active consumers, removes provider copies/schedules and connections with retryable cleanup, then purges local records and assets. Previously published network posts remain on their platforms.

## Configuration and verification

Production uses `irsal-publishing`, private `irsal-studio-files` R2, its production Neon project and live Postproxy credentials. Local uses `irsal-publishing-local`, local R2, an isolated database and `POSTPROXY_ENVIRONMENT=sandbox`. Supply `POSTPROXY_API_KEY`, optional legacy `POSTPROXY_PROFILE_GROUP_ID`, `SOCIAL_MEDIA_SIGNING_KEY` and `POSTPROXY_WEBHOOK_SECRET` privately for the intended environment. Production webhooks target `https://irsal.ai/api/social/webhook`. A sandbox webhook for local testing needs an explicitly configured reachable development endpoint and a Sandbox-scoped subscription; plain localhost is not provider-reachable. During historical verification, a hook created through the API was not associated with Sandbox; real provider delivery logs and HTTP 200 responses are required to establish correct scope. Never put credentials in Git or browser bundles.

Apply ordered PostgreSQL migrations with the migration role, retaining runtime role grants. `0004_social_post_management.sql` adds deletion intent, deletion source and hidden-receipt fields and the Deleting state; apply it before deploying post management. Production needs its own queue, provider environment and secrets when a production release is separately authorised.

Migration `0024_social_attention_dismissal.sql` adds durable alert dismissal. `POST /api/publish/:id` with `action: "dismiss"` clears an owned receipt from Needs attention while preserving its status, error, history, All activity visibility and provider reconciliation. The action is idempotent and makes no provider call. This is separate from hiding a deleted post or deleting a post on its platform. Apply the migration before running the updated attention query.

Post management was verified locally on September 19, 2026: all 349 unit tests passed, including 37 social tests against isolated PGlite and mocked provider transports; lint, typecheck and build passed. Chromium checks covered deletion confirmation and pending state, durable hiding, manual external removal, comment replies/attachments/pagination/errors, Performance refresh after publication, and 390px mobile layouts. These checks used simulated posts and did not delete live posts or establish live provider behavior. Production was deployed directly on September 19, 2026 after lint, typecheck, all 349 tests and the production build passed on the current production base. Migration `0004_social_post_management.sql` was applied, and active Worker `a82d51cb-b15e-4559-bd28-86f29b427ec2` matched the deploy output. The served post-management/comment bundles, authenticated runtime and activity API, comment endpoint access controls and X unavailable state passed live checks. The owner reference catalog and all 183 reference-image hashes matched the release. No live posts were deleted; real Facebook/Instagram comment retrieval remains unverified because the production owner currently has only an X receipt. The former staging results below are historical; that hosted environment was retired on September 20.

Run relevant social tests, all unit tests, lint, typecheck and build. `tests/social-publishing.test.mjs` uses a fresh PGlite database and mocked provider transports, including ambiguous responses, concurrent consumers, owner violations, cancellation races, retry isolation, cumulative stats, signed media, webhooks and OAuth slot reservation. API fixture scripts must still use an isolated database. After deployment or secret changes, run `npm run verify:production` and compare the active Worker version with deployment/build evidence. Exercise sandbox integration locally through an explicitly configured test endpoint, and verify authorized production releases with fresh authenticated runtime evidence; mocks do not prove provider compatibility or UI quality.

## Historical staging verification, September 15–16, 2026 UTC

- Actual same-tab LinkedIn sandbox authorization returned a new organization destination to Irsal. Cancellation preserved a draft. Healthy reconnect is covered against duplicate-provider authorization.
- Sixteen sandbox publications completed: four feed image posts, four video posts/Reels, two image Stories, two video Stories, and four two-image carousels across the four supported networks. Receipts were reconciled against provider outcomes. Submission acknowledgement took roughly 1.8–2.2 seconds in these runs; this is observed timing, not a guarantee.
- The revised four-step Share flow completed another seven-destination sandbox batch across all four networks, including Feed and Story together for Facebook and Instagram. Every destination reached `published`. Workspace/poster renames, account selections, post types and a missing-size fallback were checked after autosave and reload.
- Four future provider schedules were created and all four confirmed cancelled. Successful publications were not resent. Later Story/carousel requests were inspected to confirm no poster AI-disclosure flag.
- A real Runware Flare adaptation produced and saved a complete 9:16 poster in about 25 seconds. The original 4:5 poster and new Story were visually checked; mixed-ratio media preserved all lettering.
- Sandbox webhook logs showed authenticated HTTP 200 deliveries for processed/published events after the correct Sandbox secret was installed. The incorrectly scoped earlier hook was disabled.
- Cumulative analytics selected Facebook’s latest 1,869 impressions rather than adding its earlier 141. The four reporting examples totaled 3,187 impressions/views and 118 likes; unreported values remained missing. Platform filtering, per-post history, timestamps and a real CSV download were checked.
- A trusted clipboard click wrote an actual 1080 × 1350 PNG (about 2.15 MB). Browser capability/permission failures retain download. Copy actions do not create publication or analytics records.
- Copy caption wrote successfully through the native Clipboard API. The revised download menu offers PNG only; actual exported PNG signatures and 1080 × 1350 dimensions passed at desktop and both phone widths. Earlier complete 1080 × 1920 Story export checks also passed.
- A separate Chromium browser verified actual poster/video fullscreen, intermediate animation frames, white presentation, focus and canvas-position restoration, and unchanged video element/playback time. Mobile Share contained the full poster. Repeated destination switching was checked to prevent stale previews.
- Custom selection, keyboard navigation, date selection, hour/minute changes and focus return passed in Chromium at 1280, 390 and 320 pixel widths. Calendar popups stayed within the viewport; no native selects or date/time inputs were rendered. The four public brand wordmarks loaded successfully.
- All 326 unit tests passed, along with lint, typecheck and the Cloudflare build. Browser checks also covered looping previews, multiple post types per account, missing-size preparation, PNG download, renaming, and clear progress during a delayed submission.
- UI verification uses a separate design copy. Private screenshots, provider evidence and credentials stay in ignored `work/social-publishing/`.

## Size references

Standard presets cover 1:1, 4:5, 9:16, 16:9, 1.91:1, 3:4, 3:2 and 2:1 where useful, plus A4 and arbitrary custom dimensions. These are composition choices, not promises that every network publishes every ratio unchanged. API validation and the exact Share preview determine the delivery frame. Instagram’s native photo behavior differs from its publishing API; its official photo/API documentation returned rate limits during this review, so the connected feed boundary remains conservative. [Instagram photo resolution](https://help.instagram.com/1631821640426723), [Instagram media API](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/), [Postproxy Instagram](https://postproxy.dev/reference/platforms/instagram/), [Postproxy Facebook](https://postproxy.dev/reference/platforms/facebook/), [Postproxy LinkedIn](https://postproxy.dev/reference/platforms/linkedin/), [X media best practices](https://docs.x.com/x-api/media/quickstart/best-practices).
