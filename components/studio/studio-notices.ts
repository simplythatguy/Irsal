'use client';
import { useCallback, useEffect, useState } from 'react';
import { useReadCache } from './read-cache';

export type StudioNotice = {
  id: string;
  text: string;
  kind: 'success' | 'error' | 'info';
  at: string;
  href?: string;
};
export function announceStudio(
  text: string,
  kind: StudioNotice['kind'] = 'info',
  href?: string,
) {
  window.dispatchEvent(
    new CustomEvent('irsal:notice', {
      detail: {
        id: crypto.randomUUID(),
        text,
        kind,
        at: new Date().toISOString(),
        href,
      } satisfies StudioNotice,
    }),
  );
}
export function useStudioNotices() {
  const cache = useReadCache();
  const [notices, setNotices] = useState<StudioNotice[]>(
    () => cache.peekState<StudioNotice[]>('notices') ?? [],
  );
  const [readAt, setReadAt] = useState(
    () => cache.peekState<string>('notices-read') ?? '',
  );
  useEffect(() => {
    const receive = (event: Event) => {
      const notice = (event as CustomEvent<StudioNotice>).detail;
      setNotices((previous) => {
        const next = [notice, ...previous].slice(0, 80);
        cache.rememberState('notices', next);
        return next;
      });
    };
    window.addEventListener('irsal:notice', receive);
    return () => window.removeEventListener('irsal:notice', receive);
  }, [cache]);
  // Stable, so an effect that marks notices read runs once per opening, not on every render.
  const markRead = useCallback(() => {
    const value = new Date().toISOString();
    setReadAt(value);
    cache.rememberState('notices-read', value);
  }, [cache]);
  return {
    notices,
    unread: notices.filter((notice) => notice.at > readAt).length,
    dismiss: (id: string) => {
      setNotices((previous) => {
        const next = previous.filter((notice) => notice.id !== id);
        cache.rememberState('notices', next);
        return next;
      });
    },
    clear: () => {
      setNotices([]);
      cache.rememberState('notices', []);
    },
    markRead,
  };
}
