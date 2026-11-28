import { FONT_FAMILIES, textTracking, type FontId } from './fonts.ts';
import { balanceTitleLines } from './balanced-title.ts';
import {
  textFlow,
  textEditPatch,
  cleanWrappedSeparators,
} from './text-flow.ts';
import { ANNOTATION_PATHS, type AnnotationIcon } from './annotation-icons.ts';
export { FONT_FAMILIES };
export const FORMATS = {
  portrait: { label: 'Feed', detail: '1080 × 1350', width: 1080, height: 1350 },
  story: { label: 'Story', detail: '1080 × 1920', width: 1080, height: 1920 },
  square: { label: 'Square', detail: '1080 × 1080', width: 1080, height: 1080 },
  landscape: {
    label: 'Screen',
    detail: '1920 × 1080',
    width: 1920,
    height: 1080,
  },
  print: { label: 'Print', detail: 'A4 · 300 dpi', width: 2480, height: 3508 },
  custom: {
    label: 'Custom',
    detail: 'Your dimensions',
    width: 1080,
    height: 1350,
  },
} as const;
export type Format = keyof typeof FORMATS;
export type Layer = {
  id: string;
  name: string;
  type: 'text' | 'image' | 'rect' | 'ellipse' | 'qr' | 'path';
  role:
    | 'title'
    | 'subtitle'
    | 'details'
    | 'organizer'
    | 'artwork'
    | 'decoration'
    | 'cta';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  /** Break after these 1-based word counts; [] requests automatic wrapping. */
  lineBreaks?: number[];
  textTransform?: 'none' | 'uppercase';
  font?: FontId;
  fontSize?: number;
  weight?: number;
  color: string;
  fillMode?: 'solid' | 'none';
  tracking?: number;
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
  italic?: boolean;
  opacity?: number;
  src?: string;
  fit?: 'cover' | 'contain';
  focalX?: number;
  focalY?: number;
  zoom?: number;
  locked?: boolean;
  hidden?: boolean;
  rotation?: number;
  radius?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: 'butt' | 'round' | 'square';
  path?: string;
  gradient?: { angle: number; from: string; to: string };
  minFontSize?: number;
  /** Copy IDs whose complete text must stay inside this visual field. */
  textFieldFor?: string[];
  /** Padding as a fraction of the shorter canvas edge. */
  textInset?: number;
  /** Native marks follow measured glyphs instead of being baked into the image. */
  attachment?: {
    textId: string;
    kind: 'icon' | 'highlight';
    icon?: AnnotationIcon;
    side?: 'left' | 'right';
    /** Size, gap and padding are in ems of the attached text's rendered font. */
    scale?: number;
    gap?: number;
    paddingX?: number;
    paddingY?: number;
  };
};
export type ArtDirection = {
  name: string;
  concept: string;
  visualStyle: string;
  palette: string[];
  typography: string;
  layout: string;
  artworkPrompt: string;
  artworkMode: 'generate' | 'supplied' | 'none';
  artworkUrl: string;
  /** Internal full-composition reference. Never a renderable poster layer. */
  referenceUrl?: string;
  /** The generated art preserves the complete study with only its text removed. */
  referenceBackground?: boolean;
  artworkRatio: '1:1' | '3:2' | '2:3' | '4:5' | '16:9';
  variants?: Partial<Record<Format, string>>;
};
export type PosterDocument = {
  version: 1;
  /** Complete generated image; legacy documents retain read-only layer rendering. */
  renderMode?: 'image';
  background: string;
  layers: Layer[];
  overrides: Partial<Record<Format, Layer[]>>;
  /** Explicitly prepared sizes; absent on legacy documents that prepared all sizes. */
  preparedFormats?: Format[];
  customSize?: { width: number; height: number };
  artDirection?: ArtDirection;
};
export function dimensions(doc: PosterDocument, format: Format) {
  return format === 'custom' && doc.customSize
    ? { ...FORMATS.custom, ...doc.customSize }
    : FORMATS[format];
}
export type EventDetails = {
  title: string;
  organizer: string;
  date: string;
  time: string;
  venue: string;
  description: string;
  website: string;
};
export type Destination = {
  id: string;
  accountId: string;
  platform: string;
  name: string;
  placement: import('./social-contract.ts').SocialFormat;
  format: Format;
  caption: string;
  captionBasis?: string;
  options?: import('./social-contract.ts').SocialOptions;
  canvasIds?: string[];
  frameFormat?: Format;
  enabled?: boolean;
};
/** Latest user-authored wording per changed text block, never its visual design. */
export type EventTextUpdate = { id: string; before: string; after: string };
export type Campaign = {
  id: string;
  campaignId?: string | null;
  /** Optional named team in this event's organization; never shared access. */
  teamId?: string | null;
  lifecycle?: import('./event-workspace.ts').EventLifecycle;
  carouselGroups?: import('./event-workspace.ts').CarouselGroup[];
  organizationOverrides?: import('./event-workspace.ts').EventOrganizationOverrides;
  name: string;
  brief: string;
  event: EventDetails;
  eventLocation?: import('./event-location.ts').EventLocation | null;
  eventUpdates?: EventTextUpdate[];
  document: PosterDocument;
  /** The active canvas stays in document for existing editing and AI pipelines. */
  canvases?: DesignCanvas[];
  activeCanvasId?: string;
  /** The poster the organizer chose with Use this; it is the event poster until a newer poster is made. */
  poster?: { canvasId: string; chosenAt: string };
  /** The latest fresh posters the organizer asked to choose between, reserved before they are made. */
  posterChoice?: { id: string; canvasIds: string[]; createdAt: string };
  canvasFormat?: Format;
  captions: Record<string, string>;
  captionBases?: Record<string, string>;
  destinations: Destination[];
  shareDraft?: import('./social-contract.ts').ShareDraft;
  updatedAt: string;
  revision: number;
  pinned?: boolean;
  archived?: boolean;
  settled?: boolean;
  messages?: DesignMessage[];
  composerDraft?: string;
  brandSelection?: import('./campaign-brand.ts').BrandSelection;
  imageComments?: import('./image-comments.ts').ImageComment[];
  attachments?: import('./image-attachments.ts').ImageAttachment[];
  generation?: {
    pipeline: string;
    timings: Record<string, number>;
    /** Durable job receipt used to make result attachment idempotent. */
    jobId?: string;
    /** Saved display metadata for ordering successful poster completions. */
    completedAt?: string;
    /** The date, time and place wording this poster was made from, to notice when the event moves. */
    facts?: { date: string; time: string; venue: string };
    selection?: string;
    recovery?: {
      kind: 'concept' | 'completion';
      brief: string;
      feedback: string;
      reviewed: Format[];
      reflow: boolean;
      eventBasis?: string;
    };
  };
};
export type DesignCanvas = {
  id: string;
  name: string;
  format: Format;
  document: PosterDocument;
  sourceCanvasId?: string;
  generation?: Campaign['generation'];
};
export type DesignMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** Existing event canvases linked when this result message is created. */
  canvasIds?: string[];
  createdAt?: string;
  source?: 'text' | 'voice';
  /** Immutable references to the images sent with this message. */
  attachments?: import('./image-attachments.ts').ImageAttachment[];
  branding?: import('./campaign-brand.ts').BrandPart[];
  /** The row of posters to choose from; `canvasIds` gains each one as it is made. */
  posterChoice?: true;
};
export type CampaignGroup = {
  id: string;
  name: string;
  brandBrief: string;
  brandKit?: import('./campaign-brand.ts').BrandKit;
  pinned: boolean;
  archived: boolean;
  revision: number;
  updatedAt: string;
};
/** A new workspace has no example artwork or inherited event facts. */
export function blankCampaign(
  name = 'Untitled design',
  campaignId: string | null = null,
): Campaign {
  return {
    id: 'draft',
    campaignId,
    name,
    brief: '',
    event: {
      title: name,
      organizer: '',
      date: '',
      time: '',
      venue: '',
      description: '',
      website: '',
    },
    document: { version: 1, background: '#ffffff', layers: [], overrides: {} },
    captions: {},
    destinations: [],
    updatedAt: '',
    revision: 0,
    messages: [],
  };
}
export const sampleEvent: EventDetails = {
  title: 'The Long Table',
  organizer: '',
  date: 'October 24, 2026',
  time: '6 PM',
  venue: 'Garden Hall',
  description: 'A community dinner. Everyone is welcome.',
  website: '',
};
export function sampleDocument(): PosterDocument {
  return structuredClone(exampleDocument) as PosterDocument;
}
export function sampleCampaign(): Campaign {
  return {
    id: 'example',
    name: sampleEvent.title,
    brief:
      'A community dinner called The Long Table on October 24, 2026 at 6 PM at Garden Hall. Everyone is welcome. Use cream and forest green.',
    event: { ...sampleEvent },
    document: sampleDocument(),
    captions: {},
    destinations: [],
    updatedAt: '',
    revision: 0,
  };
}
export function layersForFormat(
  doc: PosterDocument,
  format: Format,
  measure?: TextMeasurer,
): Layer[] {
  const { width, height } = dimensions(doc, format);
  return resolveTextAttachments(
    formatLayers(doc, format),
    width,
    height,
    measure,
  );
}
function formatLayers(doc: PosterDocument, format: Format): Layer[] {
  if (doc.overrides[format]) return doc.overrides[format]!;
  if (format === 'portrait') return doc.layers;
  const target = dimensions(doc, format);
  // An uncomposed size must preserve the existing design rather than inventing
  // role-based positions which collapse detail blocks and distort vector art.
  // Reviewed AI layouts still take precedence through overrides above.
  const top = format === 'story' ? 0.14 : 0;
  const availableHeight = target.height * (format === 'story' ? 0.7 : 1);
  const candidates = [
    {
      format: 'portrait' as Format,
      layers: doc.overrides.portrait ?? doc.layers,
    },
    ...Object.entries(doc.overrides)
      .filter(
        ([key, group]) =>
          key !== 'portrait' && key !== 'custom' && group?.length,
      )
      .map(([key, group]) => ({ format: key as Format, layers: group! })),
  ];
  const targetRatio = target.width / availableHeight;
  const source = candidates.sort((a, b) => {
    const distance = (f: Format) => {
      const size = dimensions(doc, f);
      return Math.abs(Math.log(size.width / size.height / targetRatio));
    };
    return distance(a.format) - distance(b.format);
  })[0];
  const size = dimensions(doc, source.format);
  const scale = Math.min(
    target.width / size.width,
    availableHeight / size.height,
  );
  const xOffset = (target.width - size.width * scale) / 2;
  const yOffset =
    target.height * top + (availableHeight - size.height * scale) / 2;
  const horizontal = (size.width * scale) / target.width;
  return source.layers.map((layer) => ({
    ...layer,
    x: (layer.x * size.width * scale + xOffset) / target.width,
    y: (layer.y * size.height * scale + yOffset) / target.height,
    width: layer.width * horizontal,
    height: (layer.height * size.height * scale) / target.height,
    ...(layer.fontSize !== undefined
      ? { fontSize: layer.fontSize * horizontal }
      : {}),
    ...(layer.minFontSize !== undefined
      ? { minFontSize: layer.minFontSize * horizontal }
      : {}),
    ...(layer.tracking !== undefined
      ? { tracking: textTracking(layer.text, layer.tracking * scale) }
      : {}),
    ...(layer.strokeWidth !== undefined
      ? {
          strokeWidth:
            layer.attachment?.kind === 'icon'
              ? layer.strokeWidth
              : layer.strokeWidth * horizontal,
        }
      : {}),
    ...(layer.radius !== undefined
      ? { radius: layer.radius * horizontal }
      : {}),
  }));
}
export function editLayer(
  doc: PosterDocument,
  format: Format,
  id: string,
  patch: Partial<Layer>,
  allFormats: boolean,
  measure?: TextMeasurer,
): PosterDocument {
  // Moving a mark directly detaches it, at its exact currently rendered frame.
  // Moving its text keeps the relationship intact.
  const apply = (group: Layer[], targetFormat: Format) => {
    const { width, height } = dimensions(doc, targetFormat);
    return resolveTextAttachments(group, width, height, measure).map((l) => {
      if (l.id !== id) return l;
      const detach =
        l.attachment &&
        (['x', 'y', 'width', 'height', 'rotation', 'path'].some(
          (key) => key in patch,
        ) ||
          ('attachment' in patch && !patch.attachment));
      return {
        ...l,
        ...(detach
          ? {
              attachment: undefined,
              textFieldFor: undefined,
              textInset: undefined,
            }
          : {}),
        ...textEditPatch(l, patch),
      };
    });
  };
  if (allFormats) {
    const overrides = { ...doc.overrides };
    for (const key of Object.keys(overrides) as Format[])
      overrides[key] = apply(overrides[key]!, key);
    return {
      ...doc,
      layers: apply(doc.layers, 'portrait'),
      overrides,
    };
  }
  return {
    ...doc,
    overrides: {
      ...doc.overrides,
      [format]: apply(formatLayers(doc, format), format),
    },
  };
}
/** Removing text also removes the information marks attached to it. */
export function withoutLayers(group: Layer[], ids: ReadonlySet<string>) {
  return group.filter(
    (l) => !ids.has(l.id) && !(l.attachment && ids.has(l.attachment.textId)),
  );
}
export function duplicateLayerGroup(
  doc: PosterDocument,
  format: Format,
  id: string,
  makeId: () => string,
  measure?: TextMeasurer,
) {
  const source = layersForFormat(doc, format, measure);
  const ids = new Map(
    source
      .filter((l) => l.id === id || l.attachment?.textId === id)
      .map((l) => [l.id, makeId()]),
  );
  if (!ids.has(id)) throw new Error('Select an element to duplicate.');
  if (source.length + ids.size > 60)
    throw new Error('This design has reached its 60-element limit.');
  const duplicate = (group: Layer[], f: Format) => {
    const size = dimensions(doc, f);
    const resolved = resolveTextAttachments(
      group,
      size.width,
      size.height,
      measure,
    );
    return [
      ...group,
      ...resolved
        .filter((l) => ids.has(l.id))
        .map((l) => {
          const attachment =
            l.attachment && ids.has(l.attachment.textId)
              ? { ...l.attachment, textId: ids.get(l.attachment.textId)! }
              : undefined;
          return {
            ...l,
            id: ids.get(l.id)!,
            name: l.name + ' copy',
            locked: false,
            x: Math.max(0, Math.min(1 - l.width, l.x + 0.025)),
            y: Math.max(0, Math.min(1 - l.height, l.y + 0.025)),
            attachment,
            textFieldFor:
              attachment?.kind === 'highlight'
                ? [attachment.textId]
                : undefined,
          };
        }),
    ];
  };
  return {
    id: ids.get(id)!,
    document: {
      ...doc,
      layers: duplicate(doc.layers, 'portrait'),
      overrides: Object.fromEntries(
        Object.entries(doc.overrides).map(([f, group]) => [
          f,
          duplicate(group!, f as Format),
        ]),
      ),
    },
  };
}
export type TextMeasurer = (
  text: string,
  layer: Layer,
  pixelSize: number,
) => { width: number; ascent: number; descent: number };
const graphemeSegmenter = new Intl.Segmenter(undefined, {
  granularity: 'grapheme',
});
export function graphemeCount(text: string) {
  return Array.from(graphemeSegmenter.segment(text)).length;
}

