import { z } from 'zod';
import { brandKitSchema, brandSelectionSchema } from './campaign-brand.ts';
import { canvasesFor } from './canvases.ts';
import { eventLocationSchema } from './event-location.ts';
import {
  carouselGroupSchema,
  eventLifecycleSchema,
  eventOrganizationOverridesSchema,
} from './event-workspace.ts';
import { FONT_IDS } from './fonts.ts';
import { ANNOTATION_ICONS } from './annotation-icons.ts';
import {
  SOCIAL_FORMATS,
  shareDraftSchema,
  socialOptionsSchema,
} from './social-contract.ts';
const color = z
  .string()
  .regex(/^#[a-fA-F0-9]{6}$/)
  .describe(
    'A six-digit hex color such as #FF4500. Never transparent, none, rgba(), a color name or an 8-digit value. Use opacity for transparency and fillMode=none for an unfilled shape.',
  );
export const formatSchema = z.enum([
  'portrait',
  'story',
  'square',
  'landscape',
  'print',
  'custom',
]);
const imageAttachmentsSchema = z
  .array(
    z.object({
      url: z.string().regex(/^\/api\/assets\/[a-zA-Z0-9_-]+$/),
      name: z.string().max(200),
    }),
  )
  .max(8);
export const layerSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(100),
  type: z.enum(['text', 'image', 'rect', 'ellipse', 'qr', 'path']),
  role: z.enum([
    'title',
    'subtitle',
    'details',
    'organizer',
    'artwork',
    'decoration',
    'cta',
  ]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  // Proportional resizing can make a legitimate one-pixel rule smaller than
  // .001 in normalized coordinates. Readability is audited in delivery pixels.
  width: z.number().min(0.000001).max(1),
  height: z.number().min(0.000001).max(1),
  text: z.string().max(2500).optional(),
  lineBreaks: z
    .array(z.number().int().min(1).max(400))
    .max(24)
    .optional()
    .describe(
      'Optional ascending 1-based word counts at which to insert a line break. [2,4] breaks after word 2 and word 4. Never changes the words. [] removes authored breaks and uses automatic wrapping.',
    ),
  textTransform: z.enum(['none', 'uppercase']).optional(),
  font: z.enum(FONT_IDS).optional(),
  fontSize: z.number().min(0.000001).max(0.4).optional(),
  weight: z.number().min(100).max(900).optional(),
  color,
  fillMode: z.enum(['solid', 'none']).optional(),
  tracking: z.number().min(-20).max(30).optional(),
  lineHeight: z.number().min(0.7).max(2.5).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  italic: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  src: z.string().max(200000).optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  focalX: z.number().min(0).max(100).optional(),
  focalY: z.number().min(0).max(100).optional(),
  zoom: z.number().min(1).max(4).optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  rotation: z.number().min(-180).max(180).optional(),
  radius: z.number().min(0).max(0.5).optional(),
  stroke: color.optional(),
  strokeWidth: z.number().min(0).max(0.05).optional(),
  strokeLinecap: z.enum(['butt', 'round', 'square']).optional(),
  path: z
    .string()
    .max(12000)
    .regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]+$/)
    .optional(),
  gradient: z
    .object({ angle: z.number().min(-360).max(360), from: color, to: color })
    .optional(),
  minFontSize: z.number().min(0.000001).max(0.4).optional(),
  textFieldFor: z.array(z.string().min(1).max(80)).max(30).optional(),
  textInset: z.number().min(0).max(0.1).optional(),
  attachment: z
    .object({
      textId: z.string().min(1).max(80),
      kind: z.enum(['icon', 'highlight']),
      icon: z.enum(ANNOTATION_ICONS).optional(),
      side: z.enum(['left', 'right']).optional(),
      scale: z.number().min(0.5).max(2).optional(),
      gap: z.number().min(0.15).max(2).optional(),
      paddingX: z.number().min(0).max(0.8).optional(),
      paddingY: z.number().min(0).max(0.8).optional(),
    })
    .optional(),
});
const layers = z.array(layerSchema).max(60);
export const artDirectionSchema = z.object({
  name: z.string().max(100),
  concept: z.string().max(1500),
  visualStyle: z.string().max(1500),
  palette: z.array(color).min(2).max(6),
  typography: z.string().max(1000),
  layout: z.string().max(1500),
  artworkPrompt: z.string().max(5000),
  artworkMode: z.enum(['generate', 'supplied', 'none']),
  artworkUrl: z.string().max(300),
  referenceUrl: z
    .string()
    .regex(/^\/api\/assets\/[a-f0-9-]+$/)
    .optional(),
  referenceBackground: z.boolean().optional(),
  artworkRatio: z.enum(['1:1', '3:2', '2:3', '4:5', '16:9']),
  variants: z
    .object({
      portrait: z.string().max(300).optional(),
      story: z.string().max(300).optional(),
      square: z.string().max(300).optional(),
      landscape: z.string().max(300).optional(),
      print: z.string().max(300).optional(),
      custom: z.string().max(300).optional(),
    })
    .optional(),
});
export const documentSchema = z.object({
  renderMode: z.literal('image').optional(),
  preparedFormats: z.array(formatSchema).min(1).max(6).optional(),
  version: z.literal(1),
  background: color,
  layers,
  overrides: z.object({
    portrait: layers.optional(),
    story: layers.optional(),
    square: layers.optional(),
    landscape: layers.optional(),
    print: layers.optional(),
    custom: layers.optional(),
  }),
  artDirection: artDirectionSchema.optional(),
  customSize: z
    .object({
      width: z.number().int().min(200).max(5000),
      height: z.number().int().min(200).max(5000),
    })
    .optional(),
});
export const eventSchema = z.object({
  title: z.string().min(1).max(150),
  organizer: z.string().max(200),
  date: z.string().max(200),
  time: z.string().max(150),
  venue: z.string().max(300),
  description: z.string().max(2500),
  website: z.string().max(500),
});
export const eventTextUpdateSchema = z.object({
  id: z.string().min(1).max(80),
  before: z.string().max(2500),
  after: z.string().max(2500),
});
export const destinationSchema = z.object({
  id: z.string().min(1).max(300),
  accountId: z.string().min(1).max(300),
  // Older saved channel drafts remain readable; publishing resolves a supported owned account.
  platform: z.string().min(1).max(40),
  name: z.string().max(150),
  placement: z.enum(SOCIAL_FORMATS),
  format: formatSchema,
  caption: z.string().max(10000),
  captionBasis: z.string().max(80).optional(),
  options: socialOptionsSchema.optional(),
  canvasIds: z.array(z.string().max(100)).max(12).optional(),
  frameFormat: formatSchema.optional(),
  enabled: z.boolean().optional(),
});
const generationSchema = z
  .object({
    pipeline: z.string().max(80),
    timings: z.record(z.string().max(80), z.number().min(0)),
    jobId: z.uuid().optional(),
    completedAt: z.iso.datetime({ precision: 3 }).optional(),
    facts: z
      .object({ date: z.string().max(200), time: z.string().max(150), venue: z.string().max(300) })
      .optional(),
    selection: z.string().max(1500).optional(),
    recovery: z
      .object({
        kind: z.enum(['concept', 'completion']),
        brief: z.string().max(10000),
        feedback: z.string().max(2400),
        reviewed: z.array(formatSchema).max(6),
        reflow: z.boolean(),
        eventBasis: z.string().max(80).optional(),
      })
      .optional(),
  })
  .optional();
const imagePointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export const imageCommentSchema = z.object({
  id: z.uuid(),
  canvasId: z.string().min(1).max(80),
  sourceKey: z.string().min(1).max(80),
  point: imagePointSchema,
  points: z.array(imagePointSchema).min(3).max(96).optional(),
  text: z.string().max(1000),
});
export const campaignSchema = z
  .object({
    id: z.string().min(1).max(80),
    campaignId: z.uuid().nullable().optional(),
    teamId: z.uuid().nullable().optional(),
    lifecycle: eventLifecycleSchema.optional(),
    carouselGroups: z.array(carouselGroupSchema).max(12).optional(),
    organizationOverrides: eventOrganizationOverridesSchema.optional(),
    name: z.string().min(1).max(150),
    brief: z.string().max(10000),
    event: eventSchema,
    eventLocation: eventLocationSchema.nullable().optional(),
    eventUpdates: z.array(eventTextUpdateSchema).max(60).optional(),
    document: documentSchema,
    canvases: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          name: z.string().min(1).max(100),
          format: formatSchema,
          document: documentSchema,
          sourceCanvasId: z.string().min(1).max(80).optional(),
          generation: generationSchema,
        }),
      )
      .min(1)
      .max(12)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
        'Canvas IDs must be unique.',
      )
      .optional(),
    activeCanvasId: z.string().min(1).max(80).optional(),
    poster: z
      .object({
        canvasId: z.string().min(1).max(80),
        chosenAt: z.iso.datetime({ offset: true }),
      })
      .strict()
      .optional(),
    posterChoice: z
      .object({
        id: z.string().min(1).max(80),
        canvasIds: z
          .array(z.string().min(1).max(80))
          .min(1)
          .max(4)
          .refine((ids) => new Set(ids).size === ids.length, 'Each choice is a different poster.'),
        createdAt: z.iso.datetime({ offset: true }),
      })
      .strict()
      .optional(),
    canvasFormat: formatSchema.optional(),
    captions: z.record(z.string().max(100), z.string().max(5000)),
    captionBases: z.record(z.string().max(100), z.string().max(80)).optional(),
    destinations: z.array(destinationSchema).max(50),
    shareDraft: shareDraftSchema.optional(),
    updatedAt: z.string().max(40),
    revision: z.number().int().min(0),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    settled: z.boolean().optional(),
    composerDraft: z.string().max(10000).optional(),
    brandSelection: brandSelectionSchema.optional(),
    imageComments: z.array(imageCommentSchema).max(72).optional(),
    attachments: imageAttachmentsSchema.optional(),
    messages: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          role: z.enum(['user', 'assistant']),
          text: z.string().max(10000),
          canvasIds: z
            .array(z.string().min(1).max(80))
            .max(12)
            .refine(
              (ids) => new Set(ids).size === ids.length,
              'A message cannot repeat a poster reference.',
            )
            .optional(),
          createdAt: z.iso.datetime({ offset: true }).optional(),
          source: z.enum(['text', 'voice']).optional(),
          attachments: imageAttachmentsSchema.optional(),
          branding: z
            .array(z.enum(['colors', 'icon', 'logo', 'sponsorLogos']))
            .max(4)
            .optional(),
          posterChoice: z.literal(true).optional(),
        }),
      )
      .max(100)
      .optional(),
    generation: generationSchema,
  })
  .superRefine((campaign, context) => {
    const groups = campaign.carouselGroups ?? [];
    if (new Set(groups.map((group) => group.id)).size !== groups.length)
      context.addIssue({
        code: 'custom',
        path: ['carouselGroups'],
        message: 'Carousel group IDs must be unique.',
      });
    // Blank and legacy Events keep their first poster as the implicit main canvas.
    const canvases = new Set(canvasesFor(campaign).map((canvas) => canvas.id));
    groups.forEach((group, index) => {
      if (group.canvasIds.some((id) => !canvases.has(id)))
        context.addIssue({
          code: 'custom',
          path: ['carouselGroups', index, 'canvasIds'],
          message: 'Choose only existing posters in this event.',
        });
    });
    campaign.messages?.forEach((message, index) => {
      if (message.canvasIds?.some((id) => !canvases.has(id)))
        context.addIssue({
          code: 'custom',
          path: ['messages', index, 'canvasIds'],
          message: 'Message posters must belong to this event.',
        });
    });
  });
export const campaignGroupSchema = z.object({
  name: z.string().trim().min(1).max(150),
  brandBrief: z.string().max(3000).default(''),
  brandKit: brandKitSchema.optional(),
  pinned: z.boolean().default(false),
  archived: z.boolean().default(false),
  revision: z.number().int().min(1).optional(),
});
export function validateAssets(doc: z.infer<typeof documentSchema>) {
  const all = [
    doc.layers,
    ...Object.values(doc.overrides).filter(
      (x): x is z.infer<typeof layerSchema>[] => !!x,
    ),
  ];
  for (const group of all) {
    if (new Set(group.map((l) => l.id)).size !== group.length)
      throw new Error('Every element needs a unique ID.');
    for (const l of group)
      if (
        l.src &&
        !/^\/(?:assets\/[a-zA-Z0-9_.-]+|api\/assets\/[a-f0-9-]+)$/.test(
          l.src,
        ) &&
        !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(l.src)
      )
        throw new Error('Use an uploaded image or a studio asset.');
  }
}
