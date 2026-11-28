import { ApiError, database, runtimeEnv } from './server';
import { requestUser } from './request-user';
import {
  posterTasteCatalogSchema,
  posterTastePrompt,
  selectHouseReferences,
} from './poster-taste';
import {
  commissionPosterDirection,
  posterArtDirectionPrompt,
} from './poster-art-direction';
import { OpenAIStructuredError } from './openai-structured';
import {
  matchPosterReferences,
  posterReferenceGuidance,
} from './poster-reference-matching';
import { selectDiversePosterMatches } from './poster-originality';

type TasteConditioning = 'principles' | 'images' | 'house';

// Distilled craft guidance, not an individual poster's subject, layout or style.
// The same standards work when the owner's library has no subject precedent.
const referencePrinciples = [
  'A single clear hierarchy should carry the communication at thumbnail size.',
  'Choose scale, grouping and whitespace for the actual amount of supplied wording.',
  'Make letterform character respond to the subject and visual medium.',
  'Use purposeful contrast and quiet areas to keep every supplied word legible.',
  'Integrate imagery and type through a meaningful spatial relationship.',
  'Choose a coherent visual language; originality comes from a subject-specific idea, not extra ornaments.',
];

/** Server-owned object names only. A client can never select another person's
 * corpus or supply a storage key. Registration also includes corpus files in
 * the existing account-deletion cleanup contract.
 */
export async function discoverPosterTaste(input: {
  brief: string;
  aspectRatio: number;
  firstReference: number;
  variation: string;
  commissionDirection?: boolean;
  conditioning?: TasteConditioning;
}) {
  const env = runtimeEnv();
  if (input.firstReference > 16) return undefined;
  const release = env.POSTER_TASTE_RELEASE?.trim();
  if (!release) return undefined;
  if (!/^[a-z0-9-]{1,64}$/.test(release))
    throw new ApiError('Design references are temporarily unavailable.', 503);
  const ownerId = requestUser().id;
  const prefix = `poster-taste/${encodeURIComponent(ownerId)}/${release}/`;
  const catalogKey = prefix + 'catalog.json';
  const registered = await database()
    .prepare(
      "SELECT key FROM stored_assets WHERE key=? AND owner_id=? AND state='ready'",
    )
    .bind(catalogKey, ownerId)
    .first();
  // A corpus belongs only to the account that imported it. Other accounts
  // continue to use their own briefs and attachments.
  if (!registered) return undefined;
  const object = await env.FILES.get(catalogKey);
  if (
    !object ||
    object.customMetadata?.ownerId !== ownerId ||
    object.size > 6_000_000
  )
    throw new ApiError('Design references are temporarily unavailable.', 503);
  const parsed = posterTasteCatalogSchema.safeParse(await object.json());
  if (
    !parsed.success ||
    parsed.data.ownerId !== ownerId ||
    parsed.data.release !== release
  )
    throw new ApiError('Design references are temporarily unavailable.', 503);
  // Principles are fixed craft guidance, independent of individual examples.
  // Keep the same owner/catalog eligibility without paying to rank unused data.
  const principlesOnly = input.conditioning === 'principles';
  const house = input.conditioning === 'house';
  const matched =
    principlesOnly || house
      ? undefined
      : await matchPosterReferences({
          catalog: parsed.data,
          brief: input.brief,
          aspectRatio: input.aspectRatio,
        });
  const ordered = matched
    ? selectDiversePosterMatches(matched.closeMatches, input.variation)
    : [];
  const includeOverview =
    !principlesOnly &&
    !house &&
    !!parsed.data.overview &&
    input.firstReference < 16;
  const overviewSlots = includeOverview ? 1 : 0;
  const slots = Math.min(3, 17 - input.firstReference - overviewSlots);
  const items = house
    ? selectHouseReferences({
        catalog: parsed.data,
        brief: input.brief,
        aspectRatio: input.aspectRatio,
        variation: input.variation,
        count: slots,
      })
    : ordered.slice(0, slots).map((entry) => entry.item);
  return {
    catalog: parsed.data,
    prefix,
    ownerId,
    includeOverview,
    items,
    matches: matched?.matches ?? [],
    semantic: matched?.diagnostic ?? {
      status: 'skipped' as const,
      reason: house
        ? ('house-references' as const)
        : ('principles-only' as const),
      catalogCount: parsed.data.items.length,
      scannedCount: 0,
      semanticCount: 0,
      checkedCount: 0,
      fallbackCount: 0,
      matchCount: 0,
      closeMatchCount: 0,
      inputTokens: 0,
      elapsedMs: 0,
    },
    conditioning: input.conditioning ?? 'images',
    guidance: house
      ? JSON.stringify({
          mode: 'house-references',
          references: items.map((item) => ({
            family: item.family,
            composition: item.composition,
            typography: item.typography,
            imagery: item.imagery,
            palette: item.palette,
            decisions: item.rules,
          })),
          principles: referencePrinciples,
          boundary:
            'These curated posters set the quality bar and are attached to the image request. Match their typographic confidence, restraint and finish, but not any grain, distressed ink or paper texture: surfaces stay clean and solid unless the user asked for texture. Invent the idea, subject and layout for this brief; never reuse their wording, objects, people, logos or compositions.',
        })
      : input.conditioning === 'principles'
        ? JSON.stringify({
            mode: 'principles-only',
            principles: referencePrinciples,
            boundary:
              'No library pixels or individual poster descriptions are supplied. Invent the concept, medium, palette, spatial arrangement and artwork from the current brief. These are craft principles, not source content.',
          })
        : posterReferenceGuidance(parsed.data, matched?.matches ?? [], ordered),
  };
}

