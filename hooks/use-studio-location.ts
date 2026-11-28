'use client';
import { useSyncExternalStore } from 'react';
import { legacyStudioHash } from '@/lib/studio-navigation';

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
/**
 * Detail, filter and account context travels with Back/Forward and deep links. Screens mounted
 * from the redesigned routes still read their subview in the old hash form until their
 * workstream passes it as props; their old-form writes go through the legacy redirect.
 */
export function useStudioLocation() {
  const hash = legacyStudioHash(
    useSyncExternalStore(subscribe, () => window.location.hash, () => ''),
  );
  const [path, query = ''] = hash.slice(1).split('?');
  return {
    hash,
    view: path.split('/')[1] ?? '',
    params: new URLSearchParams(query),
    query: Object.fromEntries(new URLSearchParams(query)),
  };
}

export function studioHref(
  page: string,
  view = '',
  params: Record<string, string> = {},
) {
  const query = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value),
  );
  return (
    '#' +
    page +
    (view ? '/' + encodeURIComponent(view) : '') +
    (query.size ? '?' + query : '')
  );
}

export function openStudioView(
  page: string,
  view = '',
  params: Record<string, string> = {},
) {
  window.location.hash = studioHref(page, view, params);
}

export function openStudioHash(hash: string) {
  window.location.hash = hash;
}
