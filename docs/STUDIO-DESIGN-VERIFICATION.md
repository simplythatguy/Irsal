# Linear Studio design pass — 11 October 2026

The user requested `npx getdesign@latest add linear.app` for **Studio only**. The import succeeded with getdesign 0.6.25 and saved the original analysis in linear.app/DESIGN.md. [DESIGN.md](../DESIGN.md) adapts that reference to Irsal; it supersedes the previous Notion-inspired palette.

## Result

Studio now uses Linear-derived neutral surfaces: near-black dark mode, white light mode, subtle tonal layers, one-pixel borders and compact Inter typography. Screen titles are 28px on desktop and 24px on phones. Irsal orange remains the primary action colour, with white labels on orange buttons, outlined secondary actions and neutral selection.

Overview, Plan, Chat, Canvas, Share, Guests, Monitoring, Inbox, Contacts, Settings, organizations and account management share the scoped palette. Event artwork supplies identity; status chips use concise text and small semantic dots. The composer, theme samples and native overlays follow the same hierarchy. The preview image rules explicitly override Vinext's inline cover default so complete posters remain visible.

Runtime changes are limited to `app/design-system.css`, `app/studio-preset.css` and `app/event-product.css`. Existing preferences, component callbacks, API contracts and image-generation code are unchanged. The public/auth root tokens in `app/studio-preset.css` are preserved; new palette tokens load through the existing lazy Studio cascade.

A start-of-pass SHA-256 baseline covers 144 UI/documentation files. All **27 public/auth files** in that baseline remain byte-for-byte unchanged, including the landing components, contact, root layout, sign-in and public RSVP stylesheet. The landing and Contact were also opened after the Studio changes.

## Evidence

- **120 loaded states**: 15 Studio routes × light/dark × 320, 390, 768 and 1440 CSS pixels. No document overflow, oversized page containers or captured JavaScript errors. Axe found no WCAG A/AA violations in 60 desktop/phone states.
- **30 interaction assertions** and seven expanded surfaces passed: primary-action contrast, keyboard focus, modal containment and focus return, mounted Plan headers, Event details, Share account/type/review, 320px dialogs and reduced motion. All seven expanded accessibility scans were clean. Share stopped before external submission.
- **Nine native workflow groups** passed using isolated in-memory records: checklist completion, exact budget units, notes, guest creation/search/check-in, cancellation of public-page review, one complete Canvas poster while paging/fullscreen, appearance preferences and mobile Inbox.
- **Four touch groups** passed: phone navigation and guest form, event sidebar, theme selection, and nested horizontal Share scrolling without unintended Studio navigation.
- Visual review prompted refinements to complete-poster previews, phone status text, Plan artwork insets and Inbox tones. The three affected routes were checked again in **24 states**, including 12 additional accessibility scans. Six appearance states were also checked. No errors or violations were found.
- The native PNG download and SVG export helper produced a complete 1080 × 1350 poster. The SVG contains one full image; its browser-rendered pixels exactly match the downloaded PNG.
- TypeScript, production build, performance budgets, browser-security guard and **32 focused regression tests** passed. `npx @google/design.md lint DESIGN.md` reported zero errors and zero warnings.
- Production bundle guards measured 116,510 bytes gzip for the public entry, 397,074 for Studio and 7,954 for public CSS, within their current budgets. The browser-security guard checked 83 text assets and found no matched private configuration, prompts, secrets or source maps.

Detailed reports, baseline hashes and screenshots are in ignored `work/linear-studio-2026-10-11/`. `screens-refined/` contains the final Overview, Plan and Inbox captures; `screens/` covers the remaining routes. The original Linear reference is retained separately from the Irsal adaptation.

## Limits

The shared T3 preview opened but failed twice on snapshot with “Preview snapshot failed: Preview automation snapshot timed out after 15000ms.” Verification then used the repository's isolated Chromium fixture workflow. Authentication and every write in that harness are simulated; these results do not establish live WorkOS, provider delivery or production persistence. Device discovery returned no configured simulator and reported the Android SDK unavailable, so phone evidence is browser viewport/touch emulation. No generation request, external post, migration or deployment was performed.

## Icon navigation and visual attention follow-up

The subsequent simplification request changes the seven Studio destinations to icon-only controls at every width. Names remain in accessible labels and hover/focus tooltips; selection, unread indication, prefetch attributes and native navigation callbacks are preserved. Desktop targets are 40px and phone targets 44px.

Overview attention rows now show a real platform icon, concise item/account identity and a distinct connection, warning or unconfirmed symbol. Full status/error text remains available in an explicitly described tooltip and the original detail route. Sandbox labels stay visible. Overview section actions and Organizations use named icon utilities; scheduled rows omit the redundant Scheduled label when a time is present. Connection-read errors are surfaced, and All clear requires successful connection and delivery reads.

Verification in ignored `work/studio-simplify-2026-10-11/` covers 16 light/dark Plan/Overview states at 1440, 768, 390 and 320px, with no overflow or WCAG A/AA findings. Ten interaction groups verified all seven destinations, hover and keyboard labels, Escape dismissal, exact post links, unconfirmed status and reduced motion. Four touch groups passed. Three attention-read cases verified failed initial reads, successful retry and failed refresh. No captured browser errors remained. TypeScript, focused lint, formatting, production build, performance/security guards and 16 existing Overview/swipe regression tests passed.

The shared preview supported fixture setup and DOM inspection but again timed out twice on snapshots, so final screenshots and interaction checks used isolated Chromium. Phone evidence remains emulation: device discovery found no configured simulator and no Android SDK. All browser writes were intercepted. Public/auth source hashes remain unchanged; there was no deployment or external publishing.
