# Flare versus Sunburst: expanded edit evaluation

11 September 2026. Follow-up to [the latency investigation](GENERATION-LATENCY.md), requested specifically to determine whether Sunburst's slower edits justify their time.

**The results do not justify Sunburst for every cleanup or simple image edit.** Flare was usually faster at comparable visible quality on those tasks. Sunburst controlled the intended planting region better in both city-edit repetitions, but still changed protected foliage. It also received one incorrect approval for a shifted cleanup image. Neither model establishes a general guarantee of faithful editing, and these tests do not meet the 5–7-second image-edit target.

No application model defaults or quality checks were changed by this evaluation. A routing recommendation is distinct from a verified implementation of automatic escalation between models.

## Method

- 17 paired conditions on **9 distinct source images**: 11 cleanup conditions and 6 scoped-photo-edit conditions. Conditions reuse some sources; these are not 17 independent designs.
- **34 model jobs, 55 generated images and 55 automated reviews**, including all retries. Both batches completed without transport errors. Each job allowed at most three image attempts.
- Dated `gpt-image-2.5-flare-2026-09-08` and `gpt-image-2.5-sunburst-2026-09-08`, both **High** quality, JPEG compression 95. Actual output dimensions were checked: 1856 × 2304 for cleanup; 2048 × 2048 for photo edits. Model capabilities were checked against the official [Flare](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare) and [Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst) documentation.
- Each pair began with identical source bytes, prompt and output settings. Both models started together; two pairs could run concurrently. Retries used each model's own reviewer correction. No masks were supplied.
- Cleanup used the application's exact review instruction, schema, acceptance rule and retry-reference policy. Review used `gpt-6-astra`, Low reasoning. An unsuccessful cleanup could continue from its latest result only if preservation passed; otherwise it restarted from the original.
- Scoped photo edits used an additional diagnostic review of the requested change and explicitly protected content. These retries always restarted from the original. At the time of this paired comparison, this was a benchmark policy; the later implementation below adds an explicit preservation review to the application.
- All **34 final candidates** were visually inspected against their sources under randomized A/B labels before decoding model identities. These are root-assistant visual judgments, not an external human study. Minor texture/compression differences were allowed; moving protected objects or changing unrelated content failed. Visual inspection could overturn model approval.
- Times below include image requests, reviews, retries and local handling for that job. They exclude experiment scheduling, manual inspection, native text reconstruction, format adaptation, storage and export. They are **image-stage timings, not complete poster latency**.

## Cleanup results

| Condition | Flare: elapsed / image attempts | Sunburst: elapsed / image attempts | Final visual finding |
| --- | ---: | ---: | --- |
| MSA, original prompt | 52.9 s / 2 | 38.1 s / 1 | Both usable; Sunburst avoided one retry |
| BuildFest, original prompt | 50.1 s / 2 | 76.7 s / 2 | Both usable; mild preference for Flare's complete logo removal |
| Arabic lantern poster, original prompt | 26.2 s / 1 | 39.5 s / 1 | Both usable, comparable |
| MSA, explicit wording | 27.5 s / 1 | 40.0 s / 1 | Both usable, comparable |
| BuildFest, explicit wording | 26.6 s / 1 | 36.4 s / 1 | Both usable, comparable |
| Arabic lantern poster, explicit wording | 25.9 s / 1 | 37.4 s / 1 | Both usable, comparable |
| MSA, reusable wording | 26.8 s / 1 | 37.9 s / 1 | Both usable, comparable |
| BuildFest, reusable wording | 26.8 s / 1 | 38.7 s / 1 | Both usable, comparable |
| Fresh vinyl poster, reusable wording | 21.6 s / 1 | 34.1 s / 1 | Both preserve the large disc and grooves |
| Fresh city graphic, reusable wording | 21.0 s / 1 | 33.2 s / 1 | Both preserve the large rounded panel |
| Fresh Arabic shared-bowl photo, reusable wording | 92.0 s / 3 | **Rejected after 41.9 s / 1** | Flare eventually preserves placement; Sunburst's approved image shifted upward |

Across the 11 cleanup conditions, Flare produced 11 visually usable final plates and Sunburst 10. Flare passed on the first attempt in 8 conditions; Sunburst in 9 after excluding its false approval. Flare used 15 image requests; Sunburst used 12. These counts include three prompt conditions and repeated sources, so they should not be read as population success rates.

