# Irsal design engine

Initial implementation: 8 September 2026. Latest architecture update: 10 September 2026.

**Current evaluation:** see [the 60-poster quality and latency protocol](GENERATION-EVALUATION.md) and [the image-model comparison](IMAGE-MODEL-COMPARISON.md). Round30 completed all60 attempts; all48 actual renders were inspected, with four accepted master foundations,26 repairs and18 rejections. Gemini later reported depleted credits; OpenAI is connected and available. The requested overall quality target is not yet met. Earlier results below are historical, not a pass claim for the latest changes.

Irsal now creates an art direction, generates or reads the artwork, composes an editable master, renders it with real fonts, and reviews the visible result before adapting the other sizes. The source of truth is a typed scene document. Titles, Arabic copy, dates, venues, shapes and artwork frames remain individually editable.

The workflow is implemented, with live-provider and rendered-output checks recorded below. This is a development evaluation, not evidence that every brief achieves professional quality or that a customer pilot has passed.

## Why the previous output failed

![Previous Story output](research/baseline.jpg)

The previous community-dinner poster inherited an unrelated demo flower, combined an inset image with a generic centered announcement, and reduced important details to small type. The original generator guessed glyph widths, returned every layout in one call and never saw its own rendered output. A valid JSON response concealed poor design.

New requests exclude demo and previous-campaign artwork. Explicit user attachments are preserved. The studio now opens blank; the old example remains only for compatibility and test fixtures.

## Working architecture

1. **Direction.** The design model resolves the audience, event category, invitation, reading order and retained caption details, then explores concepts with distinct colour strategies. It receives source qualifications and actual uploaded image pixels. Focused announcements do not inherit every line of a long brief.
2. **Visual study and artwork.** Two independent1K complete poster studies receive condensed research guidance and are compared as actual images. For a concept requiring raster artwork, a2K edit removes typography while preserving the full4:5 background, crop, fields and negative space. Review compares both images for remaining lettering and unintended changes. A retry keeps the original reference and uses the stricter edit model. The flattened study can never become a renderable layer. Supplied logos remain separate supplied assets; simple graphic concepts can remain native vectors.
3. **Editable composition.** One faithful reconstruction restores approved words near their original positions using real fonts, phrase breaks and measured spacing. It retains the complete cleaned background instead of cropping it into a generic photo panel. Removing the redundant second reinterpretation preserves the chosen concept and saves a composition call. Local validation rejects missing copy, unknown assets, duplicate IDs and unsafe geometry.
4. **Measured layout.** The browser loads the same bundled fonts used by export. Native glyph measurements drive wrapping, long-word fitting, spacing and safe-area checks. A deterministic solver resolves text frames and column collisions while preserving locked layers.
5. **Visual review.** A selector sees the actual fitted render and may accept, repair or reject the foundation. A creation gets at most one fresh direction after a conceptual rejection. A ready selection skips a duplicate master review only when diagnostics pass. The repair reviewer sees real pixels plus measurements. Glyph sampling checks both whole lines and short spans, catching a disappearing final word. Declared text fields are checked against actual text extents and padding. Repairs are bounded and format-scoped; model readiness remains separate from visual acceptance.
6. **Format adaptation.** The approved master is recomposed for Story, square, landscape and A4. Each layout must retain all layer IDs and exact content. Automatic artwork regeneration on resize has been removed: the original source is reframed without changing its subject. Custom dimensions use the same adaptation and review path.
7. **Studio.** Only the accepted result replaces the canvas. Progress stays beside the compact composer. A failed later stage retains its candidate in memory for retry. Editing or switching campaigns during a request preserves that newer work and saves the completed generation separately.

With OPENAI_API_KEY present, automatic server-side routing uses these roles. COPY_PROVIDER, TEXT_PROVIDER and IMAGE_PROVIDER override copywriting, visual direction/review and artwork independently. Local copywriting now selects Gemini 3.8 Flash; a live request on 10 September returned HTTP429 for depleted prepaid credits. Gemini remains configurable and is used when only its key is present.

