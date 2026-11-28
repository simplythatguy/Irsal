import { z } from 'zod';
import { minimumFontSize } from './text-legibility.ts';
import { textFlowIssues, textEditPatch } from './text-flow.ts';
import { assertUniquePatchTargets } from './design-repair-guidance.ts';
import {
  documentSchema,
  eventSchema,
  artDirectionSchema,
  layerSchema,
  formatSchema,
  validateAssets,
} from './validation.ts';
import {
  layersForFormat,
  dimensions,
  withoutLayers,
  type PosterDocument,
  type Layer,
  type Format,
} from './document.ts';

export const standardFormats: Format[] = [
  'portrait',
  'story',
  'square',
  'landscape',
  'print',
];
export const planSchema = z.object({
  communication: z.object({
    audience: z.string().max(400),
    eventCategory: z.string().max(150),
    firstRead: z.string().max(300),
    reasonToCare: z.string().max(400),
    readingOrder: z.array(z.string().max(150)).min(2).max(8),
    captionDetails: z.string().max(2500),
  }),
  explorations: z
    .array(
      z.object({
        idea: z.string().max(600),
        visualGesture: z.string().max(600),
        typography: z.string().max(400),
        colorStrategy: z
          .string()
          .max(450)
          .describe(
            'Dominant field colour, occupied area, contrast partner, saturation and image white balance. A different idea needs a different complete colour relationship, not a tiny accent swap.',
          ),
      }),
    )
    .min(3)
    .max(3),
  selectionReason: z.string().max(1000),
  event: eventSchema,
  artDirection: artDirectionSchema.omit({ variants: true, referenceUrl: true }),
  copy: z
    .array(
      z.object({
        id: z.string().max(80),
        role: layerSchema.shape.role,
        text: z.string().max(2500),
      }),
    )
    .max(30),
});
export const compositionSchema = z.object({
  background: documentSchema.shape.background,
  layers: documentSchema.shape.layers,
});
export const compositionCandidatesSchema = z.object({
  candidates: z
    .array(compositionSchema.extend({ approach: z.string().max(500) }))
    .min(2)
    .max(2),
});
export const geometrySchema = layerSchema
  .pick({
    x: true,
    y: true,
    width: true,
    height: true,
    fontSize: true,
    minFontSize: true,
    lineHeight: true,
    lineBreaks: true,
    tracking: true,
    align: true,
    fit: true,
    focalX: true,
    focalY: true,
    zoom: true,
    rotation: true,
  })
  .partial();
const stylePatchSchema = geometrySchema.extend({
  color: layerSchema.shape.color.optional(),
  weight: layerSchema.shape.weight,
  font: layerSchema.shape.font,
  italic: layerSchema.shape.italic,
  textTransform: layerSchema.shape.textTransform,
  textFieldFor: layerSchema.shape.textFieldFor,
  textInset: layerSchema.shape.textInset,
});
export const editSchema = z.object({
  event: eventSchema,
  background: documentSchema.shape.background.optional(),
  changes: z
    .array(
      z.object({
        id: z.string(),
        patch: stylePatchSchema.extend({
          text: layerSchema.shape.text,
          gradient: layerSchema.shape.gradient,
          radius: layerSchema.shape.radius,
        }),
      }),
    )
    .max(60),
  additions: z.array(layerSchema).max(12).optional(),
  removedIds: z.array(z.string()).max(12).optional(),
  artworkChange: z
    .object({
      id: z.string(),
      prompt: z.string().min(20).max(5000),
      aspectRatio: artDirectionSchema.shape.artworkRatio,
      kind: z
        .enum(['background-color', 'complex'])
        .optional()
        .describe(
          'background-color only for recoloring a plain backdrop behind the subject without changing its texture, lighting, crop or objects. Object/material changes, selective regions, restyling, reframing and uncertain or compound edits are complex.',
        ),
    })
    .optional(),
  message: z.string().max(800),
});
export const reflowSchema = z.object({
  layouts: z
    .array(
      z.object({
        format: formatSchema,
        patches: z
          .array(z.object({ id: z.string(), geometry: geometrySchema }))
          .max(60),
      }),
    )
    .max(6),
});
export const reviewSchema = z.object({
  verdict: z.enum(['ready', 'repair']),
  issues: z.array(z.string().max(600)).max(12),
  fixes: z
    .array(
      z.object({
        format: formatSchema,
        id: z.string(),
        patch: stylePatchSchema,
      }),
    )
    .max(120),
  background: documentSchema.shape.background.optional(),
});
export const previewSchema = z.object({
  format: formatSchema,
  image: z
    .string()
    .max(450000)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/),
  metrics: z
    .array(
      z.object({
        id: z.string(),
        lines: z.array(z.string()),
        fontSize: z.number(),
        width: z.number(),
        height: z.number(),
        overflow: z.boolean(),
        minimumFontSize: z.number().positive().optional(),
        minimumUnbrokenWidth: z.number().nonnegative().optional(),
      }),
    )
    .max(60),
  issues: z.array(z.string().max(300)).max(150),
  artwork: z
    .array(
      z.object({
        id: z.string().max(80),
        sourceWidth: z.number().positive(),
        sourceHeight: z.number().positive(),
        visibleFraction: z.number().min(0).max(1),
        frameFraction: z.number().positive(),
        canPanX: z.boolean(),
        canPanY: z.boolean(),
        zoom: z.number().min(1).max(4).optional(),
        effectiveSourceWidth: z.number().positive().optional(),
        effectiveSourceHeight: z.number().positive().optional(),
        crop: z.object({
          left: z.number(),
          top: z.number(),
          right: z.number(),
          bottom: z.number(),
        }),
      }),
    )
    .max(60)
    .optional(),
});

