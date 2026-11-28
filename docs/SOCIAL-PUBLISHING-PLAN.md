# Social publishing: experience and implementation plan

Historical design plan: this document predates the implemented publishing system and the retirement of hosted staging on 20 September 2026. Its staging deployment/release steps are obsolete. Use [SOCIAL-PUBLISHING.md](SOCIAL-PUBLISHING.md), [README.md](../README.md) and [AGENTS.md](../AGENTS.md) for current behavior and release instructions.

Initial plan prepared 15 September 2026 before application changes; refined during implementation in response to the user’s platform and UX decisions. This document records the design decisions, platform research and acceptance criteria for the requested publishing release. Implementation evidence belongs in `work/social-publishing/`; the final supported behavior belongs in `docs/SOCIAL-PUBLISHING.md`.

## Agreed scope and refinements

Only LinkedIn, Facebook, Instagram and X are enabled. The final composer uses Media → Accounts → Post types → Review, showing one destination at a time. Platform icons retain their colors, actions and tool groups are capsules, custom dropdowns and date/time pickers are rounded rectangles, and the studio uses one orange Share action, a quiet PNG download icon and a return action inside Share. Media sizes are selected from existing designs, with explicit generation or contain-with-padding for a missing size. The studio size picker groups visual presets under the four platform icons. Clipboard and downloads remain available. Ordinary poster images do not carry a blanket AI label. These refinements supersede earlier broad provider exploration.

## What needed to become real

Before this work, the Accounts page rendered a disabled connection button when the server has no Postproxy configuration. Account discovery was restricted to the legacy owner. Share saved destinations without submitting them; `/api/publish` returned 503 and Analytics counted designs.

The landing page promises: connect once; distribute announcements, countdowns and reminders; provide Feed, Story, square and landscape creative; tailor captions to individual platforms. This release implements social connection, publishing, scheduling, manual handoff and post performance. Registration management, attribution of registrations and autonomous campaign optimization remain separate work, as requested. Post performance must never be presented as registrations or proof that a particular caption caused a result.

## Experience principles

1. One working surface, with progressive disclosure. Most posts should need a media choice, destination selection and one publish action. Account-specific settings expand in place.
2. The user approves a visible result. Show the selected account, actual media, format, caption, visibility and time before submission. Never silently crop lettering, select a different Page, or convert a poster into a purported video.
3. Preparation is separate from delivery. Prepare previews and reusable media while the user works. Accept a durable publishing request promptly; network delivery continues after navigation or reload.
4. Be precise about state. Queued, scheduled, publishing, provider retry, published, failed, cancelled and delivery unconfirmed have different meanings. A provider's top-level `processed` state is not proof of publication.
5. Preserve work. Reconnection, failed captions, rejected uploads and partial publication cannot erase captions, selected creative or successful receipts.
6. Keep Irsal's quiet interface: generous spacing, restrained borders, clear type, orange primary actions, neutral secondary controls, red only for errors/destructive actions. No decorative dashboard clutter or invented performance scores.

## Connect accounts

- Accounts shows connected destinations with recognizable platform marks, account names, connection health and destination names. A Facebook Page or LinkedIn company is a meaningful destination; an opaque provider group ID is not.
- Connect opens a platform picker that also works inside Share. OAuth continues in the same tab after the current draft is saved, with a preserved return route.
- Refresh when OAuth returns or the window regains focus. Cancellation leaves the draft intact. A reconnect action clearly targets the affected account. Do not describe expired or disconnected accounts as healthy.
- Page and company discovery may still be running after connection. Show a useful synchronizing state and retry, rather than an empty misleading success.
- Scope provider groups to internal Irsal owners. The existing configured group can be adopted only by its designated legacy owner. Other enabled accounts receive separate groups. Additional accounts on the same network must not replace an existing connection silently.
- Staging visibly identifies sandbox connections and simulated results. It uses a real sandbox API key in Cloudflare secrets. The provider's sandbox has separate groups, credentials and simulated accounts; no real social post is needed for this verification.

## Before publishing: Share

### Layout

Desktop and mobile progressively reveal Media, Accounts, Post types and Review. Media presents the complete selected image and manual handoff actions. Accounts presents minimal selectable cards. Post types independently selects multiple supported placements per account. Review shows one destination’s preview and caption, with more settings and scheduling in separate disclosure panels. The primary action remains comfortably padded and reachable. The navigation restores the draft and the selected step after returning from connection.

### Fast path