| Setting | Default | Purpose |
| --- | --- | --- |
| OPENAI_DESIGN_MODEL | gpt-6-astra | Direction, study choice, native reconstruction, visual edits and adaptation |
| OPENAI_REVIEW_MODEL | gpt-6-astra | Rendered review at low reasoning |
| GEMINI_COPY_MODEL | gemini-3.8-flash | Poster wording, wording edits and captions (medium thinking; COPY_PROVIDER=gemini) |
| OPENAI_MODEL | gpt-5.6-luna | Optional copywriter when COPY_PROVIDER=openai |
| OPENAI_IMAGE_MODEL | gpt-image-2.5-flare-2026-09-08 | Concepts and new2K artwork at High quality |
| OPENAI_IMAGE_EDIT_MODEL | gpt-image-2.5-sunburst-2026-09-08 | Scoped edits and strict text-removal retry |
| GEMINI_DESIGN_MODEL | gemini-3.1-pro-preview | Direction, composition, selection, edits and adaptation |
| GEMINI_IMAGE_MODEL | gemini-3-pro-image | Internal 1K visual study and separate 2K artwork |
| GEMINI_MODEL | gemini-3.8-flash | Rendered review, captions and rewriting; design fallback on a specialist model limit |

Planning requests use medium reasoning; visual reviews use a smaller response budget and low reasoning. Explicit transient provider refusals retry once. A specialist model limit can fall back to the configured general model, with the same validation and review requirements. Depleted project credits never trigger a second model call; quota failures on that model and ambiguous timeouts surface without repeatedly retrying the exhausted service. This fallback was exercised after the Pro review experiments hit a daily limit. Model names are configurable in .env. No key is sent to the browser.

## Rendering and editing

The canvas and exported SVG use the same renderer. It supports editable text, image/QR frames, rectangles, ellipses and paths, with rotation, rounded corners, strokes and gradients. The 50-family catalog (including nine Arabic families) supplies real weights, supported italics, and script subsets to both canvas and export. New direction requests receive full-catalog pairing guidance, a fresh exploration order, and recent font usage; this expands variation without fixed font-pair or layout presets. See [the editor and typography refresh](EDITOR-AND-TYPOGRAPHY.md).

Image crops use shared natural-dimension placement, zoom and horizontal/vertical focal positioning. Crop metrics retain effective source resolution; zoom does not create extra source detail. Contained artwork does not acquire black bars. Text uses native glyph metrics, grapheme-aware tracking and RTL alignment. Exports embed font and image bytes. PNGs use the document's actual pixel dimensions; the pack includes editable source and captions.

Chat wording edits reuse artwork. Short factual corrections skip recomposition when the title, geometry, styling and assets are unchanged and the text passes fit and pixel-contrast checks. Explicit image-edit requests use the existing artwork as a visual reference. Locked elements, factual text and asset lineage are checked when repairs or format changes are applied. Manual controls, undo, per-format positioning and revision history remain available.

## Evaluation

The synthetic cases in [design-benchmark.json](design-benchmark.json) separate engineering checks from visual judgment. Local development artifacts and intermediate failures are retained in ignored work/design-engine-tests. Representative reviewed renders are in research/.

The evaluation exposed several real failures before the current implementation: generic Flash-only compositions, excessive reasoning latency, invalid generated variant metadata, dropped format patches, critic oscillation, incorrect long-word fitting, image cropping and unnecessary black fills. These were implementation findings, not successful benchmark runs.

The accepted dinner example uses a forest-green linen field and oversized ceramic forms with editable cream typography. Additional live cases exercise a product launch, a long event title, English/Arabic and a family event. The accompanying benchmark records which checks actually completed; unrun seed cases are not counted as passes.

