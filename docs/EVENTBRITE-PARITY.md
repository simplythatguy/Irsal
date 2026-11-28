# Eventbrite feature parity

Research snapshot: 11 October 2026. This is an implementation ledger, **not a claim that Irsal has reached Eventbrite parity**. “Local” means implemented in the current checkout; production deployment is separate. “Partial” names the actual supported subset. “Missing” means code and end-to-end acceptance are still required. “Service” means implementation plus a provider, operational capability or commercial arrangement is required.

Scope includes public organizer and attendee products, help-center configuration options, APIs, mobile/onsite tools, Premium, and separately labelled legacy Music features. Eventbrite does not publish a versioned exhaustive feature manifest. Some features vary by country, account, event type or rollout. Official indexed help content was inspected; direct page requests returned HTTP 429. Old blog announcements are not treated as current availability when newer help contradicts them. No third-party accounts, purchases or campaigns were created.

## Creation and publishing

Source: [Create an event](https://www.eventbrite.com/help/en-us/articles/551351/how-to-create-an-event/), [recurring and timed entry](https://www.eventbrite.com/help/en-us/articles/692566/create-a-recurring-or-timed-entry-event-in-eventbrites-new-recurring-event/), [privacy](https://www.eventbrite.com/help/en-us/articles/305873/how-to-manage-the-privacy-settings-for-your-event/), [copy an event](https://www.eventbrite.com/help/en-us/articles/764450/how-to-copy-an-event-page/), [collections](https://www.eventbrite.com/help/en-us/articles/386054/), [online events](https://www.eventbrite.com/help/en-nz/articles/337081/how-to-set-up-an-online-only-event/).

| Capability | Irsal | Acceptance boundary / remaining work |
| --- | --- | --- |
| Event title, description, organizer, venue, date | Local | Existing owned event details and reviewed public snapshot. |
| Complete event artwork | Local | Existing image generation and saved cover; generation unchanged. |
| Multiple listing images and video | Missing | A single reviewed raster cover is supported. |
| AI-assisted creation and copy | Partial | Existing Chat, poster and caption tools; no automatic ticket/catalog setup. |
| Preview before publication | Local | Exact saved event and chosen cover reviewed in Guests. |
| Edit a published listing | Local | Explicit review; closing never leaks private edits. |
| Unpublish and close registration | Local | Separate draft/open/closed states. |
| Scheduled publication | Missing | Durable scheduled state transition and host receipt. |
| Explicit cancellation and postponement | Partial | Close registration; no attendee notification/refund cascade. |
| Time zones and calendar timestamps | Local | Explicit start/end instants; RFC 5545 download. Free-form event text remains separate. |
| Public agenda / lineup | Local | Reviewed agenda content; no artist directory. |
| FAQs and practical information | Local | Reviewed FAQ editor and public disclosure sections. |
| Unlisted direct-link events | Local | Unlisted by default with noindex; only explicitly listed pages enable search indexing. |
| Password-protected event details | Missing | Ticket access codes conceal tickets, not the whole event page. |
| Searchable public directory | Local | Explicit opt-in, keyword/venue/category/date filters and continuous cursor-paged scrolling (no page controls; Back restores the loaded list and position); publication remains limited to the two approved hosts. |
| Categories, tags and search ranking | Partial | Categories and keyword/tag search with chronological ordering; no personalized ranking. |
| Custom event URLs | Local | Reviewed custom aliases; original invitations and every previous alias retain access. Bookmarks and collection IDs remain stable. |
| Recurrence / date instances | Missing | Independent occurrence inventory and lifecycle, not agenda rows. |
| Timed entry / generated time slots | Missing | Per-slot capacity, ticket availability and check-in windows. |
| Multi-day / multi-location events | Partial | Text/agenda can describe these; no instance-specific admission model. |
| Copy complete event setup | Local | Copy event and Chat create an unpublished event from the saved plan, estimates, ticket catalog, registration form and page settings, with optional posters. Tasks, dates, spending and inventory reset; guests, orders, conversation and publication history stay with the source. Exact retries recover one copy. |
| Public collections and organizer pages | Local | Separate reviewed public profile, website/city/bio, collections and upcoming/past events. Unlisted or archived events stay hidden. |
| Online attendee resource page | Partial | Confirmed receipts reveal a private HTTPS meeting link; no resources CMS or identity-bound webinar attendance. |

## Ticket inventory and seating

Sources: [Ticket types](https://www.eventbrite.com/help/en-us/articles/644100/how-to-create-custom-ticket-types/), [ticket sections](https://www.eventbrite.com/help/en-gb/articles/571402/group-your-ticket-types-with-ticket-sections/), [reserved seating](https://www.eventbrite.com/help/en-us/articles/683914/how-to-set-up-a-reserved-seating-event/), [holds](https://www.eventbrite.com/help/en-us/articles/779653/), [promotional codes](https://www.eventbrite.com/help/en-us/articles/362532/how-to-set-up-discount-codes-for-one-or-multiple-events/), [bulk codes](https://www.eventbrite.com/help/en-gb/articles/203595/can-i-upload-a-list-of-discount-or-access-codes/), [add-ons](https://www.eventbrite.com/help/en-au/articles/624500/how-to-sell-additional-items-like-merchandise-for-your-event/), [donations](https://www.eventbrite.com/help/en-us/articles/460357/).

| Capability | Irsal | Acceptance boundary / remaining work |
| --- | --- | --- |
| Free named ticket types | Local | Separate descriptions, capacity and display order. |
| Event-wide and per-ticket quotas | Local | Database locks and constraints apply to public and native guest changes. |
| Minimum / maximum ticket quantity | Local | Per-type limits and a maximum of ten admissions across a mixed order. |
| Registration start/end windows | Local | Event and ticket windows enforced server-side and in the database. |
| Ticket descriptions and remaining counts | Local | Public options with optional counts. |
| Hidden tickets / access codes | Local | Case-insensitive code reveal; private codes omitted from public responses. |
| Per-ticket check-in window | Local | Enforced on first check-in, including manual check-in. |
| Reorder ticket types | Local | Native move-up action and persisted order. |
| Paid ticket prices | Local | Integer prices, seven currencies, preserved purchase amounts and native refund-policy configuration. Selling remains gated by a verified organizer account and processor acceptance. |
| Donation / pay-what-you-want | Service | Payments plus charity and regional eligibility rules. |
| Dynamic price changes | Missing | Time/quantity pricing rules and immutable order prices. |
| Start sales after another tier ends | Missing | Dependency-based availability. |
| Shared inventory sections | Missing | Multiple ticket types drawing from a section capacity. |
| Mixed ticket types in one cart | Local | Atomic free orders can waitlist together; configured paid checkout holds the whole cart and never charges for waitlist places. |
| Group offers / discounts | Missing | Quantity pricing and cart line items. |
| Discount amount / percentage codes | Missing | Access codes are not price discounts. |
| Code use limits / validity windows | Missing | Atomic redemption ledger and quota handling. |
| Cross-event / bulk imported codes | Missing | Owner-scoped code campaigns and import. |
| Reserved ticket holds | Partial | Payment checkout holds share capacity with free/manual orders and release only on verified expiry or settlement. Host-created reserved allocations remain missing. |
| Seat-map designer / reusable venues | Missing | Sections, rows, tables, labels and accessible layouts. |
| Pick seats / best available | Missing | Atomic expiring holds and assigned-seat receipts. |
| Price tiers / held seats | Missing | Seat inventory with pricing and access-code scope. |
| Merchandise / non-admission add-ons | Missing | Separate SKU inventory, variants, fulfilment and order items. |
| Door-only ticket sales | Missing | Distinct sales channels and box-office cart. |
| Will-call / delivery methods | Missing | Fulfilment settings and receipts. |

## Registration and guest operations

Sources: [Custom questions](https://www.eventbrite.com/help/en-us/articles/228823/how-to-create-custom-questions-for-attendees/), [order confirmation](https://www.eventbrite.com/help/en-gb/articles/385031/how-to-create-custom-order-confirmations/), [waitlists](https://www.eventbrite.com/help/en-nz/articles/811539/how-to-set-up-an-event-waitlist/), [manage orders](https://www.eventbrite.com/help/en-us/articles/855993/), [ticket transfers](https://www.eventbrite.com/help/en-us/articles/173384/), [desktop check-in](https://www.eventbrite.com/help/en-us/articles/126937/), [Organizer app](https://www.eventbrite.com/help/en-us/articles/883605/getting-started-with-eventbrite-organizer-our-box-office-solution-for-your-events/).

| Capability | Irsal | Acceptance boundary / remaining work |
| --- | --- | --- |
| Buyer name/email collection | Local | Bound, validated private registration records. |
| Short / paragraph answers | Local | Required/optional questions and private answer snapshots. |
| Single / multiple choice | Local | Server validation of accepted choices. |
| Terms acknowledgement | Local | Explicit unchecked agreement field; required acknowledgement enforced. |
| Conditional follow-up questions | Local | One-level conditions referencing earlier choice questions. |
| Questions scoped to ticket types | Local | Public rendering and server validation. |
| Per-answer quantity limits | Missing | Inventory for choice options. |
| Information for each attendee | Local | Optional host setting collects separate names, emails and scoped answers for every admission. |
| Post-order incomplete forms / reminders | Missing | Required answers currently precede reservation; no reminder delivery. |
| Copy forms from another event | Local | Owner-scoped question definitions copied into the current draft, with new IDs, preserved conditions and explicit ticket-scope mapping. |
| Custom confirmation message | Local | Displayed on the private receipt. |
| Confirmation / reminder emails | Service | Verified sender, durable delivery, bounces and retry semantics. |
| Custom email/PDF ticket templates | Partial | Printable browser ticket; no email template system or server PDF renderer. |
| Capacity-triggered waitlist | Local | Event and ticket quota overflow can waitlist the party. |
| Disable / bound waitlist | Local | Database-enforced setting and people limit. |
| Timed waitlist offers / release emails | Missing | Current host changes status explicitly; no expiring claim offer. |
| Add guests / complimentary admission | Local | Native manual entry; no charge or email implied. |
| CSV guest import | Local | Atomic, validated batches; owner and capacity protection. |
| Search/filter/paginate guest list | Local | Server search and stable pagination. |
| Guest notes and status editing | Local | Revision checks and preserved attendance counters. |
| Cancel / delete registration | Local | Explicit guest cancellation or reviewed host deletion. |
| Cross-event / ticket / seat transfer | Missing | Inventory-preserving reviewed transfer transaction. |
| Resend confirmation | Service | No email transport exists yet. |
| Organization-wide order search | Local | Orders search spans an event, its organization or the owned workspace; matches buyer and attendee details. |
| QR / printed admission ticket | Local | Opaque admission code is separate from the private management token. |
| Connected scanner / pasted code lookup | Local | Authenticated event-scoped lookup, then explicit admission. |
| Phone camera scanning | Local | Explicit camera action or local image decode, track cleanup and native admission confirmation. Physical-device acceptance remains separate. |
| Duplicate and wrong-event rejection | Local | Server-owned check-in state and exact revision. |
| Undo check-in | Local | Existing host action with revision guard. |
| Individual entry within a group | Local | Each admission has its own code and entry state; legacy group codes retain whole-party admission. |
| Offline and multi-device conflict resolution | Missing | Current check-in needs a network connection. |
| Onsite mobile applications | Missing | Responsive web UI is not an iOS/Android Organizer app. |

## Commerce and finance

Sources: [Payment processing](https://www.eventbrite.com/help/en-us/articles/705340/comparing-payment-processing-options/), [offline payments](https://www.eventbrite.com/help/en-us/articles/283889/), [payouts](https://www.eventbrite.com/help/en-us/articles/640593/), [payout breakdown](https://www.eventbrite.com/help/en-us/articles/111819/understanding-your-event-payout-amount/), [refund policy](https://www.eventbrite.com/help/en-us/articles/130304/how-to-set-a-refund-policy/), [refund operations](https://www.eventbrite.com/help/en-us/articles/990713/can-eventbrite-issue-refunds-to-my-attendees/), [Tap to Pay](https://www.eventbrite.com/help/en-us/articles/256477/www.eventbrite.com/).

| Capability | Irsal | Acceptance boundary / remaining work |
| --- | --- | --- |
| Online card checkout | Service | Organizer-owned hosted Stripe Checkout, atomic holds, exact retry identities and signed canonical reconciliation are implemented and locally tested. Real Stripe configuration and provider acceptance remain; sales stay disabled. |
| PayPal / local payment methods / wallets / instalments | Service | Processor, currency and country eligibility; not globally interchangeable. |
| Fee absorption / pass-through | Partial | Organizer absorbs processor fees; no Irsal application fee. Buyer pass-through is not implemented. |
| Tax calculation and invoices | Service | Seller jurisdiction, registrations, tax provider and compliant receipts. |
| Offline cash/check/invoice payment records | Missing | Payment status, collection workflow and unpaid-entry guard. |
| Full and partial refunds | Service | Native exact review, original-account idempotent operations, pending balances and individual refund reconciliation are implemented. Real processor acceptance remains. |
| Attendee refund requests | Local | Private buyer requests, captured policy/deadline, owner review/decline replies, linked refund decisions, lost-response recovery and request filtering. Notification emails and staffed escalation remain separate. |
| Automatic eligible refunds | Service | Policy engine, funding checks and durable execution. |
| Cancellation refunds / bulk order cancellation | Service | Exact affected-order review, financial operations and delivery. |
| Payout onboarding / bank accounts | Service | Native organizer-owned Stripe OAuth is implemented; verified provider configuration and real onboarding acceptance remain. Bank details stay in Stripe. |
| Payout schedules / history / statements | Service | Reconciled processor balances and settlement receipts. |
| Instant payouts | Service | Processor and bank eligibility; an app toggle cannot provide this service. |
| Reserves / chargebacks / disputes | Service | Financial provider lifecycle and support operations. |
| Multiple currencies / countries | Partial | CAD/USD/EUR/GBP/AUD/NZD/JPY pricing and separate-currency reports. Actual seller eligibility, settlement currency and country-specific methods require processor acceptance. |
| Tap to Pay / card readers | Service | Native device integration, processor certification and eligible devices. |
| Ticket printers / dedicated scanners | Service | Tested hardware integration; scanner keyboard input alone is only a subset. |
| Equipment rental / onsite support | Service | External operational partners, not a software component. |

## Promotion, discovery and reporting

Sources: [Promote your event](https://www.eventbrite.com/help/en-us/articles/577412/), [email campaigns](https://www.eventbrite.com/help/en-au/articles/365405/how-to-create-and-send-email-invitations-for-your-event/), [subscriber lists](https://www.eventbrite.com/help/en-gb/articles/643407/how-to-create-a-subscriber-list/), [Eventbrite Ads eligibility](https://www.eventbrite.com/help/en-us/articles/894181/requirements-for-eventbrite-ads/), [ads management](https://www.eventbrite.com/help/en-us/articles/638125/manage-your-eventbrite-ads-campaign/), [traffic/conversion](https://www.eventbrite.com/help/en-us/articles/840658/view-your-traffic-and-conversion-report/), [attendee reports](https://www.eventbrite.com/help/en-us/articles/496608/download-an-attendees-report/), [scheduled reports](https://www.eventbrite.com/help/en-hk/articles/183578/how-to-create-and-schedule-email-reports/), [permissions/report inventory](https://www.eventbrite.com/help/en-us/articles/362073/).

| Capability | Irsal | Acceptance boundary / remaining work |
| --- | --- | --- |
| Social creative, captions and scheduled publishing | Local | Existing exact-reviewed native Share; supported destinations remain unchanged. |
| Facebook event creation / ad campaigns | Missing | Current eight-platform contract does not include Facebook publishing or ad buying. |
| Email campaign composer and scheduling | Service | Consent-scoped lists, verified sender, durable operations and suppression. |
| Subscriber import / segmentation / deduplication | Missing | Guest lists and provider Contacts are not marketing subscriptions. |
| Unsubscribe / bounce / complaint handling | Service | Email delivery lifecycle with durable suppression. |
| Open / click reporting and retargeting | Service | Consented measurement and provider receipts; opens are not guaranteed human reads. |
| Marketing email RSVPs | Missing | Separate from native event registration. |
| Eventbrite marketplace search placement | Service | Proprietary network distribution; cannot be reproduced by copying screens. |
| Promoted listings / sponsored newsletter | Service | Advertising inventory and an actual audience. |
| Eventbrite Ads budget, pause, resume, invoices | Service | Separate ad platform and billing workflow. |
| Social advertising | Service | Ad accounts, permissions, billing and reviewed spend. |
| Tracking links | Partial | Bounded source parameter, plus an automatic per-post link on X, LinkedIn, WhatsApp, Discord and Slack posts; actual registration and check-in attribution; no view/conversion denominator. |
| Google Analytics / Meta tracking pixels | Missing | Consent-aware integration and CSP allowlist changes required. |
| Embedded checkout | Missing | Hosted Irsal link only; iframe/embed origin and payment constraints require design. |
| Guest and answer CSV export | Local | Full pagination and formula-safe cells. |
| Attendance by ticket / status | Local | Uses actual guest and check-in records. |
| Registration source report | Local | Explicitly labels supplied link source, not verified ad conversions. |
| Daily registration CSV | Local | UTC dates, actual records, bounded report window. |
| Revenue / net-sales / fee / payout reports | Partial | Actual ledger collection/refund/pending totals by currency and mode, UTC order-date filters and full CSV. Fees, taxes, disputes and bank payout reconciliation remain missing. |
| Traffic-to-checkout funnel | Missing | Consented instrumentation and defined denominators. |
| Multi-event reporting | Local | Event, organization and entire owned workspace scopes; UTC registration-date filters, attendance and CSV export. |
| Custom saved report definitions | Missing | Column/filter templates and saved scopes. |
| Scheduled emailed reports | Service | Scheduler plus verified email delivery. |
| Orders, transfers, holds and box-office reports | Partial | Owned order search plus checkout/payment/refund reporting. Inventory allocation, transfer and box-office reports remain missing. |
| Social engagement / inbox | Local | Existing provider-gated Monitoring, with missing-data and sandbox distinctions. |

## Attendee, organization and platform

Sources: [Attendee app](https://www.eventbrite.com/help/en-gb/articles/783059/how-to-use-the-eventbrite-iphone-app/), [find tickets](https://www.eventbrite.com/help/en-us/articles/319355/where-are-my-tickets/), [edit orders](https://www.eventbrite.com/help/en-us/articles/441118/how-to-update-your-ticket-registration-information/), [transfer to another person](https://www.eventbrite.com/help/en-us/articles/431834/how-to-transfer-tickets-to-someone-else/), [ticket access update](https://www.eventbrite.com/blog/eventbrite-app-tickets/), [contact hosts](https://www.eventbrite.com/help/en-us/articles/647151/how-to-contact-the-event-organizer/), [roles](https://www.eventbrite.com/help/en-ie/articles/509534/how-to-manage-roles-and-permissions/), [security](https://www.eventbrite.com/help/en-us/articles/344271/), [API](https://www.eventbrite.com/platform/new/api), [Zoom](https://www.eventbrite.com/help/en-us/articles/858681/how-to-set-up-a-paid-webinar-using-zoom-and-eventbrite/), [Premium](https://www.eventbrite.com/help/en-us/articles/193833/), [Music](https://www.eventbrite.com/help/en-us/articles/344384/eventbrite-music/).

| Capability | Irsal | Acceptance boundary / remaining work |
| --- | --- | --- |
| Discover / search by date, location, category, price | Partial | Public directory searches words, venue text, categories, event-local dates and free/paid prices without exposing hidden tickets. Radius/map search remains missing. |
| Like/save/share events | Partial | Public links and collection links; event bookmarks persist on this device. No cross-device attendee account or social likes. |
| Follow organizers / friend connections / recommendations | Missing | Public identity graph, privacy controls and delivery. |
| Attendee account / ticket library | Missing | Private per-registration capability link only. No attendee identity claim. |
| Recover tickets by verified email | Service | Verification and transactional delivery. |
| Mobile ticket and printing | Local | Private confirmation with admission QR and browser print/save. |
| Apple Wallet / saved ticket images | Partial | Downloadable PNG and browser printing contain the admission QR. Apple Wallet signing and pass updates remain missing. |
| Edit name and registration answers | Local | Private capability plus revision check, before check-in and if host permits. |
| Transfer ownership to another email | Missing | Email verification, claim and token rotation. |
| Cancel free registration | Local | Explicit party cancellation releases capacity. |
| Request refunds / change ticket type | Partial | Private refund requests and organizer decisions are implemented. Inventory-preserving ticket-type transfers remain missing. |
| Contact organizer | Partial | Explicit public email link; no durable support-message inbox. |
| Join virtual event | Partial | Confirmed receipt reveals host-supplied HTTPS link. |
| Independent organizer accounts / open signup | Constrained | Explicit repository policy permits only two enabled WorkOS-bound accounts. No access expansion was made. |
| Organizations / teams | Partial | Owner-scoped grouping exists; named teams are not shared membership. |
| Invite staff / roles / event permissions | Missing | Requires a reviewed shared-access model; no credential sharing. |
| Check-in-only staff access | Missing | Current check-in requires the full existing authorized host session. |
| MFA / profile / session security | Local | Existing verified WorkOS identity and authenticator protections. |
| Account deletion / private data cleanup | Local | Existing durable deletion and relational cascades include guest/ticket settings. |
| External REST API / OAuth applications | Missing | Internal authenticated routes are not a public developer platform. |
| Outbound webhooks / integration marketplace | Missing | Signed durable events, subscription management and delivery logs. |
| Zoom / livestream integrations | Partial | Link handoff only; no OAuth meeting creation or attendance sync. |
| CRM / automation / survey integrations | Missing | Provider adapters, permissions and reliable delivery. |
| Premium badge, ad credits, bundled promotions | Service | These are Eventbrite commercial/network benefits, not built Irsal capabilities. |
| Higher marketing send limits | Service | Verified email operations and quota plan. |
| Priority/live support and managed plans | Service | Staffed operations and a service agreement. |
| Music artist/venue tools, audit/device sales reports | Missing | Legacy specialist inventory. Eventbrite currently says it is not accepting new Music accounts. |

## Implementation sequence and non-negotiable boundaries

1. Complete and verify the free admission workflow: host setup → reviewed public page → validated registration → private ticket → check-in → truthful reports. Migrations `0012` and `0013` add ticketing and explicitly public discovery records without touching poster jobs, prompt routing or image requests.
2. Add cart/orders and individual admissions before mixed-ticket carts, transfers, seating, timed entry or money. These features must share one inventory transaction model; separate form fields would create overselling and refund inconsistencies.
3. Implement organizer-owned direct-charge checkout, signed webhooks, refunds and payout reconciliation around the selected merchant model and native connection flow. A payment success redirect is never a payment receipt. See [EVENT-PAYMENTS.md](EVENT-PAYMENTS.md).
4. Add verified transactional email and consent/suppression before reminders, waitlist offers, marketing, recovery or scheduled reports.
5. Add public discovery, profiles, collections and staff roles with explicit publication/access boundaries. Keep the current restricted Studio policy until the user intentionally changes it.
6. Handle proprietary distribution, support, hardware and country eligibility as business/service work. Do not count a link to Eventbrite, a mock response, a disabled button or an unconfigured provider adapter as parity.

Mobbin references inspected: [Eventbrite free registration](https://mobbin.com/flows/a94b807a-ad75-416f-978d-b30cce883861) and [paid checkout](https://mobbin.com/flows/2cd43d7d-47ab-4634-99a7-632733cc5a74). Useful patterns are distinct ticket selection, attendee details, visible totals and a durable receipt. Irsal retains its shared orange action roles and quiet event shell. No Eventbrite artwork or proprietary assets are copied.


## Verified local checkpoint

Implemented in this pass: configurable free/paid ticket definitions, mixed-ticket orders, individual attendee details and QR admissions, conditional registration forms and form copying, FAQ/agenda/calendar content, attendee edits, PNG/printing, camera/image scanning, event/organization/workspace order search and reports, opt-in discovery with price filters, device-local bookmarks, reviewed organizer pages/collections, and custom event links that preserve old invitations.

The confirmed payment architecture uses each organizer's own connected Stripe account. Native OAuth, hosted direct-charge card Checkout, inventory holds, immutable purchase snapshots, signed canonical payment/refund reconciliation, native partial/full refunds, attendee requests and private organizer replies are implemented. Payment reports distinguish currencies, test/live mode, collected/refunded/pending money and checkout reservations. Checkout remains disabled until Stripe configuration and actual provider acceptance exist. The two-account access policy and complete-poster generation workflow remain unchanged.

Automated checks: 990 tests, 147 security tests, lint, TypeScript, production build, browser-bundle security and existing performance budgets passed. The four carousel-limit regressions are part of the default suite. Detailed evidence boundaries are recorded in [STATUS.md](STATUS.md). Twenty-five browser acceptance groups use real route handlers and isolated PGlite, including failed saves, lost acknowledgements, pending writes across navigation, native publication review, mixed-cart recovery and attendee edits, QR lookup/check-in, image and synthetic-camera decoding, PNG/PDF/calendar/CSV output, scopes/search/collections, copied forms and preserved custom-link receipts. Stripe OAuth and the hosted payment page are explicitly simulated; signed fixture events still pass through the actual webhook, reconciliation and admission code. Buyer refund requests, native declines/replies, partial/full refunds, payment reports and exports use the same actual SQL handlers. WorkOS and unrelated Studio traffic are simulated. This is not proof of live WorkOS, physical camera hardware, email delivery, real payment settlement or production behavior. Layouts were inspected at 320/390/768/1440px, with dark Studio and reduced motion.

Migrations `0012` through `0018` are applied only to `irsal_local`; working counts remain three events, zero orders and zero guests. No QA records were inserted into that database in this pass. Real local runtime reads confirm the public directory, SSR page, missing-event API 404 and private-route authentication gates. Missing-event HTML is currently a noindex client shell with status 200; server 404 handling remains release work. Twenty-seven protected generation/prompt/provider/config files match this task's starting hashes. `worker.ts` adds only a payment-maintenance import and independent cron call; image and publishing queues are unchanged. No real paid-provider requests, external messages, commit, push or production deployment occurred.

Ignored evidence: `work/eventbrite-parity-2026-10-11/` contains the source baseline, official-source research results, browser harness/report/screenshots, exported ticket/financial artifacts and verification logs.

Coverage after the 13 October event-copy addition is 59 Local, 20 Partial, 41 Missing, 28 Service and one Constrained row. Real commerce acceptance, verified email delivery and identity recovery need configured providers. Recurrence, reserved seating, staff access and the other Missing rows still require implementation. Fees/tax/payout reporting and other Partial rows describe supported subsets, not full parity. Proprietary marketplace reach, advertising inventory, payout eligibility and staffed support are service capabilities. This checkpoint does not complete the user's request for full Eventbrite parity.

## Reusable event setup, 13 October 2026

Repeated events should reuse preparation without inheriting attendance or accidentally reopening last month's invitation. The sidebar's Copy event action reviews saved setup counts and lets the organizer rename the copy and choose whether to include existing artwork. It creates a new draft in the same owned organization/team. Poster text is unchanged and disclosed before copying; the new schedule must be set separately. This follows the reusable setup pattern described in [Ticket Tailor's event-copy workflow](https://help.tickettailor.com/en/articles/4967346-how-to-copy-an-event). The Eventbrite copy-help URL above returned HTTP 429 during this refresh, so its current page contents were not reverified.

Native and Chat copying share the owner-scoped `/api/events/:id/copy` route. All four source revisions are checked inside the atomic database operation. Fresh task, agenda, budget, canvas, ticket and question IDs preserve their internal references. Dates, task completion/deadlines, recorded spending, public snapshots, inventory and conversation reset. Guest/order/payment/publishing records and connected-account credentials are never copied. The organizer's existing payment connection continues to belong to its organization. Source draft/save guards and unconsumed-generation guards remain in force; no image or text provider runs during a copy.

Migration `0020_event_copy.sql` is applied only to `irsal_local`. Durable owner/request receipts retain canonical request hashes and survive event deletion so an interrupted retry cannot create a second event. Recovery opens the destination's current saved state. Chat uses the same native route and creation guard, refreshes the workspace and leaves the current screen selected. Focused route, SQL, Chat and browser checks cover lost responses, stale source reviews, foreign ownership, changed retry arguments, deleted destinations and copied Kanban/ticket persistence. Browser writes use isolated PGlite and synthetic authentication; multi-connection PostgreSQL contention, live WorkOS and production acceptance are separate. Current combined verification and capture limitations are recorded in [STATUS.md](STATUS.md); evidence is ignored under `work/event-copy-2026-10-13/`.
