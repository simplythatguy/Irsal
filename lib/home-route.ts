import { clearLegacyLoadingHints } from './loading-state.ts';

export const STUDIO_HASHES = [
  'events',
  'event',
  'studio',
  'plan',
  'guests',
  'chat',
  'overview',
  'publishing',
  'design',
  'write',
  'publish',
  'campaigns',
  'audience',
  'inbox',
  'accounts',
  'settings',
  'analytics',
] as const;

const studioHashes = new Set<string>(STUDIO_HASHES);

const EVENT_SCREEN_VIEWS: Record<string, string> = {
  poster: 'design',
  share: 'publish',
  guests: 'guests',
  plan: 'plan',
  manage: 'manage',
  invite: 'invite',
  message: 'message',
};

/** The screen word a hash opens, for module preloading and titles; old words keep their meaning. */
export function studioBootView(hash: string) {
  const [page, id, screen] = hash.replace(/^#/, '').split(/[/?]/);
  if (page === 'events') return 'overview';
  if (page === 'event') return id ? (EVENT_SCREEN_VIEWS[screen ?? ''] ?? 'event') : 'overview';
  return ['design', ''].includes(page)
    ? id && !['draft', 'example'].includes(id)
      ? 'editor'
      : 'new'
    : page === 'studio'
      ? 'overview'
      : page === 'analytics' && ['activity', 'calendar'].includes(id)
        ? 'publishing'
        : page === 'write'
          ? 'publish'
          : page;
}

export const STUDIO_ROUTE_BOOT_SCRIPT = `(${clearLegacyLoadingHints.toString()})();try{var h=location.hash.slice(1).split(/[/?]/)[0],q=new URLSearchParams(location.search),r=${JSON.stringify(STUDIO_HASHES)};if(r.includes(h)||q.has('auth_error')||q.get('account')==='closed'){document.documentElement.setAttribute('data-irsal-studio-route','')}}catch(e){}`;

export const SITE_TITLE_DEFAULT = 'Irsal \u00b7 Event workspace';

export function formatPageTitle(pageName?: string) {
  if (!pageName || !pageName.trim()) {
    return SITE_TITLE_DEFAULT;
  }
  return `${pageName.trim()} \u00b7 Irsal`;
}

export function studioDocumentTitle(page: string, campaignName?: string) {
  const titles: Record<string, string> = {
    chat:
      campaignName?.trim() &&
      !['Untitled event', 'Untitled design'].includes(campaignName)
        ? campaignName
        : 'Chat',
    plan: 'Plan',
    guests: 'Guests',
    manage: 'Manage',
    invite: 'Invite',
    message: 'Message',
    overview: 'Events',
    publishing: 'Publishing',
    campaigns: 'Organizations',
    publish: 'Share',
    write: 'Share',
    accounts: 'Connected Accounts',
    inbox: 'Inbox',
    audience: 'Audience',
    settings: 'Settings',
    analytics: 'Monitoring',
  };

  if (page === 'design' || page === 'event') {
    const trimmed = campaignName?.trim();
    if (
      trimmed &&
      !['untitled design', 'untitled event'].includes(trimmed.toLowerCase())
    ) {
      return `${trimmed} \u00b7 Irsal`;
    }
    return (page === 'event' ? 'Event' : 'Poster') + ' \u00b7 Irsal';
  }

  const title = titles[page] ?? 'Studio';
  return `${title} \u00b7 Irsal`;
}

export function isStudioLocation(hash: string, search = '') {
  const params = new URLSearchParams(search);
  return (
    studioHashes.has(hash.replace(/^#/, '').split(/[/?]/)[0]) ||
    params.has('auth_error') ||
    params.get('account') === 'closed'
  );
}

export function studioLoginPath(error?: 'access_denied' | 'sign_in_failed') {
  return error ? '/?auth_error=' + error + '#studio' : '/#studio';
}

const LEGACY_EVENT_PAGES = ['plan', 'guests', 'chat', 'design', 'write', 'publish'];

/** Restore only a current-session Studio destination whose event still exists. */
export function studioResumeHref(
  previous: string | undefined,
  events: readonly { id: string; archived?: boolean | number }[],
  current: { id: string; revision: number },
) {
  const available = (id: string) =>
    events.some((event) => event.id === id && !event.archived) ||
    (id === current.id && current.revision === 0);
  const fallback =
    available(current.id) && current.id !== 'draft'
      ? '#event/' + current.id
      : '#events';
  if (!previous?.startsWith('#')) return fallback;
  const [path, query = ''] = previous.slice(1).split('?');
  const [page, id] = path.split('/');
  if (!studioHashes.has(page) || ['overview', 'studio', 'events'].includes(page))
    return fallback;
  const eventId =
    page === 'event' || LEGACY_EVENT_PAGES.includes(page)
      ? id
      : new URLSearchParams(query).get('event');
  return eventId && eventId !== 'draft' && !available(eventId)
    ? fallback
    : previous;
}
