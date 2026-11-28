# Poster generation evaluation

Updated 10 September 2026. Local development; the requested quality target is **not yet met**.

## Evidence so far

The first fixed50 run attempted every brief:43 rendered posters and7 provider failures. Every actual render was inspected independently of the model. Eight masters were accepted and35 rejected. This is a development review by the agent, not an independent designer study. See `work/benchmark/round-1/summary.json`, individual evaluations and `round-1-feedback.json`.

The additional10 Arabic briefs were attempted in round15:9 rendered and1 artwork timeout. The typography and architecture cases provided useful directions, but most compositions remained generic or had legibility/crop defects. One architecture master was accepted as a foundation. Its larger, more legible refinement is saved in round17; a runner exception occurred after the master was saved, before ratio testing. The failure and actual render are both retained.

Round16 tested two internal visual studies on BuildFest, latte and Arabic iftar. It exposed missing SVG path geometry in the rebuilt blueprint and omitted native alignment. The latte repair has much stronger text/background separation, but the set has not met the overall target. Model approval is never counted as agent approval.

Round20 stopped after eight attempts; it is **not** a completed60 run. Round30 completed all60 exact fixed prompts without individual critiques, interleaving categories with concurrency2. Its engine hashes match the frozen manifest with zero changes. Twelve requests failed; all48 actual rendered cases were inspected: four accepted master foundations,26 repairs,18 rejections. The accepted foundations are entertainment-synth, islamic-charity, arabic-architecture and arabic-poetry. Per-case `agent_review` remains separate from the model verdict. The median elapsed outcome across all60, including failures, was177.4s. No perfect quality rate or whole-pipeline speedup is claimed.

The user explicitly likes round30 entertainment-synth. Its flowing colour field, confident headline and quiet supporting text are a positive reference. The user also wants the latte ribbon direction preserved while correcting title contrast, monospaced details and uppercase descriptions. Cinema needs space allocated from its actual copy before image scale. Arabic iftar's crude geometric table must be replaced with recognizable, well-crafted artwork. Warm off-white and sepia treatments repeat excessively across unrelated cases; a coarse pixel audit supports that observation but does not judge whether an individual palette is appropriate.

Round46 contains native corrections to tech-a11y requested by the user: unnecessary code/cursor symbols removed, a quiet contrasting title field, and extra space above registration. Both actual master variants were inspected and have no measured contrast/geometry issues. These are explicitly labelled native repairs, not a claim that the AI automatically produced them. Aspect-ratio acceptance remains separate.

## Current reliability investigations

- Captured final responses in rounds36/38 repeated the same SVG segments until the output budget, wasting over100seconds. Round40 repeated identical edit patches. The integrated Gemini streaming guard detects repeated final-output cycles and cancels them without logging thoughts; duplicate patch targets receive at most one corrective request. Local validation remains mandatory.
- Round43 returned real distinct edits in3.2seconds, but round44's legacy transport also returned distinct edits. The newer response-format field alone is not established as the cause of improvement.
- The large keyed format schema produced HTTP400 in rounds47/48. Controlled probes49–51 show that removing numerical bounds from the provider's schema while retaining local validation gets the request through; merely switching the response-format field does not. Round52 produced all five requested sizes under both models. Actual rendered comparison is required before accepting those adaptations.
- Supporting-font selection, sentence-case checks, early colour exploration, duplicate-patch rejection, per-type format schemas and image zoom were integrated after round30 completed. The baseline remains preserved.
- Rounds55–59 compare30 actual image assets, edits and full-poster studies across Gemini, Flare and Sunburst. Round64 produced five actual OpenAI native reconstructions; Astra BuildFest is a strong master foundation, with ratios pending. See [the model comparison](IMAGE-MODEL-COMPARISON.md). Gemini then explicitly reported depleted credits; its retries stopped. OpenAI is now connected to the live app.
- The user's full-image→text-removal→native-type proposal is now the faithful reconstruction path. Text removal preserves the original full background; checks compare the study and cleaned image. One native composition restores the reference instead of generating two spatial reinterpretations. Round66 tests this full live path on three fixed briefs. The full60 repeat is still pending.

## Implemented quality controls

