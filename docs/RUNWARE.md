# Runware image generation

Production configuration and the local defaults use **Sunburst** (`openai:gpt-image@2.5-sunburst`) for every generation, modification and format adaptation. It uses High quality through Runware, with Astra Fast creative direction and the owner-scoped `event-posters-20260923` reference release. The checked-in recipe is `poster-prompt-v9`; this source change has not been deployed. Verify the active runtime version after any release. Format jobs use Sunburst with a dedicated layout-only prompt and the saved source image, without new writing, pending attachments or later project branding.

All runtime image purposes are pinned to Sunburst; no key-based auto-selection or alternative-provider fallback remains. A stale Flare or other model override fails before image submission. Text-only Gemini/OpenAI services remain independent.

## Configuration

Server-only settings for the intended Worker:

```dotenv
IMAGE_PROVIDER=runware
RUNWARE_API_KEY=<the key for this environment>
RUNWARE_IMAGE_MODEL=openai:gpt-image@2.5-sunburst
RUNWARE_IMAGE_EDIT_MODEL=openai:gpt-image@2.5-sunburst
POSTER_PROMPT_MODEL=gpt-6-astra
POSTER_PROMPT_SERVICE_TIER=fast
```

Runtime code reads the server-only `RUNWARE_API_KEY`. Local configuration belongs in ignored `.env.local`; production credentials belong in Worker secrets. This checkout currently reuses the production AI credential with the owner's authorization while keeping its database, images, sessions and sandbox publishing separate. Do not print keys or expose them through client variables, responses, logs or commits.

Only a server-only Runware key enables image generation; OpenAI/Gemini text credentials never activate an alternative image provider. Legacy direct OpenAI image overrides are ignored by the application. Incorrect model settings and missing keys fail explicitly. There is no direct OpenAI image, FLUX, or alternate-model fallback.

GPT text calls also use `OPENAI_SERVICE_TIER=fast`; Studio Chat uses `STUDIO_AGENT_SERVICE_TIER=fast`. Both are explicit in production and local Worker configuration. All supported GPT text transports normalize the equivalent `priority` alias to Fast and reject slower overrides. Fast changes serving priority independently of reasoning effort.

All seven non-secret generation settings (provider, new/edit models, prompt model/tier, reference release and reference director) are explicit in `wrangler.jsonc` and `wrangler.local.jsonc` and checked by the release tests. Do not store these choices as independently maintained Worker secrets. API keys remain separate secrets. The September 2026 production parity repair followed a release that shipped the same code but retained direct OpenAI Flare and omitted Astra refinement and the private reference corpus. A matching Git revision alone did not establish matching generation behavior.

## Image chat

The generated image is the finished poster, including lettering. The application no longer selects three studies, removes lettering, reconstructs editable text, or runs native layout/review loops. Each Send makes one image request and returns immediately after private image storage. It does not start or wait for extraction, caption or metadata generation. With `POSTER_PROMPT_MODEL` configured, v9 sends the organizer’s request, eligible event context, explicit branding choices and up to three owned house-reference annotations to Astra. Astra develops four concepts; the accepted request ID deterministically selects one. Sunburst receives that concept, the original request, wording rules, explicit attachments and logos, followed by the selected house-reference pixels. The owner-scoped house references provide a craft standard, not event subjects or copy. The optional legacy path without prompt refinement can use `POSTER_TASTE_DIRECTION_MODEL` and a bounded overview plus three close images, but only after affirmative subject matching. Explicit attachments, source images and authentic logos retain their ordered reference roles. These are inference-time choices, not image-model training. See [POSTER-QUALITY.md](POSTER-QUALITY.md) for its evaluation and training limitations. The image output remains undoable and belongs to its captured canvas.

