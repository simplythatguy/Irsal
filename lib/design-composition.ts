import { z } from 'zod';
import { layerSchema } from './validation.ts';
import type { Layer } from './document.ts';
import { fontShortlist, type FontId } from './fonts.ts';
import {
  SUPPORTING_FONT_IDS,
  supportingCopyIssues,
} from './supporting-typography.ts';

type Copy = { id: string; role: Layer['role']; text: string };

export function approvedCopyIssues(copy: Copy[], eventTitle: string) {
  const normalize = (value: string) =>
    value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const titles = copy.filter((item) => item.id === 'title');
  const issues: string[] = supportingCopyIssues(copy);
  if (new Set(copy.map((item) => item.id)).size !== copy.length)
    issues.push('Every approved text block needs a unique ID.');
  if (
    titles.length !== 1 ||
    normalize(titles[0].text) !== normalize(eventTitle)
  )
    issues.push(
      'Keep the complete event title in the single title copy block. Do not split part of the title into a second text ID. Case and line breaks may be designed.',
    );
  if (copy.some((item) => item.id !== 'title' && item.role === 'title'))
    issues.push('Only the complete title block may have the title role.');
  return issues;
}

const textStyle = layerSchema
  .pick({
    x: true,
    y: true,
    width: true,
    height: true,
    color: true,
    tracking: true,
    lineHeight: true,
    lineBreaks: true,
    textTransform: true,
    align: true,
    italic: true,
    rotation: true,
    gradient: true,
  })
  .extend({
    font: layerSchema.shape.font.unwrap(),
    fontSize: layerSchema.shape.fontSize.unwrap(),
    weight: layerSchema.shape.weight.unwrap(),
    align: layerSchema.shape.align.unwrap(),
    lineHeight: layerSchema.shape.lineHeight.unwrap(),
  })
  .strict();

const visualStyle = layerSchema.pick({
  name: true,
  x: true,
  y: true,
  width: true,
  height: true,
  color: true,
  opacity: true,
  rotation: true,
});

export function compositionLayoutSchema(
  copy: Copy[],
  assets: string[],
  fontOptions?: FontId[],
) {
  if (
    !copy.some((item) => item.id === 'title') ||
    new Set(copy.map((item) => item.id)).size !== copy.length
  )
    throw new Error('The copy plan needs unique IDs and one title.');
  const selectedFonts =
    fontOptions ?? fontShortlist(copy.map((item) => item.text).join(' '));
  const readingFonts = SUPPORTING_FONT_IDS.filter((id) =>
    selectedFonts.includes(id),
  );
  const copyStyle = (item: Copy) => {
    const words = item.text.trim().split(/\s+/).filter(Boolean).length;
    const lineBreaks =
      words > 1
        ? z
            .array(
              z
                .number()
                .int()
                .min(1)
                .max(words - 1),
            )
            .max(24)
            .optional()
        : z.array(z.number()).max(0).optional();
    return textStyle.extend({
      lineBreaks,
      font: z.enum(selectedFonts as [FontId, ...FontId[]]),
    });
  };
  const common = visualStyle.extend({
    role: z.enum(['artwork', 'decoration']),
  });
  const drawing = common.extend({
    fillMode: layerSchema.shape.fillMode,
    stroke: layerSchema.shape.stroke,
    strokeWidth: layerSchema.shape.strokeWidth,
    gradient: layerSchema.shape.gradient,
  });
  const shapes = drawing
    .extend({
      type: z.enum(['rect', 'ellipse']),
      radius: layerSchema.shape.radius,
      textFieldFor: z
        .array(z.enum(copy.map((item) => item.id) as [string, ...string[]]))
        .optional()
        .describe(
          'For a rectangular quiet text field, identify the copy IDs that it contains. Omit for unrelated artwork.',
        ),
      textInset: layerSchema.shape.textInset.describe(
        'Padding within a declared text field, as a fraction of the shorter canvas edge. Defaults to .018.',
      ),
    })
    .strict();
  const paths = drawing
    .extend({
      type: z.literal('path'),
      path: layerSchema.shape.path
        .unwrap()
        .min(4)
        .describe(
          'Required SVG path d in a 1000 by 1000 viewBox. A layer name is not geometry. Close filled contours with Z; use stroke and strokeWidth for open rules, grids and arrows.',
        ),
    })
    .strict();
  const visuals = assets.length
    ? z.discriminatedUnion('type', [
        shapes,
        paths,
        common
          .extend({
            type: z.enum(['image', 'qr']),
            src: z.enum(assets as [string, ...string[]]),
            fit: layerSchema.shape.fit,
            focalX: layerSchema.shape.focalX,
            focalY: layerSchema.shape.focalY,
            zoom: layerSchema.shape.zoom,
          })
          .strict(),
      ])
    : z.discriminatedUnion('type', [shapes, paths]);
  return z.object({
    background: layerSchema.shape.color,
    approach: z.string(),
    visuals: z.array(visuals).max(Math.max(0, 60 - copy.length)),
    typography: z
      .object(
        Object.fromEntries(
          copy.map((item) => [
            item.id,
            item.id === 'title' || item.role === 'title'
              ? copyStyle(item)
              : copyStyle(item).extend({
                  font: z.enum(
                    (readingFonts.length
                      ? readingFonts
                      : SUPPORTING_FONT_IDS) as [FontId, ...FontId[]],
                  ),
                  textTransform: z.literal('none').optional(),
                  tracking: z.number().min(-1).max(1).optional(),
                }),
          ]),
        ),
      )
      .strict(),
  });
}

export function assembleComposition(
  copy: Copy[],
  composition: z.infer<ReturnType<typeof compositionLayoutSchema>>,
) {
  const ids = new Set(copy.map((item) => item.id));
  const visuals: Layer[] = composition.visuals.map((visual, index) => {
    let id = `visual-${index}`;
    while (ids.has(id)) id = '_' + id;
    ids.add(id);
    return {
      ...visual,
      id,
      ...('path' in visual &&
      visual.type === 'path' &&
      visual.fillMode === undefined &&
      visual.stroke &&
      visual.strokeWidth &&
      !/[zZ]/.test(visual.path)
        ? { fillMode: 'none' as const }
        : {}),
      src:
        'src' in visual && typeof visual.src === 'string'
          ? visual.src
          : undefined,
    };
  });
  const typography: Layer[] = copy.map((item) => ({
    ...composition.typography[item.id],
    id: item.id,
    type: 'text',
    name: item.text.replace(/\s+/g, ' ').slice(0, 80),
    role: item.id === 'title' ? 'title' : item.role,
    text: item.text,
    minFontSize: composition.typography[item.id].fontSize,
  }));
  // The creation contract places all visual elements behind native typography.
  // Existing documents and the editor retain their unrestricted layer ordering.
  return {
    background: composition.background,
    approach: composition.approach.slice(0, 500),
    layers: [...visuals, ...typography],
  };
}
