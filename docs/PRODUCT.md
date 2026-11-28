# Irsal: an event campaign studio

Irsal turns an organizer's event brief into a beautiful, editable campaign that can be adapted, described, exported, and delivered from one workspace. The audience is event organizers and marketers across industries. Community and masjid requirements inform inclusive capabilities, not religious positioning. No Y Combinator eligibility assumptions have been verified in this work.

## The product promise

Describe the event once. Get art direction with typography and composition worthy of the event. Correct details without regenerating artwork. Adapt the same campaign to each screen and account. Know exactly what was sent, where, and when.

The differentiation is art direction, editable composition, and reliable distribution. A better image prompt alone will not deliver it. A finite layout catalog alone will not deliver it either. The generator must assemble and judge a new composition using constrained, editable graphic primitives, typography, uploaded assets, and verified event facts.

The [implemented design engine](DESIGN-ENGINE.md) separates art direction, artwork, editable composition, measured typography, rendered visual review and format adaptation. It was developed against the requested Google, Microsoft and Claude references. Its evaluation records actual outputs and failures separately from technical checks; consistent professional quality still requires a wider customer and designer pilot.

## Workflow

1. Describe the event in the studio. Attach assets if useful. Ask only for missing essential facts; never invent dates, prices, venues, speakers, or registration links.
2. Generate a campaign composition. The canvas is the primary result; every text, image, shape, and QR element remains editable.
3. Refine through direct controls or conversation. Text/content changes propagate; spatial adjustments can affect one format. Undo is a first-class operation.
4. Review feed, story, square, screen, and print outputs in the same studio. Recompose across ratios, preserve hierarchy, and flag clipping and unsafe text placement.
5. Draft and edit channel-specific captions from confirmed event facts.
6. Select individual connected accounts and placements, each with its own caption and asset. Preview exactly what each account will receive. Stories do not promise caption capabilities their platform lacks.
7. Publish or schedule with a receipt per destination. Failed destinations are retryable without reposting successful ones. Export files or a campaign pack when manual sharing or printing is appropriate.

## Visual direction

A quiet workspace around expressive posters: pale neutral navigation, white writing surfaces, precise sans-serif controls, large editorial poster typography, and real photography. Every page gives one task room to breathe. The canvas and one compact prompt are the default design view; layers, element controls, size options, and conversation history appear on demand. Campaigns and Accounts are real navigation destinations, with labeled links, active states, mobile access, and a collapsible sidebar. Caption writing uses one channel selector and one editor. Sharing reveals each destination's details and preview separately. Event facts and version history stay behind contextual actions.

Mobile is a task-specific layout: poster first, large tap targets, collapsible editing controls, a conversation composer, and native sharing where supported. A responsive/installable web foundation is the first delivery. Native iOS/Android distribution is a separate milestone, sharing the document format and API rather than a second design engine.

## Features to preserve and change

See AUDIT.md for code evidence. Preserve chat, fact extraction, direct text editing, uploads with roles, crop/focal controls, QR codes, Arabic/RTL, revisions, multiple formats, and destination-specific copy. Replace the session-only state, tightly coupled editor, free-form generated HTML, inferred social identity, platform-only destination selection, and silent fallbacks.

Support speakers, sponsor/logo groups, registration links, multi-session schedules, recurrence, and language-specific typography as broad event capabilities. Do not hard-code a religious domain or inject religious copy into general events.

## Release gates

### Foundation delivered in this build

New source and document model; working responsive studio; editable layer selection and positioning; typography/color controls; images and QR elements; coherent sample composition; multiple format layouts with overrides; durable campaign saving and revision history; downloadable SVG/PNG and campaign packs; factual caption drafts with optional model rewriting; provider integration boundaries and account/placement-aware preparation. AI and social availability must be shown honestly.

### Quality pilot

Connect generation credentials. Curate 30–50 real event briefs across dinners, lectures, music, sports, nonprofit, business, multilingual, sponsor-heavy, and dense schedule cases. Commission independent designer ratings of hierarchy, typography, appropriateness, originality, legibility, and editability. Require factual accuracy and no clipping in every format. Compare organizer time to a publishable result and manual correction count. Include Arabic shaping, long names, no-photo briefs, short/long titles, and changed dates. Choose pilot thresholds from baseline measurements rather than inventing success metrics.

### Production distribution

App-owned authentication; organizations and roles; isolated account groups; provider OAuth and entitlement reviews; durable job queue; idempotency and ambiguous-provider-outcome recovery; webhook verification; token refresh/revocation; timezone and daylight-saving handling; scheduled cancellation; failure receipts and selective retry. Exercise real test accounts before enabling customer publishing. Connection flow must allow several accounts on the same platform.

### Native apps and operational launch

Expo/native shell with shared types, mobile-specific editor ergonomics, share sheet, camera/photo picker, push receipts, safe offline drafts, conflict reconciliation, store signing and review. Billing and usage controls; rate limiting; moderation of public uploads where needed; observability; retention and deletion; accessibility and independent security review. Print prepress requires bleed, embedded or outlined fonts, color profiles, and printer validation; a high-resolution RGB export is not a CMYK press-ready file.

## Scope honesty

The private preview is a single-owner workspace. It is not yet a public multi-tenant SaaS, a native App Store binary, or evidence that the design generator meets the quality bar. Model and social connectors require credentials and end-to-end validation. No demo data should be presented as connected accounts, publishing receipts, or measured business outcomes.
