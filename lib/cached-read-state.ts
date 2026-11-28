import type { ReadCache } from './read-cache.ts';

export type CachedReadState<T> = {
  url: string;
  enabled: boolean;
  data: T | null;
  busy: boolean;
  error: string;
};

/** A mounted but inactive view must consume reads prepared before activation. */
export function initializeCachedRead<T>(
  cache: ReadCache,
  url: string,
  enabled: boolean,
  previous?: CachedReadState<T>,
): CachedReadState<T> {
  const data =
    cache.peek<T>(url) ?? (previous?.url === url ? previous.data : null);
  return { url, enabled, data, busy: data === null, error: '' };
}
