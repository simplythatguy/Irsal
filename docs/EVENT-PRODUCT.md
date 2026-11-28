# Event product

## Product decision, 11 October 2026

Irsal serves a small team running community gatherings, workshops and launches. The job is to get an idea to a well-run event, with less coordination work and a clear next action. Poster creation is one part of that job. This direction supersedes the previous deferred Overview and disabled RSVP design. The image-generation backend, durable jobs, prompts, paid-call guards and complete-image model remain unchanged.

The working loop is **Plan → Create → Promote → Welcome → Host → Learn**. An event owns the brief, preparation tasks, run of show, costs, a reviewed registration page, its guest list, creative work and delivery receipts. A task is a task; a scheduled post is a scheduled post; a registered guest is not an attendee until checked in. Automation must preserve these distinctions.

## Evidence and reasoning

- [Splash's 2025 survey](https://splashthat.com/resources/2025-events-outlook-report-lp) of over 1,000 US event marketers identifies budget, team bandwidth and low attendance as major difficulties. [EventsAir's 2026 study](https://www.eventsair.com/resources/state-of-events-report) reports budget pressure across 380+ professionals. These vendor surveys are directional evidence, not validation of Irsal's specific customer segment.
- [Eventbrite's 2026 Social Study](https://www.eventbrite.com/blog/reset-to-real-social-study-event-trends/) points toward personal, participatory local experiences. The inference for Irsal is to remove administrative work while preserving a host's event identity. It does not justify automating venue bookings, spending money, inventing guests or sending unsolicited messages.
- Logical dependencies: promotion needs accurate event details and a destination; registration needs a durable receipt and capacity handling; hosting needs a searchable guest list and running order; learning needs actual attendance and actual delivery data. A dashboard cannot replace these connections.

## Reference systems

Source inspected on 11 October 2026; upstream versions can change.

| Project | Source evidence | Pattern used |
| --- | --- | --- |
| [T3 Code](https://github.com/pingdotgg/t3code) | TypeScript/React, Tailwind 4, Base UI; shadcn base-mira with coss/spell registries; Effect server/runtime and authenticated RPC. Its architecture separates durable intent from side effects. | Shared semantic tokens, compact controls, persistent context, typed boundaries and honest completion states. No framework migration is necessary. |
| [Cal.com](https://github.com/calcom/cal.com) | Shared UI package, React, Radix primitives, Tailwind, Prisma; booking-specific composition. | Start with the concrete scheduling job; disclose secondary setup. |
| [Dub](https://github.com/dubinc/dub) | React/Tailwind, shared UI and semantic color packages, CVA button variants. | Product-wide button roles and restrained content hierarchy. |
| [Formbricks](https://github.com/formbricks/formbricks) | Radix/Tailwind primitives, shared components, React Query/Table, Prisma. | Separate public respondent experience from authenticated management. |
| [Supabase](https://github.com/supabase/supabase) | Shared React/Radix/Tailwind UI package. | Stable context and progressive disclosure in operational screens. |
| [Outline](https://github.com/outline/outline) | React, Radix, styled-components, shared state and editor components. | A calm shell and content-oriented hierarchy; consistency is architectural rather than a single library. |
| [Hi.Events](https://github.com/HiEventsDev/Hi.Events) | React/Mantine, React Query/Table; Laravel backend. | Registration, attendee management and check-in are real event operations, separate from promotional metrics. |
| [Documenso](https://github.com/documenso/documenso) | Shared UI, CVA/Tailwind, reusable form components. | Explicit review before a consequential action. |
| [Excalidraw](https://github.com/excalidraw/excalidraw) | React/Vite workspace and purpose-built interaction system. | The work itself occupies the canvas; tools remain secondary. |
| [Penpot](https://github.com/penpot/penpot) | React and React Aria primitives in the frontend package. | Accessible primitives plus domain-specific composition. |

T3 does not handcraft every interaction from nothing. It owns generated/composed components and centralizes geometry, color and typography. Irsal already has the appropriate React, Base UI, shadcn and Tailwind foundation. The change is to enforce that foundation consistently and complete the user journeys.

### Mobbin flows inspected

- [Luma creation](https://mobbin.com/flows/70a3e849-a039-482e-a704-c59c6ae1bea2): a recognizable event image, concise essential fields and an immediate management destination.
- [Luma events](https://mobbin.com/flows/9d326d82-8ff7-473e-a2e3-a32b3ba52a47): events remain recognizable by date and artwork.
- [Linear onboarding](https://mobbin.com/flows/cbaf58a9-fd84-4afe-b214-e65b24484013) and [earlier onboarding](https://mobbin.com/flows/64ae582c-747c-4c77-8629-812abcbef186): focused setup steps, optional team invites and contextual first work.
- [Eventbrite organizer profile](https://mobbin.com/flows/44c56cc4-3423-49b8-ad0a-6f8addc5910d): brand setup is distinct from the event itself.
- [Eventbrite home](https://mobbin.com/screens/944144ab-7283-47b6-be15-bee973984035), [Partiful events](https://mobbin.com/screens/32ad4b8b-508e-46b8-a8fb-2c248a97d166), [Linear milestones](https://mobbin.com/screens/212fda35-366e-4dc0-a1d1-3b679659d6ab): next-event context, poster identity and actionable work.
- [Luma guests](https://mobbin.com/screens/3e087d90-6cd2-4f6a-9f12-533ad7a5bae0), [Sweatpals check-in](https://mobbin.com/screens/e30ab761-7c33-40a0-948a-e241b8ea9412), [Meetup mobile attendees](https://mobbin.com/screens/968afcf8-57cc-42d7-9ab2-24bd98e59a27): status filters, search, direct check-in, and counts tied to actual records.
- [Later calendar](https://mobbin.com/screens/f7baf646-8efc-4e54-b5e4-8c9467e7e366), [Assembly post](https://mobbin.com/screens/ff810dc0-33f3-411c-baa2-3563375067fb), [Adobe Express sharing](https://mobbin.com/screens/0fec1880-d7ef-4369-a603-fa15b1b1346a): preview, destination and timing belong together before sending.

Flow previews were visually inspected at the sampled positions returned by Mobbin; this is not a claim to have exercised those third-party products. Additional comparisons included Posh, Calendly, ClickUp, Wrike and Slack. The local research index retains canonical links.

### Visual direction

[Awwwards event references](https://www.awwwards.com/websites/events/) include TEDxPortland, Design Bomb, Perform Europe, OFFF Forum, The Drool Creative Community and Readymag London Meetup. The useful commonality is deliberate type scale, strong artwork, disciplined alignment and one clear invitation. Spectacle belongs in the event's creative work; administrative screens prioritize readable information and fast controls. The references are inspiration, not copied assets.

Use Inter for operational text, one quiet editorial display moment on the overview, warm neutral surfaces, thin dividers and Irsal orange for the next action. Keep actual event artwork intact. A shared page header, section header, empty state, status chip, compact form and row geometry should cover new features without screen-specific styling decisions. Support keyboard use, reduced motion, narrow screens and light/dark themes.

## Completion criteria

1. A new organizer reaches a first event without a forced tour. Existing organizations and drafts resume.
2. Preparation templates produce editable, durable tasks, costs and a running order. Refresh and concurrent changes cannot silently lose edits.
3. The existing poster flow and exact reviewed Share workflow remain reachable and unchanged at the backend.
4. The host reviews a public snapshot before publication. Only explicitly published event fields and one approved cover become public.
5. Free RSVPs persist with idempotency, capacity/waitlist handling and a private management receipt. Guest data never appears in public reads. No email delivery or paid ticketing is claimed.
6. Hosts can add/import/search/export guests, manage status and check in confirmed guests; deletion requires confirmation. Event and account deletion cascade to this data.
7. Event-day and follow-up work uses the same event context. Attendance and delivery outcomes remain separately labelled.
8. Test ownership, stale revisions, capacity races, replay, cancellation, CSV safety, loading/error/empty states and responsive interactions. Record fixture and real-service evidence separately.

Production deployment and migration verification are separate from local implementation. The existing restricted account-access policy remains in force.


## Verification and delivery boundary

Implemented locally with migration `0011`; the poster-generation source and configuration hashes remain identical to the task baseline. The application uses its existing React 19/TypeScript, Vinext/Vite, Cloudflare Workers, Neon, private R2, Base UI and shadcn stack. No framework migration or extra runtime dependency was needed.

Normal authenticated local browser actions verified durable checklist/run-of-show changes, explicit public-page publication and host check-in. Signed-out local browsers verified RSVP receipts, confirmation recovery and cancellation. Three simultaneous real database registrations for one remaining place admitted exactly one person and waitlisted two. A separate, entirely simulated Studio browser verified budget cents, failed-save recovery, CSV import/export, guest edits/check-in, exact destructive review, consent invalidation and responsive/dark layouts. Tests additionally cover owner isolation, revisions/replay, safe raster covers, pagination, atomic import rollback, public request limits and populated archived-event/disabled-account cascades. These evidence categories are kept separate in [STATUS.md](STATUS.md).

The public invitation renders reviewed content on the server, provides event-specific link metadata and retains known content on a transient refresh failure. Landing copy describes implemented host controls instead of promising automatic campaign decisions.

This is a locally working release candidate. Production deployment/migration and live provider certification have not been performed. Email delivery, paid ticketing, shared team membership and unrestricted account onboarding are not included or advertised. The broader long-term A-to-Z vision includes these later integrations; current UI actions do not pretend to have booked, charged, emailed or published anything without a real native result.

## 12 October workflow improvements

The exact Event details schedule is the private source for event date/time wording. Form & page previews the saved schedule, current reviewed public schedule and effective registration cutoff with its cause and time zone. Publishing checks both design and ticket-settings revisions and updates the public snapshot and calendar together. Closing keeps the previous published details. An end is optional when an exact start and zone are present; ambiguous or nonexistent local times require resolution in the native editor.

Task, guest and publication fields survive dialog dismissal and screen navigation within the authenticated session. Publication consent is never retained. Task drafts rebase onto newer saved values before display and submission, preserving fields the draft did not edit. Plan chooses its main action from actual readiness and its next task from urgency, with an explicit organizer override. Agenda items can belong to later event days.

Guests remembers each event's view, filters, search and pagination, including browser history. Whole-party admission and undo are named explicitly; individual admission remains available. A pending admission blocks Next ticket. Reports expose current-event totals and a table alternative for daily counts.

Public RSVP validates required choice groups before transport and moves focus to the accepted outcome. Checkout renders the server deadline as advisory; it does not establish payment or release inventory. Reviewed introductions and About/Tickets jumps retain management capabilities. Public discovery retains URL filters/history and browser-local saved-event changes. The landing page links to discovery; contact actions state the email handoff and expose copy feedback.

Local automated checks and inspected fixture screenshots are recorded separately from real provider, physical-device and assistive-technology acceptance. See [UI-ACCESSIBILITY-CHECKS.md](UI-ACCESSIBILITY-CHECKS.md).

## Location map, 2 November 2026

When the organizer has pinned an exact spot, guests see it on the same map the organizer used to place it. The event page's Location section and the ticket's arrival guide draw Studio's map view (`components/location/location-map-view.tsx`) without Pin mode. Guests can choose Map or Satellite and use Recenter; there is no 3D view (see docs/EVENT-STUDIO.md). Nothing they do moves the pin or writes anything. View as guest and the host's own event page use the same component.

**What it shows.** Only the reviewed public snapshot's address and point, which native publication already copies. Saved-pin IDs, place IDs and organization or team references never reach the page. A venue without a pin keeps its text and a Directions search link; the public page does not geocode.

**How it loads.** The map box has its final size from the first render: 300px on desktop, 260px on phones and 240px in the ticket. Until Google's map has drawn, the drawn placeholder fills it, so the page never shifts and never shows an empty box. The map code and the Maps SDK load only when the box comes within 400px of the viewport. The page reads the browser key from `/api/maps/public-config`, which needs no session because the key is restricted to Maps by referrer. Without a key (offline mode included), or when the first load fails, the drawn map stays. A later failure shows the picker's own Try again. The existing Content Security Policy already allows the Maps SDK, so the page needed no new origins.

**Verification.** `tests/browser/public-location-map.spec.mjs` uses the local Maps double, so it makes no Google requests. It covers the lazy load, the absence of any pin control, the drawn fallback without a key, the venue without a pin, and the map's geometry at 1440px and 390px in both themes. These are fixture checks of the control layer; Google's real rendering, gestures and attribution layout still need a browser with a configured key.

## Post attribution, 30 October 2026

Promote and Learn now meet. A post shared from Irsal to X, LinkedIn, WhatsApp, Discord or Slack carries the event's own guest-page link with a per-post token: `/e/<slug>?via=<token>`. A guest who registers or orders from that link is counted under that post. The host sees results where they already look. The Monitoring post detail shows Going and Checked in, and Guests → Reports lists each post that brought guests. A count of zero shows nothing. The redesigned event page can surface the same numbers later. [SOCIAL-PUBLISHING.md](SOCIAL-PUBLISHING.md#post-links-and-guest-attribution-october-30-2026) covers which posts carry a link and how review binds it.

**How the token travels.** The public page reads `?via=` when the guest submits, the same way it reads `?ref=`. The token joins the RSVP or order request, including the saved attempt that recovers a lost response. Paid orders record it when checkout starts, so the Stripe round trip never needs to carry it. The server resolves the token against the same event and owner inside the registration's own transaction. It stores the token on `event_guests.post_link` for a direct RSVP and on `event_orders.post_link` for an order; every line of the order counts. A malformed token is dropped before the request hash is computed. An unknown token, a token from another event, or another owner's token changes nothing. In every case the registration still succeeds normally. A changed `via` on a retried request ID is a different request, and replay rules reject it as for any other field.

**Privacy limits.**

- No cookies, local storage, fingerprinting, page-view logging or third-party pixels are involved. Attribution exists only when the guest submits a registration from a URL that still contains the token.
- Public reads, RSVP and order receipts, confirmation emails and QR codes never contain receipt IDs, delivery content or the token-to-post mapping. The QR code still holds only the public page URL.
- The token is opaque: 16 random letters and digits that say nothing about the post, account or owner. Anyone holding the post's link holds its token. Someone who copies that link elsewhere is still counted under the post. Guessing another post's token is impractical, and a guessed token can only attribute a registration within that token's own event.
- Counts are aggregates of real guest and check-in records, scoped to the authenticated owner. They are not page views, unique visitors or causal evidence that a post persuaded anyone. Guests who removed the query, arrived through a non-clickable caption or used a bio link are not attributed.
- Deleting a post receipt or the event removes its link. Guest rows keep the inert token, which then counts nowhere.

Migration `0030_social_post_links.sql` adds the table and both columns. It has not been applied to production; the release steps are in SOCIAL-PUBLISHING.md.