Discovery, prompt commissioning and text checks share one 180-second preparation deadline. The v9 four-concept commission uses Astra with medium reasoning and Fast. Invalid output fails before imaging; no automatic correction or additional image submission is made. Production requests exceeded the former 60-second deadline and failed before any image request. Prompt preparation and image generation each remain bounded to three minutes, leaving room for references and storage inside the durable job's eight-minute lease. A timeout retains its prompt-stage diagnostics and returns a specific message without automatically submitting another paid request. Definitive `concurrentRequestLimitExceeded` responses map to a sanitized 429 while retaining the original provider status and task ID in diagnostics. They remain terminal for that durable job; no automatic image resubmission occurs.

After changing production code or Worker secrets, run `npm run verify:production` and verify the active Worker version against the build's version. The command follows the browser bundles served by `irsal.ai`, including lazy-loaded studio code, and rejects the retired reconstruction calls. Worker settings and successful build checks alone do not establish which browser code is active.

For a complete release check, capture `{origin: location.origin, checkedAt: new Date().toISOString(), status: await (await fetch('/api/status', {cache: 'no-store'})).json()}` in the authenticated browser, save only that sanitized result in ignored `work/`, and pass `-- --runtime-status PATH` to `verify:production`. The verifier rejects mismatched provider/model/refinement/reference settings, wrong social environments, and evidence older than five minutes. Without evidence it explicitly reports `runtimeVerified: false`. Status proves selected configuration and key presence, not provider balance or a successfully installed corpus; verify ownership, catalog/image hashes and a bounded completed generation separately.

Add comment queues a note without sending or uploading images. Lasso selections show local cropped previews. On Send, original image bytes come first, followed by a numbered overview, lasso crops in order, and normal attachments. All references pass private asset ownership checks. The prompt preserves unrelated content and lettering during modifications and excludes markers from the finished image.

The current request and numbered comments take precedence over preservation. Typography, color, movement, replacement and removal instructions explicitly change the named or selected target. At most two earlier user messages provide context for ambiguous follow-ups; assistant status messages and the repeated current request are excluded. Completely different styles use Sunburst and omit historical style instructions; the previous poster provides wording and facts only. Every edit/new-style result appends an independent poster, keeping the source intact through autosave, undo and reload. The in-progress card and saved version use the same canvas ID. A request that would exceed 12 posters is blocked before generation.

## Request and storage contract

- REST `POST https://api.runware.ai/v1`, bearer authentication, one `imageInference` task with a fresh UUID.
- Full prompt including supplied wording and Arabic text; 2–32,000 characters.
- Approximately 4.2 megapixels at the requested ratio; dimensions are multiples of 16, maximum edge 3840, ratio between 1:3 and 3:1. Unsupported ratios fail before a paid call.
- Up to 16 ordered reference images through `inputs.referenceImages` as data URIs. No public R2 URLs.
- Synchronous delivery, JPEG bytes, quality 95, `settings.quality=high`, 180-second deadline. Ambiguous failures are not automatically resubmitted because the original request may be billable.
- Request URL output to keep the inference response small. Download only HTTPS images from `im.runware.ai` using `redirect: 'manual'`, and reject non-success statuses including redirects. Workers rejects `redirect: 'error'` before fetching. Never forward credentials; enforce a 10 MB streaming limit and JPEG signature, then store the bytes in private R2. Provider URLs never reach client documents.
- Response task UUID must match. Provider URLs and raw errors are excluded from user responses. Safe diagnostics retain task/image IDs, model, dimensions, elapsed time and cost.
- `createArtwork` registers ownership and stores bytes in private R2. A complete poster uses one full-frame image layer and `renderMode: 'image'`.

## Verification and limits

`npm test` covers routing, prompts, references, dimensions, private storage, sanitized failures, no alternate-provider fallback, image documents, annotations, stale-source rejection and async result ownership. UI fixtures use simulated APIs and never touch working databases.

`tests/runware-worker.test.mjs` also runs the actual adapter in Miniflare's Workers runtime with mocked outbound responses. It verifies Sunburst generation/edit downloads and rejected redirects without paid calls or database bindings. Node-only fetch mocks do not catch unsupported Workers request options.

