export const EVENT_SCREENS = ['page', 'poster', 'share', 'guests', 'plan', 'manage', 'invite', 'message'] as const;
export type EventScreen = (typeof EVENT_SCREENS)[number];
export const INBOX_VIEWS = ['messages', 'activity', 'contacts'] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

export type StudioRoute =
  | { kind: 'home'; create: boolean }
  | { kind: 'inbox'; view: InboxView; query: URLSearchParams }
  | { kind: 'settings'; path: string[]; query: URLSearchParams }
  | { kind: 'event'; eventId: string; screen: EventScreen; row: string | null; query: URLSearchParams; chat: boolean };

/** Page words of the redesigned Studio. Every other Studio word is a legacy form. */
export const STUDIO_ROUTE_WORDS = ['events', 'event', 'inbox', 'settings'] as const;

function split(hash: string) {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?');
  return { parts: path.split('/').map((part) => decodeURIComponent(part)), params: new URLSearchParams(query) };
}

/** Parses only the redesigned hash forms; legacy forms return null and go through the redirect. */
export function parseStudioRoute(hash: string): StudioRoute | null {
  const { parts, params } = split(hash);
  const [word, ...rest] = parts;
  if (word === 'events' && !rest.length) return { kind: 'home', create: params.get('create') === '1' };
  if (word === 'inbox' && !rest.length) {
    const view = INBOX_VIEWS.find((value) => value === params.get('view')) ?? 'messages';
    params.delete('view');
    return { kind: 'inbox', view, query: params };
  }
  if (word === 'settings') return { kind: 'settings', path: rest.filter(Boolean), query: params };
  if (word === 'event' && rest[0]) {
    const [eventId, screenWord = 'page', row = null] = rest;
    const screen = EVENT_SCREENS.find((value) => value === screenWord && value !== 'page') ?? (rest.length === 1 ? 'page' : null);
    if (!screen || (row !== null && screen !== 'manage') || rest.length > 3) return null;
    const chat = params.get('chat') === 'open';
    params.delete('chat');
    return { kind: 'event', eventId, screen, row: row || null, query: params, chat };
  }
  return null;
}

function withQuery(path: string, query: URLSearchParams) {
  return '#' + path + (query.size ? '?' + query : '');
}

export function studioRouteHref(route: StudioRoute): string {
  if (route.kind === 'home') return route.create ? '#events?create=1' : '#events';
  if (route.kind === 'inbox') return withQuery('inbox', new URLSearchParams([['view', route.view], ...route.query]));
  if (route.kind === 'settings') return withQuery(['settings', ...route.path.map(encodeURIComponent)].join('/'), route.query);
  const path = ['event', encodeURIComponent(route.eventId), ...(route.screen === 'page' ? [] : [route.screen]), ...(route.row ? [encodeURIComponent(route.row)] : [])].join('/');
  const query = new URLSearchParams(route.query);
  query.delete('chat');
  if (route.chat) query.set('chat', 'open');
  return withQuery(path, query);
}

/** The same screen with the Chat sheet opened or closed. */
export function studioChatHref(hash: string, open: boolean) {
  const route = parseStudioRoute(hash);
  return route?.kind === 'event' ? studioRouteHref({ ...route, chat: open }) : null;
}

/** The saved event a route needs loaded; an unsaved draft uses the literal word `draft`. */
export function studioRouteEventId(hash: string) {
  const route = parseStudioRoute(hash);
  return route?.kind === 'event' && route.eventId !== 'draft' ? route.eventId : '';
}
