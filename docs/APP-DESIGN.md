# App visual design

11 October 2026. The app now carries the new landing page's warm paper, charcoal, restrained orange and event-led typography into the working product. This pass changes presentation, with the existing event workflows and action roles retained. Landing source remains unchanged.

## Layout decisions

- Keep the slim rail, event sidebar, seven-screen switcher and continuous composer. The workspace uses a warm neutral surface, quieter navigation and a clear composer focus state.
- Give working pages a common 30px heading, 26px on phones, and bounded reading columns. Inter remains the operational font; Instrument Serif identifies actual events.
- Overview uses larger complete-artwork previews, event titles and a real event count. Plan leads with event identity, facts and artwork, then the next task and setup rows. Checklist, running order, budget and notes retain their existing controls and saves.
- Chat visibly identifies speakers and keeps poster results compact. Canvas keeps exactly one complete centered poster. Share gives its account choices more desktop room while retaining one horizontally scrolling row, still on hover, with native type/review steps.
- Guests makes attendance totals and individual rows easier to scan. Monitoring increases the hierarchy of reported metrics; Inbox, Contacts and connected accounts share the same surfaces and control system. Missing metrics remain unavailable.
- Settings previews the Light, Dark and System palettes in its actual selection controls. Profile, security, shortcuts, reduced motion and archived events retain their native actions. Organization/library pages use the same heading scale, quiet empty previews and a truthful "No poster yet" state. Uncached legacy previews use a spinner.
- Sign-in uses the same typography and surfaces. Public RSVP pages have larger event identities, complete artwork, clear forms, light/dark palettes and readable confirmation/cancellation states.

`app/studio-preset.css` owns the Studio palette; `app/event-product.css` owns shared event layout. Existing screen styles remain in their respective files. No dependencies or animation library were added. No generation, provider, ownership, registration or publishing API code was changed by this pass.

## Verification

The T3 embedded preview timed out twice on snapshots. An isolated Chromium browser supplied the evidence. Fixtures were installed before Studio mounted, intercepted all app writes, and used fictional records. No configured mobile simulator was available; Android SDK support was unavailable. Phone checks used responsive viewports and touch input.

| Check                | Result                                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Screen matrix        | 15 app screens/subviews at 320, 390, 768 and 1440px, in light and dark mode: 120 loaded states; no page overflow or reported JavaScript errors                                                                 |
| Accessibility        | No reported WCAG A/AA axe violations in 60 app states, 19 sign-in/RSVP states and 7 expanded dialog/Share states                                                                                               |
| Pointer and keyboard | 30 assertions: persistent Plan heading, primary contrast/focus, dialog focus containment/return, Share selection and review, no circle hover treatment, reduced motion and narrow dialog bounds                |
| Native workflow UI   | Checklist completion, budget amount save, notes save, guest creation/search/check-in, cancellation of public-page review, one-poster paging/fullscreen, theme selection, reduced motion and phone Inbox thread |
| Touch                | Screen navigation and guest form, sidebar open/close, theme selection, horizontal Share scrolling without a screen swipe                                                                                       |
| Public UI            | Sign-in code step, RSVP confirmation, explicit cancellation review and unavailable event state; responses and writes intercepted                                                                               |
| Source checks        | TypeScript, scoped lint, build and 32 focused regression tests passed                                                                                                                                          |
| Bundle checks        | Public entry 116,512 / 150,000 gzip bytes; Studio entry 397,082 / 400,000; public CSS 7,954 / 16,000                                                                                                           |
| Browser security     | 83 browser text assets checked; no matched secrets, private configuration, server prompts or source maps; deployment exclusions present                                                                        |

Evidence lives in ignored `work/app-design-2026-10-11/`: source backups and hashes, browser scripts/reports, screenshots, and check logs. Initial captures taken before lazy content settled are superseded by `screens/`, whose harness waits for each screen's actual content. Source hashes were frozen for the final checks. The seven landing files match the previous landing verification hashes.

These are local visual, interaction and build checks. They do not establish live WorkOS, provider, database or production behavior. No publication, paid model/social request, deployment or commit was performed.