Image delivery retries the same generated-image GET once after a network error or server error, within the original deadline. It never repeats the image-generation POST, follows a redirect, or retries an invalid origin/image. Download failures retain known image IDs and cost for diagnosis. A Workers-runtime test asserts one generation POST and two download GETs for a transient 503.

A lost or truncated generation response also permits one read-only `getTaskDetails` lookup for that exact original task, within the same deadline. Both outer and image task IDs must match, normal image validation still applies, and archive responses are capped at 8 MB because they include private input references. The adapter never sends another `imageInference` request. Failed reconciliation preserves the original error and task ID. Node and Workers-runtime tests cover recovered responses, mismatched IDs, oversized archives and absence of a second generation. [Runware task recovery contract](https://runware.ai/docs/platform/task-details).

Live probes use explicitly selected development credentials and isolated storage; private evidence stays in ignored `work/`. A successful API call does not prove visual quality or an overall speedup. Current timings are `image_ms`, `server_total_ms` and client `total_ms`. Historical metadata/cleanup/reconstruction benchmarks describe retired work.

Historical evidence (the staging site is now retired): on 14 September 2026, six sequential edits through the authenticated staging UI were visually checked against their captured sources:

| Request                                 | Observed result                                                                                            | Client total |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------ |
| Change heading typography only          | Serif heading became handwritten script; smaller event text stayed unchanged                               | 31 s         |
| Pin comment changing one object's color | Red teapot became turquoise; blue star stayed blue                                                         | 33 s         |
| Lasso comment replacing one object      | Selected blue star became a yellow crescent; other content remained                                        | 57 s         |
| Swap two objects' positions             | Crescent moved left and teapot moved right                                                                 | 49 s         |
| Remove one object completely            | Teapot was removed and its former area filled with matching background                                     | 26 s         |
| Generate a completely different style   | Cream illustration became black-and-white photography with condensed typography and a diagonal composition | 64 s         |

Each Send made one generation request and appended one independently saved poster. The style request included 22 seconds of private reference direction. Pin submission uploaded one guide; lasso submission uploaded a guide and a crop. Queueing comments alone made no upload or generation request. All seven posters remained visible after reload. Isolated UI checks additionally covered queued-comment persistence, undo/redo, newer draft preservation, failed-request retry drafts and the 12-poster guard without writing database fixtures.

Separate live adapter checks covered heading style and removal on a dense Arabic photographic poster: the heading changed to a modern Arabic typeface, and the specified hand and tea glass were removed while other hands, dishes and text remained. Other direct probes covered color, text movement, replacement and new styles. These are bounded visual checks, not a general adherence guarantee: some typography probes also altered smaller type, and an early new-style probe retained the old palette until historical style instructions were excluded. One lost provider response required read-only recovery of its already completed task; no second generation was submitted for that task. Keep unsuccessful probes and their diagnostics alongside successful evidence.

On 13 September 2026, a Flare modification at 1824×2288 and High quality completed in 32.3 seconds including image download ($0.093122). Visual inspection found the complete Arabic poster and lettering retained. Two preceding inline-base64 responses were truncated locally, despite completed provider records; URL delivery returned the full 1.43 MB JPEG. This is a provider smoke test, not an end-to-end latency benchmark.

Later that day, a live Sunburst first generation using the staging key and the actual adapter in the Workers runtime completed in 37.5 seconds including download ($0.08481, 1.13 MB JPEG). The previous redirect setting reproduced the reported invalid-image error before the download could start; the corrected manual redirect handling passed both the runtime regression and live generation. This isolated check does not write to the working design database.

Provider contracts: [Sunburst](https://runware.ai/docs/models/openai-gpt-image-2-5-sunburst), [Flare](https://runware.ai/docs/models/openai-gpt-image-2-5-flare).
