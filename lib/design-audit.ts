import {
  dimensions,
  layersForFormat,
  resolveTextAttachments,
  textLineBounds,
  textLayout,
  type PosterDocument,
  type Format,
  type TextMeasurer,
} from './document.ts';
import {
  deliveryWidth,
  minimumTextPixels,
  minimumFontSize,
} from './text-legibility.ts';
import { textFlow } from './text-flow.ts';

export function fitTextFrames(
  doc: PosterDocument,
  formats: Format[],
  measure: TextMeasurer,
) {
  const next = structuredClone(doc);
  for (const format of formats) {
    const { width, height } = dimensions(next, format);
    const original = layersForFormat(next, format, measure);
    const group = original.map((l) => ({ ...l }));
    const top = format === 'story' ? 0.14 : format === 'print' ? 0.055 : 0.04;
    const bottom =
      format === 'story' ? 0.84 : format === 'print' ? 0.945 : 0.96;
    const margin = format === 'print' ? 0.055 : 0.04;
    const gap = (Math.min(width, height) * 0.018) / height;
    const text = group
      .filter((l) => l.type === 'text' && !l.hidden && l.text?.trim())
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const measured = (l: (typeof text)[number]) =>
      textLayout(
        { ...l, height: 1, minFontSize: l.fontSize },
        width,
        height,
        measure,
      );
    for (const layer of text) {
      if (layer.locked) continue;
      const floor = minimumFontSize(layer, format, { width, height });
      const marks = group
        .filter((l) => !l.hidden && l.attachment?.textId === layer.id)
        .map((l) => l.attachment!);
      const em = Math.max(layer.fontSize ?? 0.04, floor);
      const firstLine = marks.some((mark) => mark.kind === 'icon')
        ? (textLayout(
            { ...layer, fontSize: em, minFontSize: em, height: 1 },
            width,
            height,
            measure,
          ).lines[0] ?? '')
        : '';
      const spareWidth = Math.max(
        0,
        layer.width - measure(firstLine, layer, em * width).width / width,
      );
      // Icons follow the first line's ink, not the longest line/frame edge.
      // A short "Register" line can carry its arrow above a full-width URL.
      const spareOnSide = (side: 'left' | 'right') =>
        layer.align === 'center'
          ? spareWidth / 2
          : (layer.align === 'right' ? side === 'left' : side === 'right')
            ? spareWidth
            : 0;
      const sideInset = (side: 'left' | 'right') =>
        Math.max(
          0,
          ...marks.map((mark) =>
            mark.kind === 'highlight'
              ? em * (mark.paddingX ?? 0.18)
              : (mark.side ?? 'left') === side
                ? Math.max(
                    0,
                    em * ((mark.scale ?? 1.05) + (mark.gap ?? 0.45)) -
                      spareOnSide(side),
                  )
                : 0,
          ),
        );
      const leftMargin = margin + sideInset('left'),
        rightMargin = margin + sideInset('right');
      layer.x = Math.max(leftMargin, Math.min(layer.x, 1 - rightMargin - 0.04));
      layer.width = Math.max(
        0.04,
        Math.min(layer.width, 1 - rightMargin - layer.x),
      );
      const neighbours = original.filter(
        (other) =>
          other.id !== layer.id &&
          !other.hidden &&
          other.x > layer.x + 0.12 &&
          other.y < layer.y + layer.height &&
          other.y + other.height > layer.y &&
          (other.type === 'text' ||
            (other.type === 'image' && other.width < 0.85)),
      );
      const right = Math.min(
        1 - rightMargin,
        ...neighbours.map((l) => l.x - 0.02),
      );
      const maxWidth = Math.max(layer.width, right - layer.x);
      let fontSize = Math.max(layer.fontSize ?? 0.04, floor);
      if (
        doc.artDirection?.referenceBackground &&
        format === 'portrait' &&
        layer.lineBreaks?.length
      ) {
        // A reconstructed line may be slightly wider in the real font. Fit
        // those authored phrases before wrapping adds a line and pushes every
        // following group away from its position in the image study.
        const intendedLines = textFlow(layer).split('\n');
        const longestLine = Math.max(
          ...intendedLines.map(
            (line) => measure(line, layer, fontSize * width).width,
          ),
        );
        const fitted =
          fontSize *
          Math.min(1, (layer.width * width - 3) / Math.max(1, longestLine));
        if (fitted >= floor && fitted >= fontSize * 0.8) fontSize = fitted;
      }
      const words = textFlow(layer).split(/\s+/).filter(Boolean);
      const widest = (size: number) =>
        Math.max(
          0,
          ...words.map((word) => measure(word, layer, size * width).width),
        );
      if (widest(fontSize) > layer.width * width - 2)
        layer.width = Math.min(maxWidth, (widest(fontSize) + 3) / width);
      // A model cannot estimate real glyph advances. Solve the maximum unbroken word against the loaded font.
      if (widest(fontSize) > layer.width * width - 2) {
        let lo = 0.005,
          hi = fontSize;
        for (let step = 0; step < 14; step++) {
          const mid = (lo + hi) / 2;
          if (widest(mid) <= layer.width * width - 2) lo = mid;
          else hi = mid;
        }
        fontSize = Math.max(floor, lo);
      }
      layer.fontSize = Math.max(0.005, fontSize);
      layer.minFontSize = layer.fontSize;
      const layout = measured(layer);
      layer.height = Math.min(1, (layout.height + 2) / height);
      layer.y = Math.max(top, Math.min(layer.y, bottom - layer.height));
    }
    const collisionShift = (
      fixed: (typeof text)[number],
      moving: (typeof text)[number],
      down: boolean,
    ) => {
      if (fixed.rotation) return 0;
      let shift = 0;
      for (const a of textLineBounds(fixed, width, height, measure))
        for (const b of textLineBounds(moving, width, height, measure))
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.006 &&
            b.top < a.bottom + gap - 0.00001 &&
            b.bottom > a.top - gap + 0.00001
          )
            shift = down
              ? Math.max(shift, a.bottom + gap - b.top)
              : Math.min(shift, a.top - gap - b.bottom);
      return shift;
    };
    // Resolve real line collisions. A short first headline line can leave a
    // perfectly valid pocket beside it; a block bounding box would destroy it.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < text.length; i++) {
        const layer = text[i];
        if (layer.locked || layer.rotation) continue;
        for (let attempt = 0; attempt < 16; attempt++) {
          const shift = Math.max(
            0,
            ...text
              .slice(0, i)
              .map((fixed) => collisionShift(fixed, layer, true)),
          );
          if (shift < 0.00001) break;
          layer.y += shift;
        }
      }
      for (let i = text.length - 1; i >= 0; i--) {
        const layer = text[i];
        if (layer.locked || layer.rotation) continue;
        layer.y = Math.min(layer.y, bottom - layer.height);
        for (let attempt = 0; attempt < 16; attempt++) {
          const shift = Math.min(
            0,
            ...text
              .slice(i + 1)
              .map((fixed) => collisionShift(fixed, layer, false)),
          );
          if (shift > -0.00001) break;
          layer.y += shift;
        }
        layer.y = Math.max(top, layer.y);
      }
    }
    // When text grows into an adjacent image panel, give it room by adjusting that panel's frame.
    for (const art of group.filter(
      (l) =>
        l.type === 'image' && !l.locked && !(l.width > 0.94 && l.height > 0.94),
    )) {
      const before = original.find((l) => l.id === art.id)!;
      for (const layer of text) {
        const oldText = original.find((l) => l.id === layer.id)!;
        if (layer.x >= art.x + art.width || layer.x + layer.width <= art.x)
          continue;
        if (
          oldText.y + oldText.height <= before.y + 0.015 &&
          layer.y + layer.height + gap > art.y
        ) {
          const end = art.y + art.height;
          art.y = Math.min(end - 0.04, layer.y + layer.height + gap);
          art.height = Math.max(0.04, end - art.y);
        } else if (
          oldText.y >= before.y + before.height - 0.015 &&
          layer.y - gap < art.y + art.height
        ) {
          art.height = Math.max(0.04, layer.y - gap - art.y);
        }
      }
    }
    const resolved = resolveTextAttachments(group, width, height, measure);
    if (format === 'portrait') {
      next.layers = resolved;
      if (next.overrides.portrait) next.overrides.portrait = resolved;
    } else next.overrides[format] = resolved;
  }
  return next;
}

