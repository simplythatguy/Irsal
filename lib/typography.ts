import {
  graphemeCount,
  type PosterDocument,
  type TextMeasurer,
} from './document';
import {
  FONT_CATALOG,
  isRtlText,
  fontStyle,
  fontWeight,
  textTracking,
} from './fonts';
import { textFlow } from './text-flow';

let measurer: TextMeasurer | undefined;
let metricsVersion = 0;
export function browserTextMeasurer(): TextMeasurer {
  if (measurer) return measurer;
  const context = document.createElement('canvas').getContext('2d');
  if (!context)
    throw new Error('Text measurement is unavailable in this browser.');
  const cache = new Map<string, ReturnType<TextMeasurer>>();
  measurer = (text, layer, size) => {
    const family = FONT_CATALOG[layer.font ?? 'modern'].family;
    const id = layer.font ?? 'modern';
    const font = `${fontStyle(id, layer.italic)} ${fontWeight(id, layer.weight ?? 400)} ${size}px "${family}"`;
    const tracking = textTracking(text, layer.tracking);
    const key = `${metricsVersion}|${font}|${tracking}|${text}`;
    const found = cache.get(key);
    if (found) return found;
    context.font = font;
    context.direction = isRtlText(text) ? 'rtl' : 'ltr';
    const metrics = context.measureText(text);
    const result = {
      width:
        Math.max(
          metrics.width,
          metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight,
        ) +
        Math.max(0, graphemeCount(text) - 1) * tracking,
      ascent: metrics.actualBoundingBoxAscent,
      descent: metrics.actualBoundingBoxDescent,
    };
    if (cache.size > 6000) cache.clear();
    cache.set(key, result);
    return result;
  };
  return measurer;
}

const fontLoads = new Map<string, Promise<unknown>>();
export async function loadPosterFonts(doc: PosterDocument) {
  const layers = [
    ...doc.layers,
    ...Object.values(doc.overrides).flatMap((v) => v ?? []),
  ];
  await Promise.all(
    layers
      .filter((l) => l.type === 'text')
      .map((l) => {
        const id = l.font ?? 'modern';
        const name = `${fontStyle(id, l.italic)} ${fontWeight(id, l.weight ?? 400)} 32px ${JSON.stringify(FONT_CATALOG[id].family)}`;
        const sample = textFlow(l) || 'Irsal';
        const key = name + '|' + sample;
        if (fontLoads.size > 500) fontLoads.clear();
        if (!fontLoads.has(key))
          fontLoads.set(
            key,
            document.fonts
              .load(name, sample)
              .then((faces) => {
                if (!faces.length)
                  throw new Error('A poster typeface could not be loaded.');
                metricsVersion++;
                return faces;
              })
              .catch((error) => {
                fontLoads.delete(key);
                throw error;
              }),
          );
        return fontLoads.get(key)!;
      }),
  );
  // Each requested face is already loaded above. Waiting on the entire page
  // can block export behind an unrelated interface font.
}
