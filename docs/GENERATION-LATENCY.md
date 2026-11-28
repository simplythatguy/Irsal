# Generation latency investigation

Updated 12 September 2026. Targets: complete first generation in 10–15 seconds, general edits in 1–3 seconds, and generated image edits in 5–7 seconds, with editable text and all existing quality checks retained.

The tested configurations do **not** meet the first-generation or generated-image-edit targets without quality regressions. Exact native text edits can meet the edit target in measured cases. This is a conclusion about the available, tested models and the current quality contract, not a proof about every possible future architecture.

## Changes retained

- Exact quoted text replacements and explicit native text colors use a conservative local path. Every existing format must retain its line grouping, font size, fit and pixel contrast; ambiguous, locked, compound or failing requests fall back to the normal pipeline. Save, undo and event reconciliation remain unchanged.
- All four independent standard-format adaptations can run concurrently. Each still receives the approved master and undergoes the existing rendered review.
- Native-edit and individual format timings are recorded.
- Initial copy and concept planning now run concurrently, using a compact exploration response without a discarded early art direction. Twelve isolated route calls with Gemini 3.8 Flash/low measured 2.83–4.36 seconds for this combined stage in 11 cases and 7.72 seconds in one. Actual custom study generation, visual selection, cleanup, editable reconstruction and review still follow. See [POSTER-PLANNING-LATENCY.md](POSTER-PLANNING-LATENCY.md).

A real date correction on the existing Quran Buddies poster took **2.59 seconds**, with no model calls and successful PNG/SVG exports in all five formats. This measures the edit and checks, excluding autosave and subsequent export time. It is not a guarantee for arbitrary rewrites or redesigns.

Speculative cleanup/reconstruction overlap was **removed**. In a live failed-cleanup attempt, review finished in 5.18 seconds but discarded reconstruction took 17.84 seconds, delaying the necessary cleanup retry by about 12.66 seconds. That exceeded the 4.35-second overlap available on the accepted attempt. The experiment also added a paid reconstruction request. Cleanup acceptance now precedes reconstruction again.

## Matched live image probes

Each comparison supplied identical prompt text and, for edits, identical source bytes. Outputs and failures were retained. These are exploratory single samples, not latency percentiles or a benchmark-wide quality ranking.

| Operation | Configuration | Observed time | Quality finding |
| --- | --- | ---: | --- |
| 1K complete poster study | GPT Image 2.5 Flare, high | 22.47–26.02 s | Internal reference only; still requires cleanup, reconstruction and review |
| Same study | Flare, medium / low | 14.01 / 10.69 s | No accepted finished poster; subsequent dependent stages still required |
| Same study | Gemini 3.1 Flash Image | 9.66 s | Added an unrequested logo and generic icon collage |
| Same study | Gemini 3.1 Flash Lite Image | 4.10 s | Returned a framed mockup and a conventional text-list composition |
| Scoped landscape-photo edit, 2K | GPT Image 2.5 Sunburst, high | 63.27 s | Best preservation among these observed edit outputs |
| Same edit, 2K | Gemini 3.1 Flash Image | 15.88 s | Redrew details outside the requested planting change |
| Same edit, only 1K | Gemini 3.1 Flash Lite Image | 5.96 s | Removed benches/people and expanded planting into paths; lower resolution |
| MSA lettering cleanup, 2K | Flare, low / medium / high | 13.48 / 16.89 / 21.71 s | All three retained large headline lettering |
| Same cleanup, 2K | Gemini 3.1 Flash Image | 13.85 s | Retained headline lettering and added a large green field |
| Same cleanup, only 1K | Gemini 3.1 Flash Lite Image | 4.15 s | Retained title/subtitle and changed the lower artwork |

A Sunburst cleanup probe failed with a transport error after 20.97 seconds; it was not counted as a successful latency sample. The [Flash Lite model specification](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite-image) limits output to 1K. Its results therefore do not establish equivalent final-artwork resolution. The current [Flare model specification](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare) describes the tested quality settings.

Even the low-quality Flare study and cleanup samples total **24.17 seconds**, before copy, planning, study selection, native reconstruction, font/pixel checks or final review. Those stages cannot all overlap: the cleanup needs the selected study, and a final review needs the actual finished pixels. The 5.96-second alternative failed both preservation and resolution requirements.

## Gemini 3.8 text-stage comparison

Matched captured planning and study-selection inputs were replayed with the original Zod schemas, prompt text, images and repeated-output guard:

| Stage | Medium thinking | Low thinking |
| --- | ---: | ---: |
| Direction | 10.80 s | 7.78 s |
| Study selection | 10.23 s | 4.87 s |

