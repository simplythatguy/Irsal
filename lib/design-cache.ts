import { api } from './client.ts';
import type { Campaign } from './document.ts';
import type { ReadCache } from './read-cache.ts';
import { constrainedConnection } from './network-policy.ts';

export const designCacheKey = (id: string) => 'design:' + id;

export async function readDesign(
  cache: ReadCache,
  id: string,
  revision = 0,
  signal?: AbortSignal,
) {
  const key = designCacheKey(id);
  const cached = cache.peek<Campaign>(key);
  if (cached && cached.revision < revision) cache.invalidate(key);
  const fetchDesign = (sharedSignal: AbortSignal) =>
    api<Campaign>('/api/designs/' + encodeURIComponent(id), { signal: sharedSignal });
  let result = await cache.read(key, fetchDesign, false, signal);
  if (result.revision < revision) {
    // A request begun before an index update may still carry an older revision.
    cache.invalidate(key);
    result = await cache.read(key, fetchDesign, false, signal);
    if (result.revision < revision) {
      cache.invalidate(key);
      throw new Error('This design changed. Try opening it again.');
    }
  }
  return result;
}

export function prefetchDesign(cache: ReadCache, id: string, revision = 0) {
  if (id === 'draft' || id === 'example') return;
  // Intent reads never create designs or submit paid work. Errors surface on open.
  void readDesign(cache, id, revision)
    .then((design) => {
      // Reserve scarce bandwidth for the selected poster. Small document
      // reads still prepare navigation; speculative full images can wait.
      if (constrainedConnection()) return;
      const format = design.canvasFormat ?? 'portrait';
      const layers =
        design.document.overrides[format] ?? design.document.layers;
      const poster = layers.find((layer) => layer.type === 'image');
      if (poster?.src) void cache.images.prefetch(poster.src);
    })
    .catch(() => {});
}
