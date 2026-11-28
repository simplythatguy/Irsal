# UI consistency reference and verification record

11 October 2026. This pass addresses inconsistent controls, weak text contrast, arbitrary small typography and decorative copy across public pages and Event Studio. It keeps the installed shadcn base-luma preset and existing native workflows.

## Research coverage

Mobbin MCP returned **630 screen results (624 unique)** across 21 screen families: 390 web results and 240 iOS results. The first 16 results per family were visually compared in contact sheets: **336 views, 335 unique screens, including 128 mobile screens**. Twelve landing-page sections were also retrieved and four inspected. Counts describe actual retrieval and visual sampling; they do not claim 100 mobile examples for every individual Irsal page. Weak matches (commerce, trading or unrelated social surfaces) were not design precedents.

Screen families covered Overview, planning, chat, canvas/editing, publishing, guests, monitoring, inbox, contacts, settings, public invitations, authentication and contact. Screens inform composition and density; screenshots do not reveal authoritative CSS measurements or transition timing.

| Irsal surface     | Representative inspected reference                                           |
| ----------------- | ---------------------------------------------------------------------------- |
| Overview          | [Calendly](https://mobbin.com/screens/0bec909d-2037-4e45-a894-459df6b5efc9)  |
| Plan              | [Asana](https://mobbin.com/screens/2af90759-4ce5-4763-a3d0-796f38cb18e8)     |
| Chat              | [Claude](https://mobbin.com/screens/be54eee2-7dce-401c-87f7-05decb33155c)    |
| Canvas            | [Canva](https://mobbin.com/screens/80951c78-8625-432f-a8a7-ecde0afd8dd0)     |
| Share             | [Buffer](https://mobbin.com/screens/24dca901-c14f-4d1d-b944-ab35a46ea031)    |
| Guests            | [Luma](https://mobbin.com/screens/77625847-95c6-46b2-b900-1b8647c84ed4)      |
| Monitoring        | [Hootsuite](https://mobbin.com/screens/a8978611-7602-45ce-b921-d27f6bc914ac) |
| Inbox             | [Intercom](https://mobbin.com/screens/d4d6efaf-d387-4211-9bdf-1c207d1f2714)  |
| Contacts          | [Calendly](https://mobbin.com/screens/222efb40-20b0-4c1c-9736-2e73661e420a)  |
| Settings          | [Airtable](https://mobbin.com/screens/e2439ba9-82b3-416a-a6df-332f863d58dc)  |
| Public RSVP       | [Luma](https://mobbin.com/screens/5bc26d95-1d0b-4dae-bbd0-15959edbdbb0)      |
| Mobile guest list | [Luma](https://mobbin.com/screens/714cff52-5dbc-4a9b-82da-fb910da4e4dc)      |
| Mobile canvas     | [Canva](https://mobbin.com/screens/177dfd9b-fd03-4699-a7cb-2c001255115e)     |
| Mobile planning   | [Asana](https://mobbin.com/screens/d6028f74-c15c-4e8d-aa4b-6b10faa9abcc)     |
| Mobile settings   | [ChatGPT](https://mobbin.com/screens/cb1e2e78-a7f7-4e76-a1e2-67d509361235)   |
| Authentication    | [Asana](https://mobbin.com/screens/0072f3d2-f9e2-4a09-b9b5-ea0b63e24698)     |
| Contact           | [Ghost](https://mobbin.com/screens/1527deac-3dd4-4fe0-9614-3f6a375ed5b2)     |

Patterns adopted: one clear page title; persistent navigation and composer; aligned text rows with restrained dividers; labels next to values; a limited spacing scale; readable secondary copy; compact forms; horizontal overflow within tab/filter rows; complete artwork as the visual identity; no decorative placeholder slogans. Existing Share discovery and the single-poster Canvas contracts take precedence over reference products' feature sets.

## Open-source implementation references

- [T3 Code shared Button](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ui/button.tsx), [Input](https://github.com/pingdotgg/t3code/blob/main/apps/web/src/components/ui/input.tsx), and [UI consistency guide](https://github.com/pingdotgg/t3code/blob/main/.macroscope/check-run-agents/ui-consistency.md): centralized Base UI primitives, shared variant/size ownership, coarse-pointer targets and selective transitions. T3's compact sizing is a reference, not an exact copy for Irsal's event forms.
- [Cal.com Button](https://github.com/calcom/cal.com/blob/main/packages/ui/components/button/Button.tsx): shared size and colour roles, 10px corner treatment and short state transitions.
- [Dub Button](https://github.com/dubinc/dub/blob/main/packages/ui/src/button.tsx): shared 40px default control, small operational type and state handling.
- [Supabase Button](https://github.com/supabase/supabase/blob/master/packages/ui/src/components/shadcn/ui/button.tsx) and [Documenso Button](https://github.com/documenso/documenso/blob/main/packages/ui/primitives/button.tsx): centralized CVA variants instead of screen-specific styling.

No reference artwork, brand graphics or commercial fonts were copied into Irsal. Mobbin images and downloaded source snapshots stay in ignored local work evidence.

## Applied decisions

[STUDIO-UI.md](STUDIO-UI.md) and AGENTS.md contain the durable contract. The baseline is Inter 14px controls/body, 12px secondary context, 24px screen headings; 40px default / 36px small / 44px phone controls; 10px text controls, circular standalone utilities and 14px menus. Page/subview headers stay mounted. Selection is neutral grey. Orange button fills use white labels; destructive red fills keep charcoal labels, and dedicated text tokens supply readable orange/red ink in both themes.

Public landing/contact, authentication, Overview, Plan, Chat empty state, Canvas utilities, Share controls, Guests/RSVP review, Monitoring/Inbox/Contacts and Settings use the same baseline. Slogans, decorative eyebrow headings and generic dialog descriptions were removed. Actual metadata, labels, provider limitations, sandbox labels, errors and irreversible consequences remain.

## Verification

The final local verification passed:

| Check                               | Result and scope                                                                                                                                                                                                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Regression suite                    | `npm test`: 934 passed, zero failures                                                                                                                                                                                                                                                                                          |
| Security regression suite           | `npm run test:security`: 97 passed, zero failures (overlaps the full suite)                                                                                                                                                                                                                                                    |
| Static checks                       | `npm run lint`, `npm run typecheck`, and an explicit lint pass over the four changed shared controls passed                                                                                                                                                                                                                    |
| Build                               | `npm run build` completed; no deployment was performed                                                                                                                                                                                                                                                                         |
| Public bundle guard                 | 84 browser text assets checked; no matched private prompts/configuration, secrets or browser source maps; deployment exclusions present                                                                                                                                                                                        |
| Performance budgets                 | Public entry 113,736 / 150,000 gzip bytes; Studio entry 394,547 / 400,000; public CSS 7,892 / 16,000                                                                                                                                                                                                                           |
| Responsive and accessibility matrix | 84 loaded screen/state captures: 320 / 390 / 768 / 1440px, light/dark Studio, public pages, authentication, seven feature dialogs, RSVP receipt/cancellation, Plan and Settings subviews; no reported WCAG A/AA axe violations, page overflow or JavaScript errors                                                             |
| Expanded surfaces                   | Eight further captures covered cost editing, event details/branding/accounts, Share type/review including its media-recovery state, and phone Overview; no axe violations, and each measured dialog fit within the viewport                                                                                                    |
| Native interaction checks           | 59 assertions covering mounted Plan heading, controlled primary hover/focus, dialog focus and restoration, exact Share account/type selection, no hover styling on brand circles, Reduce motion, all four format preview images, nested dialog focus return, contact history/scroll/focus restoration and direct contact entry |
| Event workflow smoke                | Budget save, retained/retried notes, guest creation and whole-party check-in, reviewed CSV import/formula-safe export, cancelled destructive review, and invalidated RSVP publication review passed with isolated in-memory data                                                                                               |

Computed primary text contrast was **5.15:1** at rest and **5.62:1** on hover. Dedicated ink tokens avoid reusing the orange fill as small text. Public modal body/description samples were 15.56:1 and 5.16:1. Axe's remaining manual-review entries concern the test-only fixture label, native modal/top-layer overlap detection, and Base UI focus guards. Keyboard checks waited for focus-guard redirection. Native public dialogs excluded underlying page controls; Chromium can move focus to browser chrome at the end of their tab cycle. These results are bounded checks, not a claim of complete accessibility certification.

A screenshot taken during a viewport resize initially appeared clipped; settled dialog measurements and screenshots confirmed 12px phone margins. Screenshot readiness now waits for actual screen content and transition settlement. Early spinner, unhydrated, and incomplete fixture captures are excluded from the final report. The before/after review uses only the loaded Plan and Guests baselines; the original Settings capture had an incomplete profile fixture and is not a valid comparison.

Local evidence is in `work/ui-consistency-2026-10-11/`: `verified/report.json`, `interactions/report.json`, `native-workflow-report.json`, the final check logs, screenshots, `review.html`, research snapshots and `verified-source-sha256.json`. This directory is ignored and is not a deployable asset. The checkout contained substantial existing changes and concurrent backend work. UI changes were compared with a task-start source backup, and the 54 UI-owned source files remained stable through the final checks. This pass did not edit generation requests, image-provider code, account authority or database mutations.

Browser fixtures were installed before Studio mounted and intercepted API writes. These runs do not establish real WorkOS, live provider, production persistence, or physical-device behavior. T3 preview snapshot calls timed out twice; the documented isolated Playwright workflow supplied the browser evidence. No mobile simulator was configured, and Android SDK support was unavailable. No paid image/social request, publishing action, deployment or commit was performed.
