# Faster poster wording and initial concepts

12 September 2026. The opening planning stage now runs copywriting and three original visual concepts concurrently. Across 12 isolated route calls on six briefs, **11 combined planning stages took 2.83–4.36 seconds; one took 7.72 seconds**. Wording alone took **1.09–2.16 seconds**. These are measured samples, not an instant-response guarantee or a completed poster in 10–15 seconds.

## Implementation

- Keep the existing Gemini 3.8 Flash copywriter, defaulting to low thinking. Its text-only input boundary, output limits, factual checks and bounded correction loop remain in place. Explicit `GEMINI_COPY_THINKING_LEVEL` values still override the default.
- Run initial concepts independently using `DIRECTION_PROVIDER`. Auto selects Gemini when connected, otherwise the existing OpenAI design configuration. The Gemini default is 3.8 Flash/low, configurable with `GEMINI_DIRECTION_MODEL` and `GEMINI_DIRECTION_THINKING_LEVEL`.
- Request only communication intent and three concrete explorations. Previously the director also wrote a winner rationale and full art direction that the visual selector subsequently replaced. The resolved direction is now written once, from the actual selected study.
- Start custom image studies only after both tasks succeed and the copy passes its checks. The director cannot replace the approved words. Failures identify the copy/concept branch and preserve the provider error without waiting for an unrelated request.
- Keep three custom studies, High image quality, specialist visual selection, cleanup acceptance, editable reconstruction and rendered quality gates. No stock artwork or prepared poster replaces a custom first result.

`copy_ms` and `direction_ms` overlap. `planning_ms` measures the combined wait; adding the two branch durations would overstate elapsed time. Network conditions, uploaded images, longer context, rate limits and correction attempts can increase the result.

## Actual route measurements

The real `/api/generate` handler used the updated prompts, schemas, provider adapters and copy guards. A read-only empty database stub isolated campaign history. There were no uploaded assets. The harness captured the complete study plan, then deliberately stopped before any image request. All six valid cases passed planning on the first copy attempt in each pass. The first valid pass measured:

| Brief | Copy | Initial concepts | Combined planning |
| --- | ---: | ---: | ---: |
| MSA meet and greet | 1.747 s | 4.108 s | 4.126 s |
| Arabic community iftar | 1.724 s | 3.693 s | 3.696 s |
| Hackathon with qualified sponsor | 1.815 s | 4.010 s | 4.017 s |
| Full evening programme | 1.784 s | 3.434 s | 3.443 s |
| Unconfirmed date and venue | 1.086 s | 3.711 s | 3.715 s |
| Constrained photography brand | 1.527 s | 3.537 s | 3.541 s |

A second pass after final prompt wording cleanup and applying the actual local low-thinking copy setting measured combined planning of 3.525, 3.458, 2.829, 4.364, 4.112 and **7.723 seconds**, respectively. Copy took 1.189–2.156 seconds. The brand-constrained concept call was the slower sample, completing successfully without a retry. It is retained, not excluded as an outlier. This pass used no benchmark-only thinking override. The two runs have minor prompt differences and are not a controlled before/after quality comparison.

Source/output inspection checked the Arabic date, admission and booking facts; all named programme sessions and prices; absence of invented missing logistics/registration; unconfirmed sponsor wording remaining in the description; and black/white/cobalt brand constraints across the concepts. The director still occasionally proposed generic imagery, imprecise colour names or unsupported font weights. A schema pass is not proof of excellent direction; actual image selection and typography checks remain necessary.

The valid evidence is in ignored `work/poster-planning-fast-02/` and `work/poster-planning-fast-03/`. An earlier manifest was corrupted by PowerShell's text-pipe encoding: Arabic became question marks, and a currency symbol/date dash were lost. Its Arabic, hackathon and programme samples are excluded. The corrected manifest was written and read as UTF-8 before all six cases were rerun.

## Rendered study check

The saved MSA and Arabic plans were passed through the real `createDesignStudies` helper, with High-quality 1K Flare artwork, three custom images per brief, and the existing Astra medium visual selector. Assets were written only to isolated local evidence storage.

Visual inspection found the selected MSA pizza/conversation illustration and Arabic shared-table photograph suitable as custom reconstruction references. Both still needed larger or rewrapped practical text. Some rejected alternatives were generic icon compositions, and one Arabic alternative used an unreliable landmark-like background. The selector also suggested an Arabic supporting line outside the approved poster blocks; exact-copy reconstruction must continue to exclude additions. These were **study checks**, not accepted editable posters or proof of broad quality equivalence.

The existing image/selection stages remained slow: MSA study generation took 20.40 seconds and selection 26.39 seconds; Arabic took 22.89 and 29.34 seconds. Those timings start from the saved plan and exclude copy/concepts, cleanup, reconstruction and final review. They are not a continuous full-poster measurement. Evidence is in ignored `work/poster-direction-visual-01/`.

## Other tested configurations

Separate matched-input probes of the earlier MSA planning prompt measured 41.94 seconds for the full Astra medium response, 21.74 seconds for a compact response, and 17.26 seconds for compact Astra medium with priority service. Astra low with priority took 11.30 seconds; compact Gemini Flash/low took 3.24 seconds. A matched copy probe measured 3.28 seconds with Flash/medium versus 1.86 seconds with Flash/low.

These probes used an appended compact-output instruction, while the actual route uses a rewritten prompt and new context. They isolate useful options but do not establish a strictly matched end-to-end speedup. Priority service was not adopted. OpenAI documents both [output reduction and parallelization](https://developers.openai.com/api/docs/guides/latency-optimization) as latency techniques; its [fast mode](https://developers.openai.com/api/docs/guides/fast-mode) adds premium service rather than removing dependent work. Gemini's [thinking configuration](https://ai.google.dev/gemini-api/docs/generate-content/thinking) supports the tested low setting; a lower thinking level alone is not evidence of equal quality.

## Reproduce planning only

This probe invokes paid text providers, never the image provider. Use a UTF-8 JSON file with `{ "cases": [{ "id": "example", "brief": "..." }] }` and a fresh ignored output directory:

```powershell
node --experimental-transform-types scripts/benchmark-poster-planning.mjs work/planning-new work/planning-cases.json low
```

Omit the final argument to use the actual configured copy thinking level. A `planningCompleted: true` result means the route reached image studies and was intentionally interrupted; it is not a successful complete `/api/generate` response. The tool refuses database mutations and asset writes and retains failed attempts. It does not change provider settings or the user's local database.

## Verification

All 207 mocked-provider tests, lint, typecheck and the production build passed. The added scheduling tests require both branches to start together, prevent completed concepts from releasing unapproved copy, and retain provider failure causes without waiting for the independent branch. Copy/schema tests preserve exact-word ownership and defer the winner until actual image selection. Existing artwork-route tests still pass without requesting new concepts for an image edit. The local copy setting was updated to low; no deployment was performed.
