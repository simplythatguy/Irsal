# Workspace and design generation update

Implemented locally, 9 September 2026.

## Campaigns contain designs

Campaigns now store a name and optional shared creative direction. Every design has its own scene document, conversation, unsent prompt, attachments and revision history. New design opens the full blank conversation view. Campaign creation also opens a fresh design in that campaign. The library can start another design in its selected campaign.

The current [T3 navigation pattern](T3-NAVIGATION.md) replaces the legacy folder tree: active cards with campaign context; compact settled rows. Settling is reversible and separate from archiving. Search covers names, campaign context and brief previews.

The composer uses one bounded surface with an automatically growing text area. Long words wrap; long prompts scroll within the field. Image attachments live inside the composer and do not create a canvas prematurely. Text controls appear when an editable layer is selected. The website uses a restrained ink palette, expressive editorial heading, actual poster previews and movement tied to state changes, with reduced-motion support.

The migration adds `campaign_groups` and a nullable `campaigns.group_id`. The existing `campaigns` table and routes remain compatible with older saved documents; rows now represent designs. `/api/designs` provides the clearer API name. The idempotent backfill groups legacy records without changing their content or revisions. Intentionally ungrouped new designs remain ungrouped. A consistent local SQLite backup was taken before migration.

## Research is connected

`lib/design-guidance.ts` selects contextual rules from `design-knowledge.json` for direction, composition and selection. Arabic/bilingual briefs receive script-specific guidance. Campaign creative direction and recent campaign concepts inform continuity; unrelated recent work helps the director avoid repeating the same visual premise.

The prompts remove default imitation of particular technology brands and blanket preferences for abstract sculptural artwork. Photography, illustration, collage, typography and ornament are considered according to the brief. Typeface-specific spacing replaces universal tracking/leading formulas. Event facts remain protected.

The director considers three conceptual approaches and selects one. The compositor then produces two editable arrangements of that concept using the same artwork. The browser renders both with real fonts; a visual comparison selects the stronger arrangement before measured and visual repair. These are two composition candidates, not two independently generated artworks. The existing mandatory reviews still run.

This is contextual prompting and evaluation, not model training or a calibrated taste model. Independent designer evaluation and a permissioned reference dataset remain future work.

## Latency changes preserve the quality path

Format composition and visual review use a rolling two-worker pool, so a completed operation can start the next format while its slower sibling continues. The landscape artwork reframe only blocks its own layout. The same models, 2K artwork resolution, fact checks, contrast checks and review budget remain in place.

The approved main design is shown while other sizes finish. It is a preview until the complete document passes review; editing and export are enabled for the accepted saved result. A job that finishes after navigation saves to its original design. If its original canvas was changed in the meantime, the completed result is saved separately.

## Live development evidence

| Case                            | Main design approved | All five formats complete | Artwork                                         |
| ------------------------------- | -------------------: | ------------------------: | ----------------------------------------------- |
| AFTER THE LAST TRAIN, live jazz |           about 75 s |                   166.9 s | Separate generated photograph, 2K               |
| COMMON GROUND, exhibition       |           about 97 s |                   130.6 s | Editable type and graphics; no image generation |

The selected jazz composition avoided subtitle overlap with bright light streaks. The exhibition selection identified a weak date color, then the review repaired it. Both retained editable title, date, venue and admission information.

These are two observed runs, not latency percentiles or a controlled before/after quality study. Full completion can still take minutes. The first run spent 65.2 seconds in direction/artwork/composition, 6.5 seconds in selection, 2.8 seconds in master review, 53.4 seconds adapting formats and 38.7 seconds reviewing them. The second run's absent artwork did not eliminate model latency: direction and composition took 82.8 seconds together.

The background test opened a new design, saved an independent unsent prompt, and returned to a previous design while the exhibition job ran. The exhibition result was saved to its original design; the new draft retained zero messages and an empty canvas. Local test documents are kept in a verification campaign for review.

At the time of this evaluation, generation still depended on the open app session. The current application now persists work to a Cloudflare Queue; the quality and latency observations in this document remain historical. Provider latency, broader customer briefs and independent aesthetic ratings still require further evaluation.

## Final verification and cache reset

48 unit checks and 7 local API checks pass, along with lint and the production build. Browser checks cover a fresh conversation, independent saved drafts and chats, a job completing after navigation, settling, gallery opening, story and landscape layouts, caption controls, and mobile prompt wrapping at 390 × 844 with no horizontal overflow. The active gallery's enabled text buttons passed the computed foreground/background contrast check.

A 3.97 MB photograph exposed Vinext's 1 MB multipart pre-dispatch limit. The framework envelope limit is now 11 MB; Irsal still enforces a 10 MB image limit. A regression test uploads and retrieves the full photograph. Framework plain-text errors now produce readable messages. The saved attachment was visibly verified inside the composer without creating a canvas. The Chrome extension blocked automated file-chooser access; the upload endpoint, storage and attachment rendering were verified separately.

Active build and tool caches were reset, and the local server restarted on localhost:3000. Automatic review rejected recursive deletion, so the old caches were moved into `work/cache-reset-20260909-174417` instead. These recoverable copies are not used by the app. Browser CacheStorage was empty, and the tab was reloaded ignoring the HTTP cache. Saved database records and revisions were checked against the pre-reset snapshot; credentials, generated assets and source files were preserved. Fresh caches are naturally created as the app runs.
