# Faster lettering and icon cleanup

12 September 2026. Exploratory prototype; the live generation path is unchanged.

## Finding

Replacing the second general image-generation call with targeted inpainting is a credible way to shorten Irsal's cleanup stage while retaining newly generated artwork. The prototype uses existing tools: [RapidOCR](https://github.com/RapidAI/RapidOCR) to locate lettering, [LaMa](https://github.com/advimman/lama) for textured fills, and OpenCV for simple fills and [seamless blending](https://docs.opencv.org/4.13.0/df/da0/group__photo__clone.html). No prepared artwork, reusable poster template, or flattened final poster is substituted.

The final local CPU replay took **0.29–2.79 seconds for filling and compositing**, with masks already available. That is not total cleanup latency: automatic mask completion and the unchanged model review are additional calls. It also does not establish a 10–15-second finished poster. The current high-quality custom poster study alone previously took 22.47–26.02 seconds; copy, direction, study selection, reconstruction, rendered review and selected-format preparation remain. See [GENERATION-LATENCY.md](GENERATION-LATENCY.md).

The important unresolved comparison is resolution: these candidates preserve the **928 × 1152 study**, whereas the current Flare cleanup outputs **1856 × 2304 artwork**. The experiment does not establish equivalent final export quality or justify reducing the production artwork resolution.

## What was measured

All sources are saved generated poster studies. The first three are the exact sources used by the earlier production-helper cleanup comparison. Earlier accepted Flare stages took 27.79 seconds for MSA, 27.23 for BuildFest and 27.23 for the Arabic shared-bowl poster, including review.

The final combined method was replayed on five studies using fixed settings, no hand-drawn masks, and CPU execution:

| Study | OCR detection | Fill and composite | Fill selected |
| --- | ---: | ---: | --- |
| MSA | 0.918 s | 0.298 s | OpenCV on nearly uniform background |
| BuildFest | 0.705 s | 2.787 s | OpenCV for flat regions; LaMa and blending for textured regions |
| Arabic shared bowl | 0.699 s | 0.319 s | OpenCV on nearly uniform background |
| Coffee / records | 0.854 s | 0.386 s | OpenCV on nearly uniform background |
| Cities conference | 0.682 s | 0.289 s | OpenCV on nearly uniform background |

The mask-completion call took 2.70–8.58 seconds across these cases. It identified the small functional icons, entire logo badges, registration highlights and divider rules that text detection alone missed. It was a separate Astra low-reasoning call in this experiment. These calls are not free and have not yet been folded into study selection.

The final candidates passed both the existing model review and separate visual inspection at their original study resolution. Review took 3.14–6.02 seconds. Adding the separately replayed detection, mask-completion, fill and review phases gives **12.50 / 16.64 / 13.19 / 9.54 / 7.01 seconds**, in table order. These are sums of active stage measurements, **not uninterrupted cleanup requests or finished poster times**. The first three are promising against the earlier approximately 27-second Flare stages, but the resolution difference prevents a like-for-like quality claim.

Fill timings include component classification, the applicable fill, optional blending and final pixel composition. They exclude model initialization, file encoding/storage, transport to a hypothetical cleanup service, queueing and review. LaMa initialization plus its small warm-up took 3.81 seconds in the final CPU replay. Initial installation and first library loading took much longer. Keeping a service warm would be an architectural choice, not something this local script proves.

These are exploratory samples, not latency percentiles. The two additional studies began as held-out cases, but their visible flat-field artifacts informed the combined method; therefore the final five results must all be treated as discovery evidence. There is no independent final-method holdout set.

## Method and preservation

1. Detect lettering with RapidOCR's PP-OCRv6 small detector, ONNX Runtime on CPU with four threads, minimum-side limit 960. Recognition is unnecessary: the cleanup mask needs letter locations, not transcribed copy.
2. Add normalized rectangles from an automatic vision call for missed text, icons, complete logo backings, narrow divider rules and close-fitting text highlights. Keep large creative shapes and photographs. Expand the combined mask by an explicitly recorded 10 pixels; narrower masks left colored remnants on BuildFest.
3. Measure each connected mask component's surrounding five-pixel ring, excluding all masked pixels. If at least 32 samples exist and the 95th-percentile maximum RGB deviation from the median is at most four, use OpenCV Navier–Stokes inpainting for that component. This is an experimental heuristic, not proof that a region is safe to erase.
4. For other components, run the verified Big-LaMa weights with a 512-pixel internal long edge, then blend with OpenCV `NORMAL_CLONE`. Keep the source and output at their original dimensions. A smaller internal fill does not improve the source resolution and may lose detail inside removed regions.
5. Copy the original pixels everywhere outside the mask and save a lossless PNG. All five final decoded outputs changed **zero pixels outside their masks**. This establishes preservation there only; a bad mask can still erase protected artwork inside it.
6. Apply the existing production lettering/functional-mark/preservation review through `reviewArtworkCleanup`. Continue to require visual inspection. The existing JPEG alignment check reports `inconclusive` for PNG candidates; the probe records this rather than claiming it passed. The separate exact outside-mask pixel check supplies the local preservation evidence.

OpenCV mutates the mask supplied to `seamlessClone`; passing `mask.copy()` is necessary. An early blending probe reused the mutated mask and incorrectly recomposited original text. That failed output was preserved and corrected in the reusable script.

## Failed approaches and operational limits