export function validateDesign(doc: PosterDocument, allowed: Set<string>) {
  documentSchema.parse(doc);
  validateAssets(doc);
  const master = new Map(doc.layers.map((l) => [l.id, l]));
  if (
    !doc.layers.some(
      (l) => l.type === 'text' && l.role === 'title' && l.text?.trim(),
    )
  )
    throw new Error('The composition needs an editable event title.');
  for (const [format, group] of [
    ['portrait', doc.layers],
    ...Object.entries(doc.overrides),
  ] as [string, Layer[]][]) {
    if (!group) continue;
    if (group.length !== master.size || group.some((l) => !master.has(l.id)))
      throw new Error(`The ${format} composition lost an element.`);
    for (const l of group) {
      if (
        l.attachment &&
        (l.type !== 'path' ||
          !group.some(
            (target) =>
              target.id === l.attachment!.textId && target.type === 'text',
          ))
      )
        throw new Error(
          `${l.id}: a native information mark needs an existing text target.`,
        );
      if (l.type === 'text' && textFlowIssues(l).length)
        throw new Error(`${l.id}: ${textFlowIssues(l).join(' ')}`);
      if (
        l.type === 'path' &&
        (!l.path?.trim() || !/[LlHhVvCcSsQqTtAa]/.test(l.path))
      )
        throw new Error(
          `${l.id}: provide actual drawable SVG path geometry. A name-only path is invisible.`,
        );
      if ((l.type === 'image' || l.type === 'qr') && !l.src)
        throw new Error(`${l.id}: provide an allowed image source.`);
      if (
        doc.artDirection?.referenceUrl &&
        l.src === doc.artDirection.referenceUrl
      )
        throw new Error(
          'The visual reference contains flattened typography and cannot be used as a poster layer.',
        );
      if (l.src && !allowed.has(l.src))
        throw new Error('The composition referenced an unavailable image.');
      const base = master.get(l.id)!;
      const artVariant =
        base.src === doc.artDirection?.artworkUrl &&
        l.src === doc.artDirection?.variants?.[format as Format];
      if (
        l.text !== base.text ||
        (l.src !== base.src && !artVariant) ||
        l.type !== base.type
      )
        throw new Error('Event content must stay identical across formats.');
      if (l.type === 'text' && l.hidden)
        throw new Error('Required event text cannot be hidden.');
    }
  }
}

export function assetSet(doc: PosterDocument) {
  return new Set([
    ...doc.layers.flatMap((l) => (l.src ? [l.src] : [])),
    ...Object.values(doc.artDirection?.variants ?? {}).filter(
      (url): url is string => !!url,
    ),
  ]);
}