Median elapsed time across **all** cleanup outcomes was **26.8 seconds for Flare and 38.1 seconds for Sunburst**. Means were 36.1 and 41.3 seconds. The Sunburst rejection remains in those elapsed-outcome statistics; 41.9 seconds is not a successful time-to-usable result. The original three-condition prompt alone was mixed: Flare was faster in two pairs, while Sunburst's median was lower because it avoided the MSA retry. Small samples and retry histories matter more than a single aggregate.

The explicit prompt added both a general instruction to erase every headline/organizer and hand-written descriptions of each poster's copy. It eliminated retries on those three examples for both models. The follow-up reusable prompt contained no event names or case-specific artwork descriptions. It also passed on the first attempt for both models on MSA, BuildFest and the two fresh graphic posters. The fresh Arabic photo exposed the remaining preservation risk. This adaptive follow-up supports better wording; it does not establish universal prompt reliability.

The reusable addition was:

> Erase EVERY poster word and numeral, including the largest event title, all headline lines and the organizer or brand name, not only small logistical information. This output is solely an empty background plate for separately reconstructed editable typography. Leave zero headline lettering, letter fragments, dots, diacritics or text remnants. Remove logos even when they appear on photographed objects, but retain the objects themselves and their nonverbal markings. Restore the continuous background underneath every removed word. Do not fill the emptied space with new decoration, enlarge or move any artwork, or remove broad creative shapes and color fields.

This was appended to the existing cleanup instruction and retained in the experiment manifests. The later implementation below adopts this reusable addition.

## Scoped photo edits

Each of three requests was repeated twice with the exact same original source and initial prompt.

| Task | Flare | Sunburst | Quality finding |
| --- | --- | --- | --- |
| Coffee: change only the upper navy backdrop to burgundy | **30.2–30.8 s**, both passed first attempt | **45.3–47.2 s**, both passed first attempt | Comparable; both preserved the blue tabletop, amber shadow, glass, ice and condensation |
| City: lavender in one specific bed, preserving all other planting | Rejected both repetitions after 3 attempts: 108.4 / 115.3 s | Rejected both repetitions after 3 attempts: 165.8 / 195.3 s | Sunburst better confined the edit to the intended bed, but changed protected tree/shrub detail; Flare also put lavender in other planting |
| Iftar: recolor only the tablecloth, preserving purple napkins/chairs and food | Rejected both repetitions after 3 attempts: 120.9 / 120.8 s | Rejected both repetitions after 3 attempts: 158.8 / 165.9 s | Both made attractive photos but regenerated protected food details; neither completed the exact faithful recolor |

Sunburst's first city call in the second repetition took 74.9 seconds, versus 44.1 seconds in the first repetition. That observed slow call remains included. There is no basis here for a production latency percentile or a guarantee that a model will always take its median time.

Overall visual preferences across the 17 final pairs were **2 Flare, 2 Sunburst, 13 ties**. Both Sunburst preferences were the still-rejected city edits. A relative preference does not mean a result passed the quality contract.

## The false approval

The reviewer accepted Sunburst's fresh Arabic cleanup in one pass, while Flare required three attempts. If automatic approval had been treated as final acceptance, this would have looked like a 50-second Sunburst win.

Blinded inspection instead found Sunburst had moved the scene upward: the sleeve enters higher, the shared bowl and diagonal table edge are higher, and more bottom dishes are exposed. A read-only image-alignment check confirmed the observation. Grayscale edge correlation over the protected lower artwork estimated **0-pixel translation for Flare's final candidate** and **28 pixels upward for Sunburst**, measured at the original 928 × 1152 scale, approximately 2.43% of canvas height. Sunburst's correlation rose from 0.299 at the original position to 0.760 after allowing that translation. Flare was strongest at the original position, at 0.789.

This is an estimated translation check, not a comprehensive perceptual score. It corroborates visible movement that matters when editable typography is reconstructed against the original composition. The Sunburst result was rejected. No quality gate was relaxed to count it as faster.

## Decision

Flare is the stronger candidate for routine cleanup and simple background changes: the matched usable examples commonly saved about **11–16 seconds** without a meaningful visible quality loss. Better cleanup wording also avoided entire extra image requests in the observed MSA and BuildFest cases.

Sunburst remains a reasonable candidate for difficult selective edits because it showed better spatial control in the city comparisons. Its slower call is justified only when it produces a verified result or avoids enough retries; its model name and an automatic approval are insufficient evidence. These results do not support blindly replacing every edit with Flare, or blindly paying Sunburst's latency for every edit.