Lower thinking reduced latency and passed schema validation in these samples. That alone does not establish equivalent design judgment or final visual quality.

The actual MSA brief was also run through isolated copies of the real application routes and browser pipeline. GPT Image 2.5 Flare/Sunburst and all quality gates stayed enabled. An empty, fixed context replaced database reads; generated assets were stored only in the ignored laboratory directory.

- Gemini 3.8 for all non-image design/review stages: initial endpoint **100.90 seconds**; approved portrait after approximately **130.36 seconds** of active work. Four master-review passes were needed. A subsequent format request returned an incomplete response after 57.78 seconds, so the complete design failed. It is not a successful faster-generation result.
- Existing Astra design/review configuration: initial endpoint **187.43 seconds**, including two cleanup attempts; all five formats completed after approximately **319.60 seconds** of active work, with no remaining measured fit/contrast issues and successful PNG/SVG exports. Visual inspection still found uneven headline spacing, so automated acceptance should not be read as flawless design quality.

Both runs initially encountered missing font CSS in the isolated harness. The CSS was fixed and the exact saved drafts resumed, without repeating paid initial generation. The complete/portrait figures above sum active initial and resumed work and exclude the investigation pause; they are **not uninterrupted end-to-end measurements**. The resumed failure record stores 87.48 seconds for the completion segment alone; including its original 100.94 seconds gives approximately 188.42 seconds of active work before failure. The original and resumed records are preserved separately.

Provider defaults were not changed: these runs did not establish quality equivalence or target latency. These initial experiments stopped once those constraints were evident. The user's subsequent request reopened a bounded Flare/Sunburst comparison, documented below.

## Expanded Flare/Sunburst edit comparison

The follow-up completed 17 paired conditions on nine source images, generating 55 images including retries, with equal High-quality 2K settings. Routine cleanup and simple background edits generally favored Flare on latency at comparable visible quality. Sunburst controlled the requested region better in two city-edit repetitions, but both models still failed strict preservation there. One Sunburst cleanup approval was overturned after blinded inspection and a measured upward artwork shift. See [FLARE-SUNBURST-EDIT-EVALUATION.md](FLARE-SUNBURST-EDIT-EVALUATION.md) for all outcomes, limitations and the routing conclusion.

After that comparison, the user approved selective routing. Cleanup now starts with Flare and uses the stronger reusable prompt. Plain backdrop recolors start with Flare; complex or unclassified edits use Sunburst. Rejected attempts escalate to Sunburst, retaining High quality, 2K resolution, original-image review, and a three-candidate cap. A local JPEG alignment veto runs alongside the review request for cleanup and backdrop edits. Existing rendered poster and format gates remain required.

Four fresh jobs exercised the actual production helpers, provider adapters, asset writes and reviews in isolated storage. MSA, BuildFest and Arabic shared-bowl cleanup passed on their first Flare call in **27.79, 27.23 and 27.23 seconds**, respectively, with subsequent side-by-side visual acceptance. The coffee backdrop job was rejected after Flare plus two Sunburst calls, **133.50 seconds** total: all changed protected ice/condensation/tabletop details under the explicit original-preservation review. These are image-stage outcomes, not complete poster timings. This is the first measured sequential escalation here; it does not establish a faster successful image-edit path or meet the original time targets.

## Targeted inpainting follow-up

On 12 September, an isolated RapidOCR/OpenCV/LaMa prototype replaced the general image-generation cleanup call on five saved custom studies. The final CPU fill and compositing step took **0.29–2.79 seconds**. Separate detection, automatic icon/backing mask completion and the existing model review remain additional work; summing their replayed phases gives **7.01–16.64 seconds** of active cleanup work, not uninterrupted request latency. All five final candidates passed model review and visual inspection at the original 928 × 1152 study resolution, with zero changed pixels outside their masks.

This remains a prototype. The production cleanup outputs 1856 × 2304 artwork, so equivalent final export quality has not been established. A native 2K GPU run was interrupted after a driver failure; subsequent testing used CPU. The five examples informed tuning and do not constitute independent validation. Folding non-text mask regions into the existing study-selection response is the proposed next integration step, but its latency and selection-quality effects are unmeasured. Provider defaults and quality gates are unchanged. See [MASKED-CLEANUP.md](MASKED-CLEANUP.md) for reproducible tools, rejected approaches, timings and the integration boundary.

## Evidence

Private local evidence is under ignored `work/latency-lab/`: exact request manifests, source hashes, original provider timings and failures, captured route requests/responses, native documents and exports. The user's HAR and local browser evidence remain outside commits. The HAR's 191.3-second result is a separate run; comparing it with a different poster or retry history does not prove a speedup.
