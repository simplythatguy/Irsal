import {
  dimensions,
  layersForFormat,
  visibleLayers,
  textLayout,
  type PosterDocument,
  type Format,
} from './document';
import { exportSvg } from './export';
import { browserTextMeasurer } from './typography';
import { loadBrowserImage } from './browser-image';
import { deliveryWidth } from './text-legibility';
import {
  contrastBand,
  recordContrast,
  unreadableSpan,
} from './text-contrast-sampling';

function luminance(r: number, g: number, b: number) {
  const linear = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
const ratio = (a: number, b: number) =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

async function raster(
  doc: PosterDocument,
  format: Format,
  width: number,
  height: number,
) {
  const svg = await exportSvg(doc, format);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = await loadBrowserImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('The poster could not be checked.');
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Inspect actual exported pixels, with line-local contrast and a conservative
// texture heuristic. Whole-block averages can conceal one unreadable line.
export async function inspectTextBackground(
  doc: PosterDocument,
  format: Format,
) {
  const layers = visibleLayers(
    layersForFormat(doc, format, browserTextMeasurer()),
  );
  const size = dimensions(doc, format),
    width = 640;
  const height = Math.round((width * size.height) / size.width);
  const scene = (
    group: typeof layers,
    background = doc.background,
  ): PosterDocument => ({
    ...doc,
    background,
    layers: group,
    overrides: format === 'portrait' ? {} : { [format]: group },
  });
  const [background, rendered] = await Promise.all([
    raster(
      scene(layers.filter((layer) => layer.type !== 'text')),
      format,
      width,
      height,
    ),
    raster(doc, format, width, height),
  ]);
  const bgLight = new Float32Array(width * height);
  const fgLight = new Float32Array(width * height);
  for (let pixel = 0; pixel < bgLight.length; pixel++) {
    const i = pixel * 4;
    bgLight[pixel] = luminance(
      background[i],
      background[i + 1],
      background[i + 2],
    );
    fgLight[pixel] = luminance(rendered[i], rendered[i + 1], rendered[i + 2]);
  }
  const issues: string[] = [];
  const viewingWidth = deliveryWidth(format, size);
  for (const layer of layers.filter(
    (layer) => layer.type === 'text' && layer.text?.trim(),
  )) {
    const layout = textLayout(
      layer,
      size.width,
      size.height,
      browserTextMeasurer(),
    );
    const mask = await raster(
      scene(
        [{ ...layer, color: '#ffffff', gradient: undefined, opacity: 1 }],
        '#000000',
      ),
      format,
      width,
      height,
    );
    const deliverySize = layout.fontSize * viewingWidth;
    const large =
      deliverySize >= 24 ||
      ((layer.weight ?? 400) >= 700 && deliverySize >= 18.67);
    const required = large ? 3 : 4.5;
    const bands = layout.lines.map(() => contrastBand());
    const segmentWidth = Math.max(8, layout.fontSize * width * 0.6);
    const lineHeight = Math.max(
      1,
      layout.fontSize * width * (layer.lineHeight ?? 1.1),
    );
    const angle = (-(layer.rotation ?? 0) * Math.PI) / 180;
    const cx = (layer.x + layer.width / 2) * width,
      cy = (layer.y + layer.height / 2) * height;
    for (let pixel = 0; pixel < bgLight.length; pixel++) {
      // Restrict to solid glyph interiors, avoiding antialiasing fringe noise.
      if (mask[pixel * 4] < 250) continue;
      const x = pixel % width,
        y = Math.floor(pixel / width);
      const unrotatedY =
        (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle) + cy;
      const unrotatedX =
        (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle) + cx;
      const index = Math.max(
        0,
        Math.min(
          bands.length - 1,
          Math.floor((unrotatedY - layer.y * height) / lineHeight),
        ),
      );
      const band = bands[index];
      const poor = ratio(bgLight[pixel], fgLight[pixel]) < required;
      let low = bgLight[pixel],
        high = low;
      for (const dy of [-3, 0, 3])
        for (const dx of [-3, 0, 3]) {
          const px = Math.max(0, Math.min(width - 1, x + dx));
          const py = Math.max(0, Math.min(height - 1, y + dy));
          const value = bgLight[py * width + px];
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
      recordContrast(
        band,
        Math.floor((unrotatedX - layer.x * width) / segmentWidth),
        poor,
        high - low > 0.12 && ratio(high, low) > 2.5,
      );
    }
    bands.forEach((band, index) => {
      if (band.samples < 20) return;
      if (band.poor / band.samples > 0.1)
        issues.push(
          `${layer.id}, line ${index + 1}: ${Math.round((100 * band.poor) / band.samples)}% of the visible lettering has contrast below ${required}:1 or is obscured. Place the entire line on a quiet, strongly contrasting area; preserve readability at delivery size.`,
        );
      else if (unreadableSpan(band))
        issues.push(
          `${layer.id}, line ${index + 1}: a short section of the lettering falls below ${required}:1 contrast even though the rest of the line is readable. Keep every word and final letter on the same quiet, strongly contrasting field.`,
        );
      if (band.busy / band.samples > (large ? 0.25 : 0.15))
        issues.push(
          `${layer.id}, line ${index + 1}: high-contrast background detail competes with ${Math.round((100 * band.busy) / band.samples)}% of the lettering. Reframe the artwork or provide a coherent quiet text field. Changing text color alone will not remove the distracting texture.`,
        );
    });
  }
  return issues.map((issue) => issue.slice(0, 295));
}
