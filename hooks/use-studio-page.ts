'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { studioBootView, studioDocumentTitle } from '@/lib/home-route';
import { parseStudioRoute, studioRouteEventId, type StudioRoute } from '@/lib/studio-route';

/** Old page words that components still pass to `onNavigate`; each maps to one new place. */
export type StudioPage =
  | 'plan'
  | 'guests'
  | 'chat'
  | 'overview'
  | 'publishing'
  | 'design'
  | 'write'
  | 'publish'
  | 'campaigns'
  | 'audience'
  | 'inbox'
  | 'accounts'
  | 'settings'
  | 'analytics';

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}
const readHash = () => window.location.hash;

export function useStudioHash() {
  return useSyncExternalStore(subscribe, readHash, () => '');
}

/** The parsed redesigned route; null while a legacy hash waits for its redirect. */
export function useStudioRoute(): StudioRoute | null {
  const hash = useStudioHash();
  return useMemo(() => parseStudioRoute(hash), [hash]);
}

export function useCampaignRouteId() {
  return useSyncExternalStore(
    subscribe,
    () => {
      const id = studioRouteEventId(window.location.hash);
      if (id) return id;
      const [path, query = ''] = window.location.hash.slice(1).split('?');
      const [page, legacyId = ''] = path.split('/');
      if (['plan', 'guests', 'chat', 'design', 'write', 'publish'].includes(page))
        return legacyId === 'draft' || legacyId === 'example' ? '' : legacyId;
      if (['analytics', 'inbox', 'audience'].includes(page)) {
        const eventId = new URLSearchParams(query).get('event') ?? '';
        return /^[a-f0-9-]{36}$/i.test(eventId) ? eventId : '';
      }
      return '';
    },
    () => '',
  );
}

/** Opens a page word's new place for the current or given event. */
export function navigateStudio(page: StudioPage, campaignId?: string) {
  const route = parseStudioRoute(window.location.hash);
  const id =
    campaignId ?? (route?.kind === 'event' ? route.eventId : '');
  const event = id && id !== 'example' ? '#event/' + encodeURIComponent(id) : '';
  const eventHref: Partial<Record<StudioPage, string>> = {
    plan: event,
    chat: event && event + '?chat=open',
    design: event && event + '/poster',
    write: event && event + '/share',
    publish: event && event + '/share',
    guests: event && event + '/guests',
    analytics: event && event + '/manage/posts',
  };
  const placeHref: Record<StudioPage, string> = {
    overview: '#events',
    plan: '#events',
    chat: '#events?create=1',
    design: '#events?create=1',
    write: '#events',
    publish: '#events',
    guests: '#events',
    analytics: '#inbox?view=activity',
    inbox: '#inbox?view=messages',
    audience: '#inbox?view=contacts',
    publishing: '#inbox?view=activity',
    accounts: '#settings/accounts',
    campaigns: campaignId ? '#settings/organizations/' + encodeURIComponent(campaignId) : '#settings/organizations',
    settings: '#settings',
  };
  window.location.hash = eventHref[page] || placeHref[page];
}

export function useLibraryCampaignId() {
  const route = useStudioRoute();
  return route?.kind === 'settings' && route.path[0] === 'organizations'
    ? (route.path[1] ?? '')
    : '';
}

export function useStudioDocumentTitle(campaignName?: string) {
  const hash = useStudioHash();
  const page = studioBootView(hash);
  useEffect(() => {
    document.title = studioDocumentTitle(page, campaignName);
  }, [page, campaignName]);
}

/** Guests opens List or Scan; every other old Guests subview now lives in Manage. */
export function useGuestsRouteView() {
  const route = useStudioRoute();
  if (route?.kind === 'event' && route.screen === 'guests')
    return route.query.get('mode') === 'scan' ? 'check-in' : 'guests';
  if (route?.kind === 'event' && route.screen === 'manage') {
    const row = route.row ?? '';
    if (row === 'orders') return 'orders';
    if (row === 'tickets') return route.query.get('section') === 'registration' ? 'form' : 'tickets';
    if (row === 'questions' || row === 'page') return 'form';
    if (row === 'reports') return 'reports';
  }
  return undefined;
}
