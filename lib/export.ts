import { zipSync, strToU8 } from 'fflate';
import { canvasesFor } from './canvases';
import {
  dimensions,
  layersForFormat,
  visibleLayers,
  type Campaign,
  type PosterDocument,
  type Format,
} from './document';
import { layerSvg } from './svg';
import { browserTextMeasurer } from './typography';
import { loadPosterImages, imageSize } from './image-metrics';
import { loadBrowserImage } from './browser-image';
const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const cache = new Map<string, Promise<string>>();
async function dataUrl(url: string) {
  if (url.startsWith('data:image/png;base64,')) return url;
  if (!cache.has(url))
    cache.set(
      url,
      fetch(url)
        .then((r) => {
          if (!r.ok)
            throw new Error(
              'A poster asset could not be loaded. Retry the export.',
            );
          return r.blob();
        })
        .then(
          (blob) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                typeof reader.result === 'string'
                  ? resolve(reader.result)
                  : reject(new Error('Could not read asset'));
              reader.onerror = () =>
                reject(new Error('Could not read a poster asset.'));
              reader.readAsDataURL(blob);
            }),
        )
        .catch((e) => {
          cache.delete(url);
          throw e;
        }),
    );
  return cache.get(url)!;
}
export async function exportSvg(doc: PosterDocument, format: Format) {
  await loadPosterImages(doc);
  const measure = browserTextMeasurer();
  const { width: w, height: h } = dimensions(doc, format);
  const layers = visibleLayers(layersForFormat(doc, format, measure));
  const elements = await Promise.all(
    layers.map(async (l, index) => {
      const src = l.src ? await dataUrl(l.src) : undefined;
      const node = layerSvg(
        l,
        w,
        h,
        `export-${index}`,
        measure,
        src,
        imageSize(l.src),
      );
      return `<g id="${escape(l.id)}" opacity="${l.opacity ?? 1}">${node}</g>`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${doc.background}"/>${elements.join('')}</svg>`;
}
export async function previewImage(
  doc: PosterDocument,
  format: Format,
  width = 640,
): Promise<string> {
  const svg = await exportSvg(doc, format);
  const objectUrl = URL.createObjectURL(
    new Blob([svg], { type: 'image/svg+xml' }),
  );
  try {
    const img = await loadBrowserImage(objectUrl);
    const size = dimensions(doc, format);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.round((width * size.height) / size.width);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The poster preview could not be rendered.');
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
export async function exportPng(doc: PosterDocument, format: Format) {
  const svg = await exportSvg(doc, format);
  const objectUrl = URL.createObjectURL(
    new Blob([svg], { type: 'image/svg+xml' }),
  );
  try {
    const img = await loadBrowserImage(objectUrl);
    const canvas = document.createElement('canvas');
    canvas.width = dimensions(doc, format).width;
    canvas.height = dimensions(doc, format).height;
    const ctx = canvas.getContext('2d');
    if (!ctx)
      throw new Error('Image export is unavailable in this browser. Try SVG.');
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error('Image export failed. Try SVG.')),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function fileName(name: string) {
  return (
    name
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}-]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70) || 'irsal-campaign'
  );
}
export async function exportCanvases(
  campaign: Campaign,
  type: 'png' | 'svg',
  ids?: string[],
) {
  const files: Record<string, Uint8Array> = {};
  // Sequential rasterization bounds memory when a design contains large print canvases.
  for (const [index, canvas] of canvasesFor(campaign).entries()) {
    if (ids && !ids.includes(canvas.id)) continue;
    const blob =
      type === 'png'
        ? await exportPng(canvas.document, canvas.format)
        : new Blob([await exportSvg(canvas.document, canvas.format)], {
            type: 'image/svg+xml',
          });
    files[`${index + 1}-${fileName(canvas.name)}-${canvas.format}.${type}`] =
      new Uint8Array(await blob.arrayBuffer());
  }
  if (!Object.keys(files).length) throw Error('Choose at least one design.');
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], {
    type: 'application/zip',
  });
}
export async function exportPack(campaign: Campaign, formats: Format[]) {
  const files: Record<string, Uint8Array> = {};
  for (const f of formats)
    files[`${fileName(campaign.name)}-${f}.png`] = new Uint8Array(
      await (await exportPng(campaign.document, f)).arrayBuffer(),
    );
  files['campaign.irsal.json'] = strToU8(JSON.stringify(campaign, null, 2));
  files['captions.txt'] = strToU8(
    Object.entries(campaign.captions)
      .map(([p, c]) => `${p.toUpperCase()}\n${c}`)
      .join('\n\n----------------\n\n'),
  );
  files['destinations.json'] = strToU8(
    JSON.stringify(campaign.destinations, null, 2),
  );
  files['READ-ME.txt'] = strToU8(
    'Irsal campaign pack\n\nImages are RGB PNG files at the dimensions in their format names. The A4 image is sized for 300 dpi printing; select A4 and fit to page in your print software. This is not a CMYK prepress package. Captions and account destinations are included for manual sharing. Nothing has been published automatically. campaign.irsal.json retains editable source.',
  );
  return new Blob([zipSync(files, { level: 3 }) as BlobPart], {
    type: 'application/zip',
  });
}