1. Start with the currently selected completed canvas. A filmstrip identifies each existing canvas by name and format. Multiple selected images form a carousel only on destinations that support it. Order remains visible and editable.
2. Tap destination chips or Select all compatible. The first selection is explicit. Existing reviewed caption drafts may be reused. Channels needing media or settings show their reason immediately.
3. Draft selected captions with one action, using bounded concurrent text-only requests. Each row shows progress independently and preserves a manual edit made while generation is running. Reuse one generated caption for multiple accounts on the same platform; allow an account-specific override.
4. Review the summary and publish now, or choose a local date/time with its time zone shown. Optional follow-up dates turn one creative into a scheduled announcement/reminder sequence. Each scheduled occurrence remains visible and cancellable. Captions must not invent relative timing; use absolute event facts unless the intended publication time supports the wording.
5. Submit once. Disable repeated submission while acceptance is pending and retain the same request ID on ambiguous HTTP recovery. Show the accepted receipt immediately, then update individual delivery states.

### Media and format behavior

- Feed posts, image carousels, Instagram/Facebook Stories use complete images.
- Reels and video posts require an actual video. Offer an MP4 upload in Share, with a visible size/duration limit and account-specific validation. This does not change poster generation into a video generator.
- Use existing recomposed canvases when chosen. If a source needs to fit a delivery ratio, show the complete fitted image with padding; never hide cropped lettering. A new generated adaptation remains an explicit existing editor action.
- Render publication images once as JPEGs with bounded dimensions and compression, preserving the complete design. Validate their bytes, size and dimensions on the server.
- Upload user video only to private owned storage, with bounds checked before memory-heavy processing. Verify the MP4 container and metadata. Incompatible destination choices remain editable and explain what to change.
- Alt text is editable and accurately describes the supplied content. Do not invent visual details. Ordinary posters do not receive a blanket AI label; relevant realistic synthetic Instagram video/audio has an explicit advanced disclosure.

### Only relevant controls

- Instagram/Facebook: Feed, Story, Reel. Stories omit caption controls because the API does not attach separate text captions. Facebook requires an owned Page selection.
- LinkedIn: personal profile or an available organization, with the chosen identity visible.
- X, Threads and Bluesky: concise channel caption and compatible media, with their individual text counters.

### Manual handoff

Copy image and Copy caption are separate, obvious actions so users know which clipboard format they are pasting. Keep Download. Start clipboard writes inside the user gesture, including Safari's promise-based image pattern. Permission failures explain how to continue and retain the download action. A copied asset is never recorded as published or included in social analytics.

## During and after publishing

- Persist an immutable batch and one delivery per destination/occurrence before dispatch. Each delivery owns its approved caption, actual media, account, format and schedule.
- A durable Cloudflare queue performs provider submission. Independent deliveries do not block one another. Reloads recover existing receipts, and provider post IDs remain durable.
- Retry the same logical submission with the same provider idempotency key and byte-identical request. Postproxy retains successful idempotency responses for 24 hours. An ambiguous request beyond that window fails closed for reconciliation; it must never create another post automatically.
- The UI follows platform outcomes, including media processing failures and automatic provider retries. Published destinations are never resent because another destination failed.
- Failed destinations offer a focused correction/retry path. Scheduled deliveries offer cancellation, with a truthful race outcome when publishing already began. External published-post deletion is a separate explicit action, not an incidental consequence of deleting an Irsal design.
- Show a direct post link when supplied.
- Poll with visibility-aware backoff and persist updates. Signed webhook events can accelerate status/insight refresh; use bounded reconciliation as a fallback. Duplicate, delayed and reordered events cannot regress a known published result.
- Account closure stops new work, revokes private media access and removes owned provider schedules/connections through retryable cleanup. It must preserve the existing durable deletion guarantees.

## Analytics that helps a user decide

- Filter by date range, platform, format and design/campaign. The date filter identifies the cohort of published posts; lifetime counters are labeled as such.
- Show views/impressions, interactions, saves and reported clicks only when available. Missing data is not zero. Reach is not interchangeable with impressions, and platform view definitions differ.
- Keep dated provider snapshots. Choose the latest snapshot per delivery for totals; never sum cumulative snapshots. Time charts use successive observations without multiplying counts. Explain when metrics were last collected and retain older valid data if a refresh fails.
- A sortable post table connects actual creative, exact published caption, destination, publication date and metrics. A details panel includes history and the live post link. Export CSV for further analysis, with safe cell handling.
- Comparisons describe observed performance within the selected sample. Do not attribute a causal lift to a caption, compare unlike metrics as an engagement rate, or recommend a winner from absent data.
- Instagram Stories have no Postproxy post stats; LinkedIn member posts have no organization analytics. Show these limitations at the affected row. Sandbox metrics are visibly simulated.

## Caption research and enforcement

Research reviewed 15 September 2026. Feed recommendations, search relevance and conversion are different outcomes. No platform publishes a stable universal caption recipe; tailoring is evidence-informed editorial work, followed by measurement on the user's posts.