function estimateText(text: string, layer: Layer, pixelSize: number) {
  return {
    width:
      graphemeCount(text) *
        pixelSize *
        (layer.font === 'editorial'
          ? 0.48
          : layer.font === 'bold'
            ? 0.39
            : 0.53) +
      Math.max(0, graphemeCount(text) - 1) * textTracking(text, layer.tracking),
    ascent: pixelSize * 0.81,
    descent: pixelSize * 0.19,
  };
}

export function wrapText(
  layer: Layer,
  width: number,
  measure: TextMeasurer = estimateText,
): string[] {
  const size = (layer.fontSize ?? 0.04) * width;
  const lines = textFlow(layer)
    .split('\n')
    .flatMap((line) => {
      if (measure(line, layer, size).width <= layer.width * width)
        return [line];
      const words = line.split(/\s+/);
      const lines: string[] = [];
      let current = '';
      for (const word of words) {
        if (
          current &&
          measure(current + ' ' + word, layer, size).width > layer.width * width
        ) {
          lines.push(current);
          current = word;
        } else current = current ? current + ' ' + word : word;
      }
      const greedy = [...lines, current];
      return layer.role === 'title'
        ? balanceTitleLines(
            line,
            layer.width * width,
            (value) => measure(value, layer, size).width,
            greedy,
          )
        : greedy;
    });
  return cleanWrappedSeparators(lines, layer.text ?? '');
}
export function textLayout(
  layer: Layer,
  width: number,
  height: number,
  measure: TextMeasurer = estimateText,
) {
  let fontSize = layer.fontSize ?? 0.04;
  const minimum = Math.min(fontSize, layer.minFontSize ?? fontSize * 0.7);
  let lines = wrapText({ ...layer, fontSize }, width, measure);
  let lineWidth = 0,
    textHeight = 0,
    ascent = 0;
  for (let attempt = 0; attempt < 25; attempt++) {
    const px = fontSize * width;
    const metrics = lines.map((line) => measure(line, layer, px));
    lineWidth = Math.max(0, ...metrics.map((m) => m.width));
    ascent = Math.max(px * 0.72, ...metrics.map((m) => m.ascent));
    textHeight =
      ascent +
      Math.max(px * 0.08, ...metrics.map((m) => m.descent)) +
      (lines.length - 1) * (layer.lineHeight ?? 1.1) * px;
    if (textHeight <= layer.height * height && lineWidth <= layer.width * width)
      break;
    if (fontSize <= minimum) break;
    fontSize = Math.max(minimum, fontSize * 0.96);
    lines = wrapText({ ...layer, fontSize }, width, measure);
  }
  return {
    fontSize,
    lines,
    ascent,
    width: lineWidth,
    height: textHeight,
    overflow:
      textHeight > layer.height * height + 1 ||
      lineWidth > layer.width * width + 1,
  };
}

