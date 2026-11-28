'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import {
  analyticsQuery,
  analyticsRange,
  type AnalyticsPage,
} from '@/lib/analytics-cache';
import type {
  SocialDelivery,
  SocialAccountsResponse,
} from '@/lib/social-contract';
import type { InboxList } from '@/lib/social-inbox-contract';
import { useReadCache } from './read-cache';
import type { ReadCache } from '@/lib/read-cache';

export type DeliveryPage = {
  deliveries: SocialDelivery[];
  nextCursor: string | null;
};
export function useOverviewRead<T>(
  key: string,
  read?: (cache: ReadCache, force: boolean, signal: AbortSignal) => Promise<T>,
) {
  const cache = useReadCache();
  const [data, setData] = useState<T | undefined>(() => cache.peek(key));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(!data);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (force = false) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const version = ++generation.current;
      setBusy(true);
      try {
        const result = await cache.read(
          key,
          (sharedSignal) =>
            read
              ? read(cache, force, sharedSignal)
              : api<T>(key, { signal: sharedSignal }),
          force,
          controller.signal,
        );
        if (version !== generation.current) return;
        setData(result);
        setError('');
      } catch (e) {
        if (version === generation.current) setError((e as Error).message);
      } finally {
        if (version === generation.current) setBusy(false);
        if (request.current === controller) request.current = null;
      }
    },
    [cache, key, read],
  );
  const invalidate = useCallback(() => {
    generation.current++;
    request.current?.abort();
  }, []);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    const refresh = () => {
      if (document.visibilityState === 'visible') void load(true);
    };
    const timer = window.setInterval(refresh, 60000);
    const stopObserving = cache.observe(key, (change) => {
      if (change === 'invalidated') void load(true);
    });
    window.addEventListener('online', refresh);
    return () => {
      cancelled = true;
      invalidate();
      stopObserving();
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
    };
  }, [load, invalidate, cache, key]);
  return { data, error, busy, refresh: () => void load(true) };
}

export function useOverview() {
  const attention = useOverviewRead<DeliveryPage>(
    '/api/publish?filter=attention&limit=5',
  );
  const upcoming = useOverviewRead<DeliveryPage>(
    '/api/publish?filter=scheduled&limit=5',
  );
  const connections = useOverviewRead<SocialAccountsResponse>('/api/accounts');
  const inbox = useOverviewRead('overview:inbox', readOverviewInbox);
  const [range] = useState(() => analyticsRange(30));
  const performance = useOverviewRead<AnalyticsPage>(analyticsQuery(range));
  return { attention, upcoming, connections, inbox, performance };
}

async function readOverviewInbox(
  cache: ReadCache,
  force: boolean,
  signal: AbortSignal,
): Promise<InboxList & { partial: boolean }> {
  const first = await cache.read(
    '/api/social/inbox',
    (sharedSignal) =>
      api<InboxList>('/api/social/inbox', { signal: sharedSignal }),
    force,
    signal,
  );
  const others = first.accounts.slice(1, 8);
  const results = await Promise.allSettled(
    others.map((a) => {
      const url =
        '/api/social/inbox?' +
        new URLSearchParams({ status: 'active', account: a.id });
      return cache.read(
        url,
        (sharedSignal) => api<InboxList>(url, { signal: sharedSignal }),
        force,
        signal,
      );
    }),
  );
  const pages = [
    first,
    ...results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  ];
  const failed = results.filter((r) => r.status === 'rejected').length;
  return {
    ...first,
    conversations: pages
      .flatMap((p) => p.conversations)
      .sort(
        (a, b) =>
          (b.unread ?? 0) - (a.unread ?? 0) ||
          (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
      ),
    warnings: [
      ...new Set([
        ...pages.flatMap((p) => p.warnings),
        ...(failed
          ? ['Some accounts could not refresh. Open Inbox to try again.']
          : []),
      ]),
    ],
    partial:
      !!failed ||
      first.accounts.length > 8 ||
      pages.some((p) => !!p.nextCursor),
  };
}

export function prefetchOverviewInbox(cache: ReadCache) {
  return cache.read('overview:inbox', (signal) =>
    readOverviewInbox(cache, false, signal),
  );
}