- Communication and approved copy are planned before imagery. A focused announcement has an85-word ceiling and no minimum; the entire source and useful omitted logistics remain available for captions. Explicit requests to print all details are recognized in English and Arabic.
- Fictional or unconfirmed sponsorship cannot become a confirmed organizer or unqualified claim.
- Two distinct1K internal visual studies are compared before reconstruction. Separate2K artwork is generated only when the chosen medium needs pixels. Internal studies can never become a flattened poster layer.
- Generated artwork is checked for accidental lettering and preservation of the original composition. One reference-preserving clean-art retry is available. All actual event words remain native text.
- Each approved copy block has one required geometry/style entry. Text alignment, line height, font, size and weight are explicit. Paths require actual SVG geometry; image layers require an allowed source. Open vector strokes support an unfilled interior.
- Supporting information has a minimum evaluation size of12px Latin /13px Arabic at delivery width:360px for feed/story/square,640px for screen,480px for print. Custom width scales from360 to640px with landscape aspect ratio, so custom16:9 and preset16:9 use the same reading scale. These are engineering floors, not universal accessibility certification.
- Contrast is checked on actual exported pixels at glyph/line level. Local texture is also flagged. Average background color is insufficient evidence of readability.
- Short glyph spans catch disappearing words that a line average can miss. Explicit text-field relationships check whether real type remains inside the padded background after fitting or resizing.
- A rendered selector can reject both concepts. Layout repair cannot silently rewrite facts, substitute artwork or alter locked layers.
- Arabic shaping remains native Unicode with zero letter spacing. Four licensed Arabic families were added; see [the source research](ARABIC-SOCIAL-TYPOGRAPHY.md).

## Aspect ratios

Saved uncomposed designs now fit proportionately into a new ratio rather than entering a fixed title/photo/footer layout. This conservative fallback preserves geometry and content, but may leave empty space; it is not an approved designed adaptation.

The AI reflow sees the actual master, original uncropped source artwork and crop measurements. Review compares the target with the master. Canvas resizing no longer automatically regenerates a different image: the original2K source is recomposed, while any existing approved variants remain usable. Focal-position diagnostics identify axes on which a crop adjustment has no effect.

A free replay rendered43 saved designs in all5 standard sizes (215 renders). It preserved content and proportions with no rendering exceptions. This verifies fallback behavior, **not** aesthetic acceptance of215 adaptations. Actual AI adaptations in rounds15/16 showed severe photo strips, microtype and changed visual emphasis despite model approval; those were rejected. All four additional ratios plus custom sizes still need acceptance for the final60.

## Speed measurements

Round1 median master-attempt time was162.058s (including provider failures as attempts). Stage medians: direction28.386s, visual study19.645s, artwork22.188s, composition59.439s, candidate rendering0.718s, selection11.304s and repair11.171s. Independent stage medians do not add to the median total. Ratio delivery is measured separately.

Round15's10 Arabic attempts had median155.639s and mean164.201s. Different briefs and changing engine behavior prevent interpreting that difference as a proven speedup.

Round18 compared Gemini3.1 Pro and Gemini3.8 Flash at medium reasoning on the same five saved studies/assets, without generating new images. Pro produced4 valid compositions and Flash3; neither produced an acceptable BuildFest reconstruction. Flash was faster on two paired Arabic cases and slower on latte. Both still needed visual repairs. A switch is not justified from these results. A separate low-reasoning Flash experiment is recorded in round21; inspect its pixels before drawing a conclusion.

No exact historical dollar spend is inferred from timing. Provider failures, schema failures, runner failures and rejected designs are separate outcomes. Keep every attempt and state whether a measurement was uninterrupted, resumed, master-only or all-format.

## Fixed prompts and reproduction

[The original50](poster-benchmark-50.json) contains10 Islamic,10 technology,10 cafe,10 entertainment and10 conference briefs. [The expanded60](poster-benchmark-60.json) preserves those exact objects and adds10 native Arabic briefs. Each prompt has a SHA-256 hash. Candidates, sibling ratios and retries do not count as new briefs.

The app runs on port3000. `scripts/design-benchmark-server.mjs` serves evaluation artifacts only on loopback3001, with no credentials. `public/quality-lab.html` uses the app's real fonts, API, measurement, SVG renderer and export. It never writes test campaigns into the user library.

Use a fresh round number for each attempt. `runBenchmark(round, ids, concurrency, feedback, withFormats)` runs fixed briefs. `stopBenchmark()` stops new cases after in-flight work is saved. Quota errors and repeated request-format errors also stop new work. `refineSaved(...)` reuses existing art; `runFormatBenchmark(...)` adapts a saved master. `scripts/compare-composition-models.mjs` explicitly compares saved inputs through the same provider adapter and composition contract. It is a paid CLI experiment and does not change the application's model.

`scripts/summarize-poster-benchmark.py ROUND` produces timing summaries and contact sheets. Use `--dataset poster-benchmark-50.json` for the historical50 baseline. A model-ready status is not independent visual acceptance.

## Research basis

[Editable Visual Design](https://arxiv.org/html/2609.04034v1) and [DesignAsCode](https://arxiv.org/html/2602.17690v1) informed visual studies, native reconstruction and rendered reflection. [Figma's Config identity process](https://www.figma.com/blog/how-we-shaped-the-visual-identity-for-config-2025/) and [Order's Make with Notion case study](https://order.design/project/make-with-notion) informed concept variation within a coherent identity. These are architectural and design references, not proof of Irsal's output quality; their artwork is not installed as poster templates.