export function applyReflow(
  doc: PosterDocument,
  result: z.infer<typeof reflowSchema>,
  requested: Format[],
) {
  const next = structuredClone(doc);
  if (
    result.layouts.length !== requested.length ||
    new Set(result.layouts.map((l) => l.format)).size !== requested.length
  )
    throw new Error('A requested format is missing.');
  for (const layout of result.layouts) {
    if (!requested.includes(layout.format))
      throw new Error('Unexpected format.');
    const changes = new Map(layout.patches.map((p) => [p.id, p.geometry]));
    if (
      changes.size !== doc.layers.length ||
      doc.layers.some((l) => !changes.has(l.id))
    )
      throw new Error(`The ${layout.format} layout is incomplete.`);
    const previous = doc.overrides[layout.format];
    next.overrides[layout.format] = doc.layers.map((l) => {
      const locked = previous?.find((p) => p.id === l.id && p.locked);
      const variant =
        l.src === doc.artDirection?.artworkUrl
          ? doc.artDirection?.variants?.[layout.format]
          : undefined;
      return (
        locked ??
        (l.locked
          ? { ...l }
          : {
              ...l,
              ...changes.get(l.id),
              ...(variant ? { src: variant } : {}),
            })
      );
    });
  }
  validateDesign(next, assetSet(doc));
  return next;
}

export function applyReview(
  doc: PosterDocument,
  result: z.infer<typeof reviewSchema>,
  formats: Format[],
) {
  assertUniquePatchTargets(result.fixes);
  const next = structuredClone(doc);
  if (result.background) next.background = result.background;
  for (const fix of result.fixes) {
    if (!formats.includes(fix.format))
      throw new Error('A review changed an unrelated format.');
    const group =
      fix.format === 'portrait'
        ? next.layers
        : (next.overrides[fix.format] ??= layersForFormat(next, fix.format).map(
            (l) => ({ ...l }),
          ));
    const index = group.findIndex((l) => l.id === fix.id);
    if (index < 0) throw new Error('A review referenced a missing element.');
    if (group[index].locked) continue;
    group[index] = { ...group[index], ...fix.patch };
    if (group[index].type === 'text') {
      const floor = minimumFontSize(
        group[index],
        fix.format,
        dimensions(next, fix.format),
      );
      group[index].fontSize = Math.max(floor, group[index].fontSize ?? floor);
      group[index].minFontSize = Math.max(
        floor,
        group[index].minFontSize ?? group[index].fontSize,
      );
    }
  }
  validateDesign(next, assetSet(doc));
  return next;
}

export function applyEdit(
  doc: PosterDocument,
  result: z.infer<typeof editSchema>,
) {
  assertUniquePatchTargets(result.changes);
  const next = structuredClone(doc);
  if (result.background) next.background = result.background;
  let reflow = false;
  const lockedIds = new Set(
    [doc.layers, ...Object.values(doc.overrides)].flatMap((group) =>
      (group ?? []).filter((l) => l.locked).map((l) => l.id),
    ),
  );
  const geometryKeys = new Set(Object.keys(geometrySchema.shape));
  for (const change of result.changes) {
    const layer = next.layers.find((l) => l.id === change.id);
    if (!layer) throw new Error('The edit referenced a missing element.');
    if (lockedIds.has(layer.id)) continue;
    if (
      Object.keys(change.patch).some(
        (k) =>
          geometryKeys.has(k) || k === 'text' || k === 'font' || k === 'weight',
      )
    )
      reflow = true;
    Object.assign(layer, textEditPatch(layer, change.patch));
    const contentPatch = Object.fromEntries(
      Object.entries(change.patch).filter(([key]) => !geometryKeys.has(key)),
    );
    for (const group of Object.values(next.overrides)) {
      const other = group?.find((l) => l.id === change.id);
      if (other && !other.locked)
        Object.assign(other, textEditPatch(other, contentPatch));
    }
  }
  for (const layer of result.additions ?? []) {
    if (next.layers.some((l) => l.id === layer.id))
      throw new Error('The new element needs a unique ID.');
    next.layers.push({ ...layer });
    for (const group of Object.values(next.overrides))
      group?.push({ ...layer });
    reflow = true;
  }
  const removed = new Set(
    (result.removedIds ?? []).filter((id) => !lockedIds.has(id)),
  );
  if (removed.size) {
    next.layers = withoutLayers(next.layers, removed);
    for (const format of Object.keys(next.overrides) as Format[])
      next.overrides[format] = withoutLayers(next.overrides[format]!, removed);
    reflow = true;
  }
  validateDesign(next, assetSet(doc));
  return { document: next, reflow };
}
