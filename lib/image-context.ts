import { api } from './client';
import { previewImage } from './export';
import { loadBrowserImage } from './browser-image';
import { dimensions, type DesignCanvas } from './document';
import { posterImageSource } from './image-design';
import { regionBounds, type ImageComment } from './image-comments';

const rasterCache = new WeakMap<
  DesignCanvas['document'],
  Map<string, Promise<HTMLCanvasElement>>
>();
async function posterPixels(canvas: DesignCanvas) {
  let formats = rasterCache.get(canvas.document);
  if (!formats) {
    formats = new Map();
    rasterCache.set(canvas.document, formats);
  }
  let pending = formats.get(canvas.format);
  if (!pending) {
    pending = (async () => {
      const url =
        posterImageSource(canvas.document, canvas.format) ??
        (await previewImage(canvas.document, canvas.format, 1400));
      const image = await loadBrowserImage(url);
      const size = dimensions(canvas.document, canvas.format);
      const pixels = document.createElement('canvas');
      pixels.width = Math.min(1400, size.width);
      pixels.height = Math.round((pixels.width * size.height) / size.width);
      const ctx = pixels.getContext('2d');
      if (!ctx) throw Error('Image selection is unavailable in this browser.');
      const scale = Math.max(
        pixels.width / image.naturalWidth,
        pixels.height / image.naturalHeight,
      );
      ctx.drawImage(
        image,
        (pixels.width - image.naturalWidth * scale) / 2,
        (pixels.height - image.naturalHeight * scale) / 2,
        image.naturalWidth * scale,
        image.naturalHeight * scale,
      );
      return pixels;
    })().catch((error) => {
      formats!.delete(canvas.format);
      throw error;
    });
    formats.set(canvas.format, pending);
  }
  return pending;
}
async function readPosterPixels(canvas: DesignCanvas, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!signal) return posterPixels(canvas);
  // Decoding is shared in the raster cache. Cancel this reader without
  // invalidating another reader's image or waiting to begin further uploads.
  return new Promise<HTMLCanvasElement>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    void posterPixels(canvas)
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener('abort', abort);
      });
  });
}
export async function commentCrop(
  canvas: DesignCanvas,
  comment: ImageComment,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  if (!comment.points?.length) return undefined;
  const source = await readPosterPixels(canvas, signal);
  signal?.throwIfAborted();
  const box = regionBounds(comment.points);
  const crop = document.createElement('canvas');
  crop.width = Math.max(1, Math.round(box.width * source.width));
  crop.height = Math.max(1, Math.round(box.height * source.height));
  const ctx = crop.getContext('2d');
  if (!ctx) throw Error('The selection could not be cropped.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.beginPath();
  comment.points.forEach((point, i) => {
    const x = (point.x - box.x) * source.width,
      y = (point.y - box.y) * source.height;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(source, -box.x * source.width, -box.y * source.height);
  return crop.toDataURL('image/jpeg', 0.9);
}
async function uploadContext(data: string, name: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const blob = await (await fetch(data, { signal })).blob();
  signal?.throwIfAborted();
  const form = new FormData();
  form.set('file', blob, name + '.jpg');
  return (
    await api<{ url: string }>('/api/assets', {
      method: 'POST',
      body: form,
      signal,
    })
  ).url;
}
/** Context is created only on Send; saved drafts contain coordinates, never image payloads. */
export async function prepareImageContext(
  canvas: DesignCanvas,
  comments: ImageComment[],
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const sourceUrl =
    posterImageSource(canvas.document, canvas.format) ??
    (await uploadContext(
      (await readPosterPixels(canvas, signal)).toDataURL('image/jpeg', 0.95),
      'poster-reference',
      signal,
    ));
  signal?.throwIfAborted();
  if (!comments.length) return { sourceUrl, comments: [] };
  const source = await readPosterPixels(canvas, signal);
  signal?.throwIfAborted();
  const guide = document.createElement('canvas');
  guide.width = source.width;
  guide.height = source.height;
  const ctx = guide.getContext('2d');
  if (!ctx) throw Error('The comments could not be prepared.');
  ctx.drawImage(source, 0, 0);
  const radius = source.width * 0.017;
  comments.forEach((comment, index) => {
    if (comment.points) {
      ctx.beginPath();
      comment.points.forEach((point, i) => {
        if (i) ctx.lineTo(point.x * source.width, point.y * source.height);
        else ctx.moveTo(point.x * source.width, point.y * source.height);
      });
      ctx.closePath();
      ctx.fillStyle = '#ff450022';
      ctx.fill();
      ctx.lineWidth = Math.max(2, source.width / 350);
      ctx.strokeStyle = '#ff4500';
      ctx.stroke();
    }
    const x = comment.point.x * source.width,
      y = comment.point.y * source.height;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#111111';
    ctx.font = `600 ${Math.round(radius * 1.25)}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(index + 1), x, y);
  });
  const annotatedUrl = await uploadContext(
    guide.toDataURL('image/jpeg', 0.9),
    'comment-guide',
    signal,
  );
  const prepared: (ImageComment & { cropUrl?: string })[] = [];
  // Sequential crops keep browser memory and upload pressure bounded.
  for (const comment of comments) {
    const crop = await commentCrop(canvas, comment, signal);
    prepared.push({
      ...comment,
      ...(crop
        ? {
            cropUrl: await uploadContext(
              crop,
              'selection-' + (prepared.length + 1),
              signal,
            ),
          }
        : {}),
    });
  }
  signal?.throwIfAborted();
  return { sourceUrl, annotatedUrl, comments: prepared };
}
