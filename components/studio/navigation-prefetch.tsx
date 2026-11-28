'use client';
import { useEffect } from 'react';
import { studioBootView } from '@/lib/home-route';
import { legacyStudioHash } from '@/lib/studio-navigation';
import { parseStudioRoute } from '@/lib/studio-route';
import { preloadEventScreen } from './event-screens';
import type { WorkspaceIndex } from '@/lib/workspace';
import type { ReadCache } from '@/lib/read-cache';
import {
  isStudioPrefetchRead,
  prefetchStudioChoices,
  prefetchStudioReads,
} from '@/lib/studio-prefetch';
import { useReadCache } from './read-cache';
import {
  loadPlan,
  loadChat,
  loadGuests,
  loadAccounts,
  loadAnalytics,
  loadAudience,
  loadInbox,
  loadPublish,
  loadSettings,
  loadEventOrders,
  loadEventTicketing,
  loadEventFinance,
  loadOverlays,
  loadEventDetails,
  loadOrganizationManager,
  loadLocationLibrary,
  loadCarouselGroups,
} from './screen-modules';

const modules: Record<string, () => Promise<unknown>> = {
  plan: loadPlan,
  chat: loadChat,
  guests: loadGuests,
  campaigns: loadSettings,
  analytics: loadAnalytics,
  publish: loadPublish,
  write: loadPublish,
  accounts: loadAccounts,
  settings: loadSettings,
  audience: loadAudience,
  inbox: loadInbox,
};

/** Shared by hover/focus and voice navigation; speculative work is GET-only. */
export async function prefetchStudioDestination(cache: ReadCache, target: string, signal?: AbortSignal) {
  if (!target.startsWith('#')) return;
  const route = parseStudioRoute(target);
  const href = legacyStudioHash(target);
  if (signal?.aborted) return;
  const page = studioBootView(href);
  const [path, query = ''] = href.slice(1).split('?');
  const [routePage, detail = ''] = path.split('/');
  const params = new URLSearchParams(query);
  const view = params.get('view');
  const preparations: Promise<unknown>[] = [prefetchStudioReads(cache, href, signal)];
  const mainModule = modules[page];
  if (mainModule) preparations.push(mainModule());
  if (route?.kind === 'event') preparations.push(preloadEventScreen(route.screen, route.row));
  const panel = params.get('panel');
  if (panel === 'history' || panel === 'size') preparations.push(loadOverlays());
  if (panel === 'event-details') preparations.push(loadEventDetails());
  if (panel === 'organization') preparations.push(loadOrganizationManager());
  if (panel === 'places') preparations.push(loadLocationLibrary());
  if (panel === 'carousel-groups') preparations.push(loadCarouselGroups());
  if (routePage === 'guests') {
    if (view === 'orders') preparations.push(loadEventOrders());
    if (view && ['tickets', 'form', 'check-in', 'reports'].includes(view)) preparations.push(loadEventTicketing());
    if (view === 'reports' && (params.get('section') === 'payments' || !params.has('section') && cache.peekState<string>('event-report-view:' + detail) === 'payments')) preparations.push(loadEventFinance());
  }
  if (routePage === 'analytics' && detail === 'inbox') preparations.push(loadInbox());
  if (routePage === 'analytics' && detail === 'contacts') preparations.push(loadAudience());
  if (page === 'chat') {
    const eventId = href.slice(1).split(/[/?]/)[1];
    if (eventId) {
      const revision =
        cache
          .peek<WorkspaceIndex>('/api/workspace')
          ?.designs.find((event) => event.id === eventId)?.revision ?? 0;
      preparations.push(import('@/lib/event-conversation-client')
        .then((module) =>
          module.readEventConversationPage(cache, eventId, revision, null, false, signal),
        )
      );
    }
  }
  if (page === 'overview' || page === 'studio')
    preparations.push(import('./use-overview')
      .then((m) => m.prefetchOverviewInbox(cache))
    );
  await Promise.allSettled(preparations);
}

/** Covers anchors, cards, menus and annotated navigation buttons, including portals. */
export function StudioNavigationPrefetch() {
  const cache = useReadCache();
  useEffect(() => {
    const prepare = (event: Event) => {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(
              'a[href^="#"],[data-prefetch-href],[data-prefetch-read],[data-prefetch-reads]',
            )
          : null;
      if (!target || target.matches(':disabled,[aria-disabled="true"]')) return;
      if (
        event instanceof PointerEvent &&
        event.relatedTarget instanceof Node &&
        target.contains(event.relatedTarget)
      )
        return;
      const href =
        (target.dataset.prefetchResume &&
          cache.peekState<string>(
            'studio-route:' + target.dataset.prefetchResume,
          )) ||
        target.dataset.prefetchHref ||
        target.getAttribute('href');
      if (href) void prefetchStudioDestination(cache, href);
      // Additional detail reads use the same cache keys as the receiving view.
      const url = target.dataset.prefetchRead;
      if (url && isStudioPrefetchRead(url))
        void cache
          .read(target.dataset.prefetchKey ?? url, async (sharedSignal) => {
            const response = await fetch(url, { signal: sharedSignal });
            if (!response.ok) throw Error('This content could not be prepared');
            return response.json();
          })
          .catch(() => {});
      if (target.dataset.prefetchReads)
        try {
          void prefetchStudioChoices(
            cache,
            JSON.parse(target.dataset.prefetchReads),
          );
        } catch {
          /* Optional intent metadata must never interrupt the control. */
        }
    };
    document.addEventListener('pointerover', prepare, true);
    document.addEventListener('focusin', prepare, true);
    document.addEventListener('pointerdown', prepare, true);
    return () => {
      document.removeEventListener('pointerover', prepare, true);
      document.removeEventListener('focusin', prepare, true);
      document.removeEventListener('pointerdown', prepare, true);
    };
  }, [cache]);
  return null;
}