Historical verification at the initial implementation stage: 33 unit tests and 4 local API tests passed. Current verification is tracked in GENERATION-EVALUATION.md and the active work record. Browser verification completed a fresh generation and save, a date change without moving layouts, direct editing and undo, and a caption using the corrected date. Fifteen full-resolution PNGs decoded at the expected sizes across the family, bilingual and lecture cases. SVG retained editable text with embedded fonts and artwork; the five-image campaign pack unzipped with its source and caption files. A custom 1200 × 800 layout passed review, contrast checks and PNG decoding. The mobile caption view fit its 390 × 844 viewport without horizontal overflow.

Representative final outputs: [family campaign](research/family-formats.jpg), [bilingual campaign](research/bilingual-formats.jpg), [long-title campaign](research/lecture-formats.jpg), [product launch](research/launch-portrait.jpg), [typography-only campaign](research/type-final.jpg), [custom size](research/custom-final.jpg). These are actual exported compositions, not separate presentation mockups.

## Reference research

The expanded [design-quality research](DESIGN-QUALITY-RESEARCH.md) studies official brand systems, typography books, perception, copywriting, and graphic-design AI. Its [scoped knowledge file](design-knowledge.json) now informs direction, composition and candidate selection. The [9 September update](WORKSPACE-AND-QUALITY.md) documents two editable composition candidates, campaign continuity, variation guidance, rolling format work, early approved previews and current live timings. Earlier evaluation counts describe their original development stage.

Instagram profile pages were unavailable during research. Official brand artwork was used instead; this is a bounded reference sample, not a review of every current Instagram post.

- Google's I/O material demonstrates coordinated symbols, deliberate scale, experimentation and iterative art direction. [Google's design process](https://blog.google/innovation-and-ai/technology/ai/io-2026-google-ai/)
- Microsoft's campaign system combines dimensional objects, photography, illustration and expressive color with a consistent typographic voice. [Microsoft Design](https://microsoft.design/articles/humanity-in-focus/)
- Claude's campaign uses a clear conceptual gesture. Its design guidance emphasizes useful brand context. [Campaign artwork](https://www.anthropic.com/news/claude-is-a-space-to-think), [design-system guidance](https://support.claude.com/en/articles/14604406-claude-design-admin-guide-for-team-and-enterprise-plans)
- Planning, assets, editable composition and visual reflection are supported as architectural leads by [DesignAsCode](https://arxiv.org/html/2602.17690v1) and [Editable Visual Design](https://arxiv.org/html/2609.04034v1). Their reported results do not establish Irsal's performance.
- Provider behavior follows Google's [image-generation](https://ai.google.dev/gemini-api/docs/image-generation) and [thinking configuration](https://ai.google.dev/gemini-api/docs/generate-content/thinking) documentation.

## Remaining product work

Persistent brand profiles beyond the new campaign creative-direction field, multi-page/carousel composition, server-persisted generation jobs, spend telemetry, a permissioned real-brief benchmark and independent designer/organizer ratings remain future work. Generation uses multiple model calls and can take minutes; latency and cost need measured product targets.

Dense schedules, complex sponsor systems and repeated brand-series generation need broader coverage. The 12 seed cases are not a 12-case pass claim. No professional review panel or customer acceptance rate has been measured.

The app remains local. Native iOS/Android binaries, public multi-tenant operation, provider OAuth and reliable live publishing are separate milestones. Print exports are RGB everyday-printing files, not a CMYK prepress package.

Poster words and design decisions now have separate structured schemas and calls. The configured copywriter writes event details and exact poster copy; Astra receives that approved copy and returns communication hierarchy and visual direction only. Native layout schemas cannot rewrite words. Edits use the same split, merging approved copy with Astra geometry and preserving locked layers. OPENAI_REASONING_EFFORT applies only to the copywriter; direction remains medium, reconstruction and rendered review low.

The [copywriting and discovery research](COPY-AND-DISCOVERY-RESEARCH.md) adds the words-first method, bounded block length, platform-specific captions and source-grounded current context. Research context still uses Astra; poster words and captions select Gemini 3.8 Flash independently.