export async function preparePosterTaste(input: {
  brief: string;
  aspectRatio: number;
  firstReference: number;
  variation: string;
  commissionDirection?: boolean;
  conditioning?: TasteConditioning;
  discovery?: Awaited<ReturnType<typeof discoverPosterTaste>>;
}) {
  const env = runtimeEnv();
  if (input.firstReference > 16) return undefined;
  const discovery = input.discovery ?? (await discoverPosterTaste(input));
  if (!discovery) return undefined;
  const { catalog, prefix, ownerId, items, semantic, includeOverview } =
    discovery;
  const release = catalog.release;
  if (discovery.conditioning === 'principles')
    return {
      prompt: '',
      references: [],
      diagnostic: {
        version: catalog.version,
        release,
        corpusHash: catalog.corpusHash,
        conditioning: 'principles',
        referenceIds: [],
        reviewedReferenceIds: items.map((item) => item.id),
        semantic,
        libraryImageCount: catalog.overview?.imageCount ?? catalog.items.length,
        overviewAttached: false,
        imageInputCount: 0,
      },
    };
  // A contact sheet is still image conditioning. An unrelated overview must
  // not sneak back in when subject review found no usable close reference.
  if (!items.length) return undefined;
  const references = await Promise.all(
    items.map(async (item) => {
      const key = prefix + item.id + '.jpg';
      const owned = await database()
        .prepare(
          "SELECT key FROM stored_assets WHERE key=? AND owner_id=? AND state='ready'",
        )
        .bind(key, ownerId)
        .first();
      if (!owned)
        throw new ApiError(
          'Design references are temporarily unavailable.',
          503,
        );
      const image = await env.FILES.get(key);
      if (
        !image ||
        image.customMetadata?.ownerId !== ownerId ||
        image.size > 2_000_000
      )
        throw new ApiError(
          'Design references are temporarily unavailable.',
          503,
        );
      const bytes = new Uint8Array(await image.arrayBuffer());
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255)
        throw new ApiError(
          'Design references are temporarily unavailable.',
          503,
        );
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 8192)
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      return { mimeType: 'image/jpeg', data: btoa(binary) };
    }),
  );
  if (catalog.overview && includeOverview) {
    const key = prefix + 'overview.png';
    const owned = await database()
      .prepare(
        "SELECT key FROM stored_assets WHERE key=? AND owner_id=? AND state='ready'",
      )
      .bind(key, ownerId)
      .first();
    const overview = owned ? await env.FILES.get(key) : null;
    if (
      !overview ||
      overview.customMetadata?.ownerId !== ownerId ||
      overview.size > 4_000_000
    )
      throw new ApiError('Design references are temporarily unavailable.', 503);
    const bytes = new Uint8Array(await overview.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hash = [...digest]
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('');
    if (
      hash !== catalog.overview.hash ||
      bytes[0] !== 137 ||
      bytes[1] !== 80 ||
      bytes[2] !== 78 ||
      bytes[3] !== 71
    )
      throw new ApiError('Design references are temporarily unavailable.', 503);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    references.unshift({ mimeType: 'image/png', data: btoa(binary) });
  }
  let planned;
  try {
    const model = env.POSTER_TASTE_DIRECTION_MODEL?.trim();
    if (model && input.commissionDirection !== false) {
      const started = performance.now();
      const failedAttempts: { status: number; elapsedMs: number }[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          planned = await commissionPosterDirection(
            {
              brief: input.brief,
              aspectRatio: input.aspectRatio,
              items,
              references,
            },
            {
              apiKey: env.OPENAI_API_KEY,
              model,
              timeoutMs: Math.max(
                1,
                60000 - Math.round(performance.now() - started),
              ),
            },
          );
          if (failedAttempts.length)
            planned.diagnostic = {
              ...(planned.diagnostic && typeof planned.diagnostic === 'object'
                ? planned.diagnostic
                : {}),
              elapsedMs: Math.round(performance.now() - started),
              attempts: attempt + 1,
              failedAttempts,
            };
          break;
        } catch (error) {
          // No image has been submitted yet. Retry only a transient text/vision
          // transport failure, once, sharing the original preparation deadline.
          if (
            attempt === 1 ||
            !(error instanceof OpenAIStructuredError) ||
            ![502, 503].includes(error.status) ||
            performance.now() - started >= 59000
          )
            throw error;
          failedAttempts.push({
            status: error.status,
            elapsedMs: Math.round(performance.now() - started),
          });
        }
      }
    }
  } catch (error) {
    const failure = new ApiError(
      'The design direction could not be prepared. Please try again.',
      error instanceof OpenAIStructuredError ? error.status : 502,
    );
    Object.assign(failure, {
      diagnostic: {
        stage: 'direction',
        ...(error instanceof OpenAIStructuredError ? error.diagnostics : {}),
      },
    });
    throw failure;
  }
  return {
    prompt:
      (catalog.overview && includeOverview
        ? `\nLIBRARY OVERVIEW — Reference ${input.firstReference} is a contact sheet of all ${catalog.overview.imageCount} library images. Consider its range of visual languages, image/type relationships, density, spacing and hierarchy as broad inspiration. Its tiny tiles are NOT readable text sources or a layout to reproduce. Do not blend their subjects, scenery, ornaments or styles together. The following larger individual references are the closer subject/structure precedents for this brief; give them more weight. Create one coherent poster, never a grid, montage, contact sheet or comparison.\n`
        : '') +
      posterTastePrompt(
        items,
        input.firstReference + (includeOverview ? 1 : 0),
      ) +
      (planned ? posterArtDirectionPrompt(planned.direction) : ''),
    references,
    diagnostic: {
      version: catalog.version,
      conditioning: discovery.conditioning,
      release,
      corpusHash: catalog.corpusHash,
      referenceIds: items.map((item) => item.id),
      semantic,
      libraryImageCount: catalog.overview?.imageCount ?? catalog.items.length,
      overviewAttached: includeOverview,
      imageInputCount: references.length,
      matchedReferenceIds: discovery.matches.map(({ item }) => item.id),
      ...(planned
        ? { directionVersion: planned.version, direction: planned.diagnostic }
        : {}),
    },
  };
}