/** Shared by live gestures, font preview, exported SVG/PNG and contrast analysis. */
export function resolveTextAttachments(
  layers: Layer[],
  width: number,
  height: number,
  measure: TextMeasurer = estimateText,
): Layer[] {
  if (!layers.some((l) => l.attachment)) return layers;
  const textById = new Map(
    layers.filter((l) => l.type === 'text').map((l) => [l.id, l]),
  );
  return layers.map((layer) => {
    const link = layer.attachment;
    const target = link && textById.get(link.textId);
    // A background-only contrast render deliberately omits the text; retain its
    // already resolved marks. Actual deletion uses withoutLayers above.
    if (!link || !target) return layer;
    const layout = textLayout(target, width, height, measure);
    const fs = layout.fontSize * width;
    const lines = layout.lines.map((line, i) => {
      const m = measure(line, target, fs);
      const baseline =
        target.y * height + layout.ascent + i * fs * (target.lineHeight ?? 1.1);
      const left =
        target.x * width +
        (target.align === 'right'
          ? target.width * width - m.width
          : target.align === 'center'
            ? (target.width * width - m.width) / 2
            : 0);
      return {
        left,
        right: left + m.width,
        top: baseline - m.ascent,
        bottom: baseline + m.descent,
      };
    });
    if (!lines.length) return layer;
    let x: number, y: number, w: number, h: number, path: string;
    if (link.kind === 'icon') {
      const first = lines[0];
      w = h = fs * (link.scale ?? 1.05);
      const gap = fs * (link.gap ?? 0.45);
      x = link.side === 'right' ? first.right + gap : first.left - gap - w;
      y = (first.top + first.bottom - h) / 2;
      path = ANNOTATION_PATHS[link.icon ?? 'arrow'];
    } else {
      const px = fs * (link.paddingX ?? 0.18),
        py = fs * (link.paddingY ?? 0.12);
      x = Math.min(...lines.map((line) => line.left)) - px;
      y = Math.min(...lines.map((line) => line.top)) - py;
      w = Math.max(1, Math.max(...lines.map((line) => line.right)) + px - x);
      h = Math.max(1, Math.max(...lines.map((line) => line.bottom)) + py - y);
      const n = (v: number) => Number(v.toFixed(3));
      path = lines
        .map((line, i) => {
          // Neighboring highlight strips meet halfway between baselines, giving
          // an unbroken stepped marker without filling an oversized text frame.
          const top = i
            ? Math.min(line.top - py, (lines[i - 1].bottom + line.top) / 2)
            : y;
          const bottom =
            i + 1 < lines.length
              ? Math.max(line.bottom + py, (line.bottom + lines[i + 1].top) / 2)
              : y + h;
          const a = n(((line.left - px - x) / w) * 1000),
            b = n(((line.right + px - x) / w) * 1000);
          const c = n(((top - y) / h) * 1000),
            d = n(((bottom - y) / h) * 1000);
          return `M${a} ${c}H${b}V${d}H${a}Z`;
        })
        .join(' ');
    }
    const angle = ((target.rotation ?? 0) * Math.PI) / 180;
    if (angle) {
      const cx = (target.x + target.width / 2) * width,
        cy = (target.y + target.height / 2) * height;
      const dx = x + w / 2 - cx,
        dy = y + h / 2 - cy;
      x = cx + dx * Math.cos(angle) - dy * Math.sin(angle) - w / 2;
      y = cy + dx * Math.sin(angle) + dy * Math.cos(angle) - h / 2;
    }
    return {
      ...layer,
      type: 'path',
      x: x / width,
      y: y / height,
      width: w / width,
      height: h / height,
      path,
      rotation: target.rotation,
    };
  });
}

/** Actual line ink bounds, normalized to the canvas; empty frame space is not ink. */
export function textLineBounds(
  layer: Layer,
  width: number,
  height: number,
  measure: TextMeasurer = estimateText,
) {
  const layout = textLayout(layer, width, height, measure);
  const fs = layout.fontSize * width;
  return layout.lines.map((line, i) => {
    const m = measure(line, layer, fs),
      normalizedWidth = m.width / width;
    const left =
      layer.x +
      (layer.align === 'right'
        ? layer.width - normalizedWidth
        : layer.align === 'center'
          ? (layer.width - normalizedWidth) / 2
          : 0);
    const baseline =
      layer.y + (layout.ascent + i * fs * (layer.lineHeight ?? 1.1)) / height;
    return {
      left,
      right: left + normalizedWidth,
      top: baseline - m.ascent / height,
      bottom: baseline + m.descent / height,
    };
  });
}
export function visibleLayers(layers: Layer[]) {
  return layers.filter(
    (l) =>
      !l.hidden &&
      (!l.attachment ||
        !layers.some(
          (target) =>
            target.id === l.attachment!.textId &&
            (target.hidden || !target.text?.trim()),
        )),
  );
}
import exampleDocument from './example-document.json' with { type: 'json' };