An automatic Flare-first/Sunburst-escalation policy was **not measured in the paired comparison**. Its result and elapsed time cannot be obtained by simply combining independent paired outputs, since failure feedback and reference selection change subsequent requests. The later implementation test below measures the sequential flow separately.

Even the fastest High-quality image call in this round took 17.5 seconds before review; the successful simple photo edits took at least 30.2 seconds including review. The original first-generation and generated-image-edit targets remain unmet. The previously verified 2.59-second native date edit is a separate path.

## Adopted routing and implementation validation

The user subsequently approved selective routing. Cleanup starts with Flare using the reusable prompt above. The existing design-planning call labels a single plain backdrop recolor `background-color`; other, compound or unspecified edits use Sunburst. Every rejected attempt escalates to Sunburst, with three total candidates maximum. Provider/model environment overrides still apply. Cleanup/edit quality and resolution remain High/2K. Every candidate is reviewed against its original, and full initial instructions remain attached to retry corrections.

Cleanup and plain backdrop edits also have a bounded JPEG edge-correlation check for global translation. It vetoes strong measured movement even after model approval; it does not certify local fidelity or replace visual review. Offline replay of all 22 cleanup final candidates flagged the previously rejected Sunburst shared-bowl image and no visually accepted candidate. Several graphic examples remained explicitly inconclusive because removing large text reduced correlation. This is calibration on known examples, not an independent generalization test. A separate isolated Cloudflare Worker check successfully decoded the four fresh examples and the known shifted image: comparisons took 0.61–1.22 seconds and reproduced the expected alignment decisions. Candidate comparison runs while the model review is in flight.

Four fresh production-helper jobs generated six images, including actual sequential fallback, with isolated file storage and no user database access:

| Job | Actual route | Total image stage | Result |
| --- | --- | ---: | --- |
| MSA cleanup | Flare | 27.786 s | Approved; visually accepted |
| BuildFest cleanup | Flare | 27.228 s | Approved; visually accepted |
| Arabic shared-bowl cleanup | Flare | 27.225 s | Approved; visually accepted; no upward shift |
| Coffee backdrop recolor | Flare → Sunburst → Sunburst | 133.504 s | Rejected; protected fine details changed |

The coffee requests took 23.321, 39.608 and 43.457 seconds for image generation, with 10.112, 8.321 and 8.329 seconds for review/local comparison. This production edit review explicitly inspects small protected objects, materials and texture. It is more demanding than the earlier benchmark review: the two earlier successful coffee repetitions and this failed sequential job are different outcomes and review protocols, not interchangeable timing samples. New side-by-side inspection found the broad composition intact but fine ice, condensation and tabletop detail altered. The code correctly returned a failure rather than replacing the original artwork. Escalation is implemented, but it is not a guarantee of success or reduced total latency.

Model transport tests cover the routing, full retry instructions, original references, candidate cap and fail-closed review. Route tests check locked formats, no extra classification request, approved asset replacement and a failed edit's retained checks with no replacement document. Existing reconstruction, rendered layout, font-fit, contrast and format gates remain in place. The first-generation and generated-image-edit time targets remain unmet.

## Local evidence

Ignored evidence is preserved under `work/latency-lab/`, with exact prompts, source hashes, dated model IDs, token usage, dimensions, individual timings, all attempts and review decisions. No user database or private environment file was changed; the later implementation updates source routing defaults.

- `edit-routing-01/`: 12 pairs, 43 images; original and explicit cleanup prompts, repeated photo edits.
- `edit-routing-02/`: 5 pairs, 12 images; reusable cleanup wording and three fresh sources.
- Each batch's `blind/manual-review.json` records visual judgments made before decoding `blind/key.json`; `analysis.json` joins those judgments to the timed outcomes.
- `edit-routing-02/blind/arabic-holdout-cleanup-generic/alignment-check.json` retains the read-only geometry check.
- `edit-routing-combined.json` contains all matched final outcomes.
- `flare-sunburst-comparison.html` provides the original, both named final candidates, exact request, verdicts and links to every image attempt.
- `routing-implementation-live/` retains the fresh production-helper results, candidate images and side-by-side inspection views.
- `routing-alignment-replay.json` retains the bounded geometry check across the earlier cleanup candidates.

The benchmark scripts and private assets remain in ignored local evidence. The comparison page is local and has not been published.
