'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useReadCache } from '@/components/studio/read-cache';
import { api } from '@/lib/client';
import { initializeCachedRead } from '@/lib/cached-read-state';

/** Change the read, not the surrounding controls. Refresh keeps known data. */
export function useCachedRead<T>(url: string, enabled = true) {
  const cache = useReadCache();
  const [state, setState] = useState(() =>
    initializeCachedRead<T>(cache, url, enabled),
  );
  let current = state;
  if (state.url !== url || state.enabled !== enabled) {
    current = initializeCachedRead<T>(cache, url, enabled, state);
    setState(current);
  }
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (force = false, signal?: AbortSignal) => {
      if (signal?.aborted) return;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const version = ++generation.current;
      setState((previous) =>
        previous.url === url
          ? { ...previous, busy: true, error: '' }
          : previous,
      );
      try {
        const data =
          (await cache.read<T>(
            url,
            (sharedSignal) => api<T>(url, { signal: sharedSignal }),
            force,
            controller.signal,
          )) ?? null;
        if (version === generation.current && !controller.signal.aborted) {
          setState((previous) =>
            previous.url === url
              ? { ...previous, data, busy: false, error: '' }
              : previous,
          );
        }
      } catch (error) {
        if (version === generation.current && !controller.signal.aborted) {
          setState((previous) =>
            previous.url === url
              ? {
                  ...previous,
                  busy: false,
                  error:
                    error instanceof Error ? error.message : 'Read failed.',
                }
              : previous,
          );
        }
      } finally {
        signal?.removeEventListener('abort', abort);
        if (request.current === controller) request.current = null;
      }
    },
    [cache, url],
  );
  const cancelPending = useCallback(() => {
    request.current?.abort();
    generation.current++;
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const unsubscribe = cache.observe(url, (change) => {
      cancelPending();
      if (change === 'invalidated') {
        const version = generation.current;
        queueMicrotask(() => {
          if (!disposed && generation.current === version) void load(true);
        });
        return;
      }
      const data = change === 'cleared' ? null : (cache.peek<T>(url) ?? null);
      setState((previous) =>
        previous.url === url
          ? { ...previous, data, busy: false, error: '' }
          : previous,
      );
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [cache, url, enabled, load, cancelPending]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!cancelled) void load(false, controller.signal);
    });
    return () => {
      cancelled = true;
      controller.abort();
      cancelPending();
    };
  }, [enabled, load, cancelPending]);
  return { ...current, load };
}
