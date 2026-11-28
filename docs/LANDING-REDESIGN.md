# Landing rebuild, 11 October 2026

## Narrative decided before reference review

Audience: the person who has an event idea and ends up doing the planning, creative, promotion and guest administration. Their question is whether Irsal can keep that whole job together and help them do it faster.

1. **The whole promise.** An asymmetric opening with a short headline, a plain explanation of all-in-one event work and an always-available AI, actual Irsal event artwork, and one contact invitation. The secondary link leads into the event journey.
2. **One event, from beginning to end.** An interactive six-part journey: Plan, Create, Promote, Welcome, Host, Learn. Keep the same event identity as the selected stage changes. Show what the host gains and where the assistant helps. Give posting, captions, RSVP counts and check-in distinct meanings.
3. **The assistant is part of every step.** A small interactive example conversation with specific requests: develop an idea, adapt social captions, and find guest questions. Make the examples clearly illustrative. Human review remains part of publishing and replies.
4. **Room for your kind of event.** A deliberately composed, explorable gallery of existing Irsal-generated posters. Community and creative range provide the emotional payoff after the practical explanation.
5. **A clear next move.** A short FAQ resolves product scope and control; the final invitation opens the existing contact route.

This sequence comes from the event's dependencies and the visitor's questions, not a reference site's information architecture. Awwwards research will inform typography, space, color discipline, motion and interaction only.

## Initial design contract

- Taste skill: `design-taste-frontend` from Leonxlnx/taste-skill, installed with the requested skills CLI.
- Design read: event-platform marketing for busy hosts, with bold, playful, typographic composition and real event artwork.
- Dials: DESIGN_VARIANCE 8, MOTION_INTENSITY 6, VISUAL_DENSITY 3. Distinct section compositions, measured motion, readable content.
- Foundation: existing React/Vinext, CSS, Base UI/shadcn and Lucide. Preserve the Irsal mark, orange and accessible action roles.
- Page-level palette and coherent geometry; no generic equal feature-card grid, made-up testimonials or customer metrics.
- Actual public poster assets remain the primary imagery. No third-party reference artwork is shipped.
- Navigation and controls work by keyboard and touch; reduced motion keeps all content accessible.
- Preserve `/contact`, public anchors and the separate authenticated Studio boundary. Keep the image-generation backend unchanged.
- Current code supports host-operated event planning, RSVP/check-in and reviewed social workflows. Automated customer-difficulty detection is a product ambition; wording must describe assistant-supported review of available messages, not promise unverified continuous autonomous detection.

## Research and verification

The reference inventory and 100 visual observations are recorded in [LANDING-AWWWARDS-100.md](LANDING-AWWWARDS-100.md). Implementation lives under `components/landing/rebuild/`, with a single route import selecting the new composition. The previous landing remains in its original files.

The selected dials remain 8 / 6 / 3. The implemented composition uses a large left-aligned two-line promise opposite a gathering photograph and complete invitation poster; a six-part horizontal journey; an interactive example conversation; a full-width poster scroller; concise disclosures; and a large final invitation. Motion introduces the reading order and acknowledges selection without pinning or autoplay. Neutral selected controls and orange actions with white labels follow the shared project contract. Inter and Lucide are deliberate brand/installed-system exceptions to the skill's general defaults.

Useful reference treatments were Noho's asymmetric visual grouping, Butter's restrained neutral canvas, Aardvark's typographic clarity and the orange discipline of bleibtgleich and Boc.Studio. These influenced presentation, not section order. No third-party artwork or code was copied. The research covers 100 submission visuals, with selected live-site motion observations; it is not a claim of 100 complete live-site audits.

Local browser, screenshot, accessibility and performance evidence is retained in `work/landing-rebuild/verification/`. The implementation explicitly distinguishes illustrative AI responses from live product results and current host controls from future automatic issue detection.

### Completed local checks

- Ten browser acceptance groups passed against both the development page and the built local Worker: five viewport widths in both themes, six journey stages, keyboard and touch, AI selections, gallery/modal behavior, FAQ disclosures, Contact history/scroll/focus, legacy anchors, direct Contact entry, reduced motion and server-rendered content without JavaScript.
- No browser exceptions, failed requests, API writes or automated WCAG A/AA violations were recorded in the final run. These are public UI checks, not authenticated event/provider integration evidence.
- TypeScript, focused lint, five route regressions, production build, browser-security scan and repository performance budgets passed. Final gzip dependency totals: public entry 116,517 bytes, Studio 397,056 bytes, public CSS 7,906 bytes.
- Local Lighthouse: desktop performance 100, mobile performance 94; accessibility, best practices and SEO 100 on both. Desktop LCP 0.6s; throttled mobile LCP 2.9s; CLS 0 and total blocking time 0ms on both. These are lab results, not production field measurements; mobile LCP remains above the 2.5s target.
- The new page was also visibly inspected in the user's Arc browser after repeated T3 preview automation timeouts and an environment-disconnected notice. The earlier landing component and app layout were confirmed unchanged from the resume snapshot. The shared public stylesheet has only a logo aspect-ratio correction from this rebuild.

No deployment was performed. No image-generation or authentication backend file was changed for this landing rebuild.