- OCR-only masks missed functional icons and complete text/logo backings. Fast text detection alone is insufficient.
- OpenCV Telea produced obvious smears. Navier–Stokes with complete masks worked on flat fields but left faceted patches on BuildFest's laptop and tabletop. The model reviewer approved that image; visual inspection rejected it.
- Plain LaMa with narrow masks left orange fragments on BuildFest. Wider masks removed those fragments, but direct pasting produced visible color patches on flat fields. Blending reduced hard boundaries; using classical fill for nearly uniform fields addressed the remaining haze in the discovery examples.
- Native-study LaMa on the RTX 4050 laptop reached approximately 0.54–0.55 seconds on warmed subsequent cases; the first padded native case took 2.67 seconds. New-shape and initialization costs were higher. CPU native-study inference took 8.49–9.46 seconds. Neither number includes detection or review.
- A full 1856 × 2304 GPU attempt generated one unreviewed candidate, then the GPU driver became unavailable. The run was interrupted; there is no successful complete 2K result. The cause was not isolated. The machine was not restarted, and subsequent experiments used CPU only. The reusable local probe defaults to CPU and rejects CUDA inference sizes above 1152.
- The 2K sources in that interrupted attempt were deterministic enlargements of 1K studies. Merely increasing dimensions does not supply new detail or prove parity with current generated 2K artwork.

## Integration path

This is the next cleanup candidate to qualify, not an enabled production provider.

1. Extend the **existing visual study selection response** with the selected study's non-text cleanup regions. Run OCR on its original pixels and combine the masks. This could avoid the dedicated mask-completion round trip, but its effect on selection quality and latency needs measurement.
2. Run the existing inpainting models in a small persistent service. Irsal's current Cloudflare Worker is an orchestrator, not the tested Python/Torch runtime; this requires separate hosting and measured upload, queue and cold-start behavior. No service has been provisioned by this experiment.
3. Return source/mask hashes, dimensions, lossless output and individual timings. Keep original-image review, the total candidate cap, failed-attempt evidence and the Flare/Sunburst fallback. A rejected masked candidate must not silently become an approved artwork asset.
4. Resolve the 2K/export comparison and test a new, fixed set of photographs, detailed illustrations, overlapping text, Arabic, embedded logos, gradients and boundary-touching text. Check complete native posters and actual exports, not only cleaned backgrounds. Do not activate based on the five tuned samples.
5. Measure uninterrupted request-to-editable-poster latency with retries included. Even eliminating cleanup entirely would not bring the currently measured initial image stage under 15 seconds. Reaching the original target also needs a separately validated faster custom-artwork path and shorter remaining serial work.

No speculative reconstruction overlap is reintroduced. A cleaned image still has to pass before native text reconstruction. The copywriter, captured-canvas ownership, save/recovery rules and selected-format workflow are unchanged.

## Reproduce the isolated probe

The scripts do not start the studio, access D1/R2, publish assets, or alter provider defaults. All private inputs and evidence belong under ignored `work/`.

The tested environment is Python 3.11.15, RapidOCR 3.9.2, ONNX Runtime 1.30.0, OpenCV 5.0.0.93, NumPy 2.4.6, Pillow 12.3.0 and Torch 2.11.0+cu128. The recorded CPU runs explicitly select CPU even though that wheel also contains CUDA support. An isolated environment already exists locally at `work/cleanup-lab/.venv`; packages and model files are not part of the application dependencies.

Obtain `big-lama.pt` from the [release used by IOPaint](https://github.com/Sanster/models/releases/download/add_big_lama/big-lama.pt). The probe verifies its published MD5, `e3aa4aaa15225a33ec84f9f4bc47e500`; the observed SHA-256 is `344c77bbcb158f17dd143070d1e789f38a66c04202311ae3a258ef66667a9ea9`. RapidOCR downloads and verifies its detector on first use. Retain the model/package versions with the run evidence.

Create a fresh evidence directory with a `manifest.json` such as:

```json
{
  "cases": [
    { "id": "example", "source": "work/my-sources/example.jpg" }
  ]
}
```

Run from the repository root in PowerShell, using existing local inputs:

```powershell
& work/cleanup-lab/.venv/Scripts/python.exe scripts/benchmark-masked-cleanup.py detect --root work/my-cleanup-run --models work/cleanup-lab/models
node --experimental-transform-types scripts/probe-masked-cleanup.mjs regions work/my-cleanup-run
& work/cleanup-lab/.venv/Scripts/python.exe scripts/benchmark-masked-cleanup.py inpaint --root work/my-cleanup-run --models work/cleanup-lab/models --device cpu --long-edges 512 --extra-padding 10 --blend poisson --flat-fill
node --experimental-transform-types scripts/probe-masked-cleanup.mjs review work/my-cleanup-run lama-semantic-512-pad10-poisson-flat.png
```

The Node phases use paid APIs: `regions` uses the configured OpenAI review model; `review` uses the application's configured production reviewer. They read credentials internally without printing them. `--experimental-transform-types` is required because the imported server module contains a TypeScript parameter property. Use a fresh directory or candidate suffix for a new attempt; scripts refuse to overwrite existing candidate/review evidence.

Omit `--flat-fill` and `--blend poisson` to reproduce plain LaMa. Use `--long-edges 1152 --device cpu` for native-study inference on these sources. An inpaint artifact remains `approved: false`; its separate review file distinguishes `modelAccepted` from `visuallyAccepted`, which starts as `null`. Retain failures and fill in the visual judgment after comparing the actual pixels.

Private evidence folders: `work/cleanup-lab/` (initial GPU/mask probes), `work/cleanup-lab-cv/` (classical fills), `work/cleanup-lab-cpu/` (CPU and blend discovery), `work/cleanup-lab-holdout/` (additional cases that subsequently informed tuning), `work/cleanup-lab-2k/` (incomplete run), and `work/cleanup-lab-final/` (final combined replay). The initial environment JSON was found null-filled; original bytes were retained and the package/model inventory was reconstructed with that limitation recorded. Other evidence JSON files passed a parse check.