| Platform  | Evidence and resulting writing policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instagram | Relevant event/topic/place words help recognition and historical search matching. Different recommendation surfaces predict different viewer actions. Use a useful opening and natural topic language, no hashtag stuffing or invented “link in bio.” [Instagram search explanation](https://about.instagram.com/blog/announcements/break-down-how-instagram-search-works), [Feed system card](https://transparency.meta.com/features/explaining-ranking/ig-feed/). These Meta pages were rate-limited during this review; retain that retrieval limitation and do not claim new 2026 weights. |
| Facebook  | Meta identifies unrelated, distracting captions and excessive hashtags as spam patterns. Write a coherent invitation tied to the media; avoid engagement bait. This does not establish a universal penalty for long useful text. [Official spam update](https://about.fb.com/news/2025/04/cracking-down-spammy-content-facebook/).                                                                                                                                                                                                                                                             |
| LinkedIn  | The March 2026 engineering account describes semantic content understanding, professional interests and interaction sequences. Lead with the real skill, professional conversation or outcome; avoid generic thought-leadership claims and jargon padding. [LinkedIn engineering](https://www.linkedin.com/blog/engineering/feed/engineering-the-next-generation-of-linkedins-feed).                                                                                                                                                                                                           |
| X         | Personalized recommendations depend on multiple relevance signals. Keep one clear message, real next step and intact URL. Use X's weighted counting, including normalized text and URL treatment, rather than JavaScript string length. [Timeline explanation](https://help.x.com/en/using-x/x-timeline), [character counting](https://docs.x.com/fundamentals/counting-characters).                                                                                                                                                                                                           |

Generated captions must contain no em dash or doubled-hyphen substitute. Default to no emoji; at most one genuinely useful emoji is allowed. No emoji piles, manufactured scarcity, generic viral hashtags, invented links or prices. Enforce text and platform limits after generation and again before publishing; use a bounded correction attempt and preserve the current caption if validation still fails. A validator can reject objective defects, but cannot guarantee persuasion or perfect factual interpretation.

## Backend boundaries

- Owner-scoped provider-group registry and immutable publication/delivery/snapshot tables, with an ordered migration and runtime grants. Existing design/caption saves remain compatible.
- Narrow authenticated account, preparation, publish, history, retry/cancel and analytics endpoints. Validate origin, current enabled owner, saved source revision, each account/placement and every nested private asset.
- Use exact profile IDs plus the explicitly owned provider group in every provider request. Never use a default group or a platform-name shortcut to infer ownership.
- Private R2 remains private. Provider retrieval uses a short-lived signed grant for the exact approved delivery/asset, with owner and cancellation checks, safe content types and video range support. No arbitrary URL proxy or public bucket.
- Separate publishing queue and staging bindings; preserve generation queue semantics. Provider keys, webhook secret and signing key remain server-only.
- Per-destination immutable requests enable different captions and formats even when Postproxy's shared body/media request cannot express them together.

Primary integration references: [API and idempotency](https://postproxy.dev/reference/overview/), [posts and analytics](https://postproxy.dev/reference/posts/), [profiles and placements](https://postproxy.dev/reference/profiles/), [connections](https://postproxy.dev/reference/profile-groups/), [platform contracts](https://postproxy.dev/reference/platforms/), [webhook signatures](https://postproxy.dev/reference/webhooks/). The complete official reference was saved locally for implementation; it is not committed.

## Verification and review gates

1. **Domain checks:** platform/format compatibility; JPEG/MP4 size and geometry; ordered carousels; Unicode/Arabic/emoji and X URL counting; no em dashes; factual caption checks; correct provider payloads.
2. **Durability:** double clicks, HTTP timeout after acceptance, queue duplicates, worker restart, provider 409/422/429/5xx, idempotency expiry, partial failure, scheduled cancellation races, delayed media and unknown statuses. Prove no duplicate delivery of successful posts.
3. **Isolation:** both enabled owners; foreign profiles/placements/assets/jobs; forged media grants and webhook signatures; disabled owners; simultaneous account deletion; request size/origin validation. Use isolated PostgreSQL fixtures, never a working database for API tests.
4. **Analytics:** missing metrics versus zero, cumulative snapshots, duplicate snapshots, out-of-order timestamps, unsupported formats, view/interaction definitions, valid denominators, filter cohorts and CSV formula injection.
5. **UX review A:** complete desktop and phone flow, loading/empty/error states, keyboard and focus, connection cancellation, caption edits during generation, small-screen sticky actions, accessible names, contrast and reduced motion.
6. **UX review B:** real Postproxy sandbox round trips for images, Stories, carousels and video; schedule and cancel; inspect provider receipts and analytics; reload during work; compare Irsal's status with provider state. No paid audience posting.
7. **Release:** relevant tests, full lint/typecheck and build; additive staging migration; real sandbox secrets, publishing queue and webhook setup; staging deploy; `npm run verify:staging`; compare the active Worker version with its actual build. Check authenticated served UI and APIs after deployment.

Keep evidence truthful: passing a sandbox test validates the integration contract and recovery, not a live network's OAuth permissions, platform moderation or real audience metrics.
