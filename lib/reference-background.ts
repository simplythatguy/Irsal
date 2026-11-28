import { loadBrowserImage } from './browser-image.ts';
import type { PosterDocument } from './document.ts';

type RGB = [number, number, number];
const distance = (a: RGB, b: RGB) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Infer only a nearly flat edge close to the already proposed background.
 * A busy photograph, gradient or small matching object is not enough evidence.
 */
export function continuousBackgroundColor(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  proposed: string,
): string | undefined {
  if (
    width < 8 ||
    height < 8 ||
    pixels.length !== width * height * 4 ||
    !/^#[a-f0-9]{6}$/i.test(proposed)
  )
    return;
  const base = proposed
    .slice(1)
    .match(/../g)!
    .map((v) => parseInt(v, 16)) as RGB;
  const at = (x: number, y: number): RGB => {
    const offset = (y * width + x) * 4;
    return [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
  };
  const eligible: RGB[] = [];
  let edgeCount = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (x > 3 && x < width - 4 && y > 3 && y < height - 4) continue;
      edgeCount++;
      if (pixels[(y * width + x) * 4 + 3] < 250) continue;
      const rgb = at(x, y);
      if (distance(rgb, base) > 48) continue;
      if (
        Math.max(
          distance(rgb, at(x - 1, y)),
          distance(rgb, at(x + 1, y)),
          distance(rgb, at(x, y - 1)),
          distance(rgb, at(x, y + 1)),
        ) > 14
      )
        continue;
      eligible.push(rgb);
    }
  }
  if (eligible.length / edgeCount < 0.1) return;
  const buckets = new Map<string, number>();
  for (const rgb of eligible) {
    const key = rgb.map((v) => Math.floor(v / 8)).join(',');
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  const [key] = [...buckets].sort((a, b) => b[1] - a[1])[0];
  const center = key.split(',').map((v) => Number(v) * 8 + 4) as RGB;
  const selected = eligible.filter((rgb) => distance(rgb, center) <= 15);
  if (selected.length / eligible.length < 0.7) return;
  const channels = [0, 1, 2].map((channel) =>
    selected.map((rgb) => rgb[channel]).sort((a, b) => a - b),
  );
  if (
    channels.some(
      (values) =>
        values[Math.floor(values.length * 0.95)] -
          values[Math.floor(values.length * 0.05)] >
        16,
    )
  )
    return;
  const median = channels.map(
    (values) => values[Math.floor(values.length / 2)],
  ) as RGB;
  const delta = distance(base, median);
  if (delta < 3 || delta > 24) return;
  return '#' + median.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Run once on a NEW candidate, before its master is approved or edited.
 * The master image fully covers this underlying color; matching it prevents
 * seams when a later aspect ratio reveals the surrounding native background.
 */
export async function matchNewReferenceBackground(doc: PosterDocument) {
  if (
    !doc.artDirection?.referenceBackground ||
    Object.keys(doc.overrides).length
  )
    return doc;
  const layer = doc.layers.find(
    (item) =>
      item.type === 'image' &&
      item.src === doc.artDirection?.artworkUrl &&
      item.x === 0 &&
      item.y === 0 &&
      item.width === 1 &&
      item.height === 1 &&
      (item.zoom ?? 1) === 1 &&
      (item.opacity ?? 1) === 1 &&
      !(item.rotation ?? 0) &&
      !item.hidden &&
      !(item.radius ?? 0) &&
      (item.fit ?? 'cover') === 'cover',
  );
  if (!layer?.src) return doc;
  try {
    const img = await loadBrowserImage(layer.src);
    const scale = Math.min(256 / img.naturalWidth, 320 / img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(8, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(8, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return doc;
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const background = continuousBackgroundColor(
      context.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
      doc.background,
    );
    return background ? { ...doc, background } : doc;
  } catch {
    // Optional matching cannot prevent the normal image/contrast validation.
    return doc;
  }
}