export function auditDesign(
  doc: PosterDocument,
  format: Format,
  measure: TextMeasurer,
) {
  const size = dimensions(doc, format);
  const text = layersForFormat(doc, format, measure).filter(
    (l) => l.type === 'text' && !l.hidden && l.text?.trim(),
  );
  const issues: string[] = [];
  const critical: string[] = [];
  const metrics = text.map((l) => {
    const layout = textLayout(l, size.width, size.height, measure);
    if (layout.overflow)
      critical.push(
        `${l.id}: text does not fit its box. Enlarge the box or recompose.`,
      );
    if (
      l.x < 0 ||
      l.y < 0 ||
      l.x + Math.max(l.width, layout.width / size.width) > 1.002 ||
      l.y + layout.height / size.height > 1.002
    )
      critical.push(`${l.id}: text crosses the canvas edge.`);
    if (
      format === 'story' &&
      (l.y < 0.135 || l.y + layout.height / size.height > 0.845)
    )
      critical.push(
        `${l.id}: text crosses the story interface safe area (.14–.84).`,
      );
    const viewingWidth = deliveryWidth(format, size);
    const minimum = minimumTextPixels(l.text ?? '', l.role === 'decoration');
    if (l.role !== 'title' && layout.fontSize * viewingWidth < minimum - 0.05)
      critical.push(
        `${l.id}: text is ${(layout.fontSize * viewingWidth).toFixed(1)}px at ${viewingWidth}px delivery width; use at least ${minimum}px. Enlarge it and recompose, rather than hiding information in microtype.`,
      );
    return {
      id: l.id,
      lines: layout.lines,
      fontSize: layout.fontSize,
      width: layout.width / size.width,
      height: layout.height / size.height,
      overflow: layout.overflow,
      minimumFontSize: minimumFontSize(l, format, size),
      minimumUnbrokenWidth:
        Math.max(
          0,
          ...textFlow(l)
            .split(/\s+/)
            .map(
              (word) =>
                measure(word, l, minimumFontSize(l, format, size) * size.width)
                  .width,
            ),
        ) /
          size.width +
        0.003,
    };
  });
  for (let i = 0; i < text.length; i++)
    for (let j = i + 1; j < text.length; j++) {
      const a = text[i],
        b = text[j];
      const overlaps = textLineBounds(a, size.width, size.height, measure).some(
        (x) =>
          textLineBounds(b, size.width, size.height, measure).some(
            (y) =>
              Math.min(x.right, y.right) - Math.max(x.left, y.left) > 0.004 &&
              Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 0.004,
          ),
      );
      if (overlaps && !a.rotation && !b.rotation)
        critical.push(`${a.id} overlaps ${b.id}. Separate these text blocks.`);
    }
  for (const field of layersForFormat(doc, format, measure)) {
    if (
      field.hidden ||
      field.rotation ||
      field.type !== 'rect' ||
      !field.textFieldFor?.length
    )
      continue;
    const padding =
      (field.textInset ?? 0.018) * Math.min(size.width, size.height);
    const px = padding / size.width;
    const py = padding / size.height;
    for (const id of field.textFieldFor) {
      const index = text.findIndex((layer) => layer.id === id);
      if (index < 0 || text[index].rotation) continue;
      const layer = text[index],
        metric = metrics[index];
      const left =
        layer.x +
        (layer.align === 'right'
          ? layer.width - metric.width
          : layer.align === 'center'
            ? (layer.width - metric.width) / 2
            : 0);
      if (
        left < field.x + px - 0.002 ||
        left + metric.width > field.x + field.width - px + 0.002 ||
        layer.y < field.y + py - 0.002 ||
        layer.y + metric.height > field.y + field.height - py + 0.002
      )
        critical.push(
          `${id}: the measured text escapes the padded field ${field.id}. Recompose the text and its background together; keep the complete phrase inside with breathing room and separate the next information group.`,
        );
    }
  }
  return { format, metrics, issues: [...critical, ...issues], critical };
}
