import {
  compositionLayoutSchema,
  assembleComposition,
} from './design-composition.ts';
import {
  FONT_PROMPT,
  ARABIC_TYPOGRAPHY_GUIDANCE,
  type FontId,
} from './fonts.ts';
import {
  resolveTextAttachments,
  type Layer,
  type PosterDocument,
  type Format,
} from './document.ts';
import { ANNOTATION_ICONS, ANNOTATION_PATHS } from './annotation-icons.ts';
import { z } from 'zod';

type Copy = { id: string; role: Layer['role']; text: string }[];

/** A portrait text repair must not reveal seams by moving its complete background. */
export function fixedReferenceArtwork(doc: PosterDocument, format: Format) {
  if (format !== 'portrait' || !doc.artDirection?.referenceBackground)
    return [];
  return doc.layers
    .filter(
      (layer) =>
        layer.type === 'image' &&
        layer.src === doc.artDirection?.artworkUrl &&
        layer.x === 0 &&
        layer.y === 0 &&
        layer.width === 1 &&
        layer.height === 1 &&
        (layer.zoom ?? 1) === 1,
    )
    .map((layer) => layer.id);
}

export function referenceReconstructionSchema(
  copy: Copy,
  fontOptions?: FontId[],
) {
  return compositionLayoutSchema(copy, [], fontOptions)
    .pick({
      typography: true,
    })
    .extend({
      annotations: z
        .array(
          z.object({
            textId: z.enum(copy.map((c) => c.id) as [string, ...string[]]),
            kind: z.enum(['icon', 'highlight']),
            icon: z.enum(ANNOTATION_ICONS).optional(),
            color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
            side: z.enum(['left', 'right']).optional(),
            scale: z.number().min(0.6).max(1.5).optional(),
            gap: z.number().min(0.2).max(1).optional(),
            paddingX: z.number().min(0.08).max(0.5).optional(),
            paddingY: z.number().min(0.06).max(0.4).optional(),
          }),
        )
        .max(16)
        .optional()
        .describe(
          'Only practical information icons and close-fitting typographic highlights visible in the study. Empty when absent. These become native elements attached to their exact copy ID.',
        ),
    });
}

/** The approved artwork's frame is deterministic; the model only restores type. */
export function assembleReferenceComposition(
  copy: Copy,
  reconstruction: z.infer<ReturnType<typeof referenceReconstructionSchema>>,
  artworkUrl: string,
  background: string,
) {
  const composition = assembleComposition(copy, {
    background,
    approach:
      'Native typography reconstructed over the complete text-free selected study.',
    visuals: [
      {
        type: 'image',
        name: 'Campaign artwork',
        role: 'artwork',
        src: artworkUrl,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        color: background,
        fit: 'cover',
        zoom: 1,
        focalX: 50,
        focalY: 50,
      },
    ],
    typography: reconstruction.typography,
  });
  const marks: Layer[] = (reconstruction.annotations ?? []).map(
    ({ color, ...attachment }, i) => ({
      id: `annotation-${i}`,
      name: `${copy.find((c) => c.id === attachment.textId)?.role ?? 'Text'} ${attachment.kind}`,
      type: 'path',
      role: 'decoration',
      color,
      x: 0.05,
      y: 0.05,
      width: 0.03,
      height: 0.03,
      path:
        attachment.kind === 'icon'
          ? ANNOTATION_PATHS[attachment.icon ?? 'arrow']
          : 'M0 0H1000V1000H0Z',
      ...(attachment.kind === 'icon'
        ? {
            fillMode: 'none',
            stroke: color,
            strokeWidth: 0.05,
            strokeLinecap: 'round',
          }
        : { textFieldFor: [attachment.textId], textInset: 0 }),
      attachment,
    }),
  );
  return {
    ...composition,
    layers: resolveTextAttachments(
      [
        ...composition.layers.filter((l) => l.type !== 'text'),
        ...marks,
        ...composition.layers.filter((l) => l.type === 'text'),
      ],
      1080,
      1350,
    ),
  };
}

export const RECONSTRUCTION_INSTRUCTION = `You are a production typesetter restoring an approved poster as editable text.
Image 0 is the complete visual target, with generated typography. Image 1 is the SAME full background after removal of typography, small practical icons and close-fitting typographic highlights. Restore every approved copy block as real native type, preserving the target's locations, alignment, visual size, phrase breaks, colour, typographic character and hierarchy. This is reconstruction, not a new design. Do not relocate the artwork or reinterpret the composition.

Return typography with one style entry for each exact copy ID, plus annotations ONLY where a useful small information icon or close-fitting highlighter was present in the original study. Each annotation names its associated textId. Icons use the supplied canonical icon vocabulary, are centered optically on the first line, and follow the text automatically; highlights wrap measured letter bounds and form stepped strips for multiline phrases. side is the physical side (usually left for English, right for Arabic); scale, gap and padding are relative to the rendered font size. Leave room between the text and canvas edge for the complete icon and gap. Never add decorative brackets, cursors or generic icons without a visible functional purpose. Large creative shapes and photographic details remain in the artwork. Return an empty annotations array when none are needed.
The application provides the original text and the full background. The image model may have misspelled a word or added an unsupported mark; use only the supplied canonical copy. Use the closest available real font. Do not promote all practical details to bold; preserve the visible hierarchy between invitation, date, venue and registration.

Coordinates are normalized to a 1080x1350 portrait canvas. x,y are the text frame's visible top-left, width,height its extent. fontSize is a fraction of canvas WIDTH, not height. The renderer positions actual glyph tops using native metrics. Make each frame wide enough for the intended complete lines while staying on the target's quiet colour region. It must not overflow into artwork. Account for the chosen font's actual width; do not shrink supporting copy below .0334 Latin / .0362 Arabic (12px / 13px at 360px delivery). If a study's details are too small, preserve their group and alignments while giving them enough space to read.

lineBreaks is an ascending array of 1-based word counts, excluding the last word. For 'Code for a Cooler City', [3] yields 'Code for a' / 'Cooler City'. Each break must be between whole words. Use deliberate phrase boundaries matching the target; [] permits natural wrapping. Keep URLs whole. Keep the entire title in its one copy block. Supporting prose uses textTransform=none, normal tracking and a proportional font. Letter spacing is in absolute pixels, not normalized units. Set lineHeight for the visible baseline-to-baseline rhythm, not the total frame height.
${ARABIC_TYPOGRAPHY_GUIDANCE}
Available real fonts and weights:
${FONT_PROMPT}`;
