import type { PosterDocument } from './document';
import { loadBrowserImage } from './browser-image';

type ImageSize = { width: number; height: number };
const sizes = new Map<string, ImageSize>();
const pending = new Map<string, Promise<ImageSize>>();

export function imageSize(src?: string) {
  return src ? sizes.get(src) : undefined;
}

export function loadImageSize(src: string): Promise<ImageSize> {
  if (!pending.has(src))
    pending.set(
      src,
      (async () => {
        const image = await loadBrowserImage(src);
        const size = { width: image.naturalWidth, height: image.naturalHeight };
        sizes.set(src, size);
        return size;
      })().catch((error) => {
        pending.delete(src);
        throw error;
      }),
    );
  return pending.get(src)!;
}

export async function loadPosterImages(doc: PosterDocument) {
  const layers = [
    ...doc.layers,
    ...Object.values(doc.overrides).flatMap((v) => v ?? []),
  ];
  await Promise.all(
    [...new Set(layers.flatMap((l) => (l.src ? [l.src] : [])))].map(
      loadImageSize,
    ),
  );
}
