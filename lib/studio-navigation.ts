import { z } from 'zod';
import { STUDIO_ROUTE_WORDS, parseStudioRoute, studioRouteHref, type StudioRoute } from './studio-route.ts';

export const STUDIO_NAVIGATION_DESTINATIONS = [
  'overview',
  'plan.overview', 'plan.checklist', 'plan.run-of-show', 'plan.budget', 'plan.notes',
  'chat', 'canvas', 'canvas.history', 'canvas.size', 'canvas.groups',
  'share', 'share.accounts', 'share.types', 'share.review', 'share.activity',
  'guests.list', 'guests.orders', 'guests.tickets', 'guests.form',
  'guests.form.questions', 'guests.form.page', 'guests.form.registration',
  'guests.check-in', 'guests.reports', 'guests.reports.attendance', 'guests.reports.payments',
  'guests.email', 'guests.readiness', 'guests.hub', 'guests.sessions',
  'monitoring.posts', 'monitoring.inbox', 'monitoring.contacts',
  'settings.account', 'settings.appearance', 'settings.keybinds', 'settings.archived',
  'event.details', 'event.branding', 'event.accounts',
  'organization.branding', 'organization.teams', 'organization.accounts', 'organization.public', 'organization.payments',
  'library.places', 'accounts', 'organizations', 'publishing.activity', 'publishing.calendar',
  'manage', 'invite', 'message', 'manage.discounts', 'manage.series',
] as const;
export const studioNavigationDestinationSchema = z.enum(STUDIO_NAVIGATION_DESTINATIONS);
export type StudioNavigationDestination = z.infer<typeof studioNavigationDestinationSchema>;
export const studioNavigationCommandSchema = z.object({ destination: studioNavigationDestinationSchema }).strict();
export const PLAN_VIEWS = {
  checklist: 'Checklist', 'run-of-show': 'Run of show', budget: 'Budget', notes: 'Notes',
} as const;
export const studioPlanViewSchema = z.enum(['checklist', 'run-of-show', 'budget', 'notes']);
export const studioRegistrationSectionSchema = z.enum(['questions', 'page', 'settings']);
export const studioReportSectionSchema = z.enum(['attendance', 'payments']);
export const studioEventDetailsSectionSchema = z.enum(['details', 'branding', 'accounts']);
export const studioOrganizationSectionSchema = z.enum(['brand', 'teams', 'accounts', 'public', 'payments']);
export const studioGuestPanelSchema = z.enum(['email', 'readiness', 'hub', 'sessions']);
type NavigationPage = 'overview' | 'plan' | 'chat' | 'design' | 'publish' | 'guests' | 'analytics' | 'settings' | 'accounts' | 'campaigns' | 'publishing';
type NavigationPanel = 'event-details' | 'organization' | 'places' | 'history' | 'size' | 'carousel-groups' | 'guest-tools';
/** The hash a destination had before the redesign; only the legacy parser and redirect read it. */
type LegacyHash = { page: NavigationPage; view: string; section: string; panel: '' | NavigationPanel; step: string };
const screen = (page: NavigationPage, view = '', section = '', step = ''): LegacyHash => ({ page, view, section, step, panel: '' });
const panel = (page: NavigationPage, view: string, panel: NavigationPanel, section = ''): LegacyHash => ({ ...screen(page, view, section), panel });
type NavigationEntry = {
  label: string;
  /** New hash; `:id`, `:org` and `:team` come from the event, organization and team in context. */
  href: string;
  legacy?: LegacyHash;
  /** A merged destination resolves to the key that owns its place, label and aliases. */
  canonical?: StudioNavigationDestination;
};
const entry = (label: string, href: string, legacy?: LegacyHash, canonical?: StudioNavigationDestination): NavigationEntry => ({ label, href, ...(legacy ? { legacy } : {}), ...(canonical ? { canonical } : {}) });

export const STUDIO_NAVIGATION = {
  overview: entry('Home', '#events', screen('overview')),
  'plan.overview': entry('Event page', '#event/:id', screen('plan', 'overview')),
  'plan.checklist': entry('Plan > Checklist', '#event/:id/plan?view=checklist', screen('plan', 'checklist')),
  'plan.run-of-show': entry('Plan > Run of show', '#event/:id/plan?view=run-of-show', screen('plan', 'run-of-show')),
  'plan.budget': entry('Plan > Budget', '#event/:id/plan?view=budget', screen('plan', 'budget')),
  'plan.notes': entry('Plan > Notes', '#event/:id/plan?view=notes', screen('plan', 'notes')),
  chat: entry('Chat', '#event/:id?chat=open', screen('chat')),
  canvas: entry('Poster', '#event/:id/poster', screen('design')),
  'canvas.history': entry('Poster > Version history', '#event/:id/poster?panel=history', panel('design', '', 'history')),
  'canvas.size': entry('Poster > Additional size', '#event/:id/poster?panel=size', panel('design', '', 'size')),
  'canvas.groups': entry('Poster > Carousel groups', '#event/:id/poster?panel=groups', panel('design', '', 'carousel-groups')),
  share: entry('Share', '#event/:id/share', screen('publish')),
  'share.accounts': entry('Share > Accounts', '#event/:id/share?step=0', screen('publish', 'compose', '', '0')),
  'share.types': entry('Share > Post types', '#event/:id/share?step=1', screen('publish', 'compose', '', '1')),
  'share.review': entry('Share > Review', '#event/:id/share?step=2', screen('publish', 'compose', '', '2')),
  'share.activity': entry('Manage > Posts', '#event/:id/manage/posts', screen('publish', 'activity'), 'monitoring.posts'),
  'guests.list': entry('Guests > List', '#event/:id/guests', screen('guests', 'guests')),
  'guests.orders': entry('Manage > Orders', '#event/:id/manage/orders', screen('guests', 'orders')),
  'guests.tickets': entry('Manage > Tickets', '#event/:id/manage/tickets', screen('guests', 'tickets')),
  'guests.form': entry('Manage > Page', '#event/:id/manage/page', screen('guests', 'form'), 'guests.form.page'),
  'guests.form.questions': entry('Manage > Questions', '#event/:id/manage/questions', screen('guests', 'form', 'questions')),
  'guests.form.page': entry('Manage > Page', '#event/:id/manage/page', screen('guests', 'form', 'page')),
  'guests.form.registration': entry('Manage > Tickets > Registration', '#event/:id/manage/tickets?section=registration', screen('guests', 'form', 'settings')),
  'guests.check-in': entry('Guests > Scan', '#event/:id/guests?mode=scan', screen('guests', 'check-in')),
  'guests.reports': entry('Manage > Reports', '#event/:id/manage/reports', screen('guests', 'reports')),
  'guests.reports.attendance': entry('Manage > Reports > Attendance', '#event/:id/manage/reports?section=attendance', screen('guests', 'reports', 'attendance')),
  'guests.reports.payments': entry('Manage > Reports > Ticket payments', '#event/:id/manage/reports?section=payments', screen('guests', 'reports', 'payments')),
  'guests.email': entry('Manage > Emails', '#event/:id/manage/emails', panel('guests', 'guests', 'guest-tools', 'email')),
  'guests.readiness': entry('Guests > Scan > Readiness', '#event/:id/guests?mode=scan&panel=readiness', panel('guests', 'guests', 'guest-tools', 'readiness')),
  'guests.hub': entry('Manage > Attendee hub', '#event/:id/manage/hub', panel('guests', 'guests', 'guest-tools', 'hub')),
  'guests.sessions': entry('Manage > Sessions', '#event/:id/manage/sessions', panel('guests', 'guests', 'guest-tools', 'sessions')),
  'monitoring.posts': entry('Manage > Posts', '#event/:id/manage/posts', screen('analytics', 'posts')),
  'monitoring.inbox': entry('Inbox > Messages', '#inbox?view=messages', screen('analytics', 'inbox')),
  'monitoring.contacts': entry('Inbox > Contacts', '#inbox?view=contacts', screen('analytics', 'contacts')),
  'settings.account': entry('Settings > Account', '#settings/account', screen('settings', 'account')),
  'settings.appearance': entry('Settings > Appearance', '#settings/appearance', screen('settings', 'appearance')),
  'settings.keybinds': entry('Settings > Keybinds', '#settings/keybinds', screen('settings', 'keybinds')),
  'settings.archived': entry('Settings > Archived', '#settings/archived', screen('settings', 'archived')),
  'event.details': entry('Manage > Details', '#event/:id/manage/details', panel('plan', 'overview', 'event-details', 'details')),
  'event.branding': entry('Manage > Branding', '#event/:id/manage/branding', panel('plan', 'overview', 'event-details', 'branding')),
  'event.accounts': entry('Manage > Share accounts', '#event/:id/manage/share-accounts', panel('plan', 'overview', 'event-details', 'accounts')),
  'organization.branding': entry('Settings > Organizations > Brand', '#settings/organizations/:org/brand', panel('plan', 'overview', 'organization', 'brand')),
  'organization.teams': entry('Settings > Organizations > Teams', '#settings/organizations/:org/teams', panel('plan', 'overview', 'organization', 'teams')),
  'organization.accounts': entry('Settings > Organizations > Default accounts', '#settings/organizations/:org/accounts', panel('plan', 'overview', 'organization', 'accounts')),
  'organization.public': entry('Settings > Organizations > Public page', '#settings/organizations/:org/public', panel('plan', 'overview', 'organization', 'public')),
  'organization.payments': entry('Settings > Organizations > Payments', '#settings/organizations/:org/payments', panel('plan', 'overview', 'organization', 'payments')),
  'library.places': entry('Settings > Organizations > Saved places', '#settings/organizations/:org/places?team=:team', panel('plan', 'overview', 'places')),
  accounts: entry('Settings > Accounts', '#settings/accounts', screen('accounts')),
  organizations: entry('Settings > Organizations', '#settings/organizations', screen('campaigns')),
  'publishing.activity': entry('Inbox > Activity', '#inbox?view=activity', screen('publishing', 'activity')),
  'publishing.calendar': entry('Inbox > Activity > Calendar', '#inbox?view=activity&layout=calendar', screen('publishing', 'calendar')),
  manage: entry('Manage', '#event/:id/manage'),
  invite: entry('Invite', '#event/:id/invite'),
  message: entry('Message', '#event/:id/message'),
  'manage.discounts': entry('Manage > Discounts', '#event/:id/manage/discounts'),
  'manage.series': entry('Manage > Repeat dates', '#event/:id/manage/series'),
} satisfies Record<StudioNavigationDestination, NavigationEntry>;

/** Keys that own a place; merged keys resolve here for aliases, the classifier and applied navigation. */
export const CANONICAL_STUDIO_NAVIGATION = STUDIO_NAVIGATION_DESTINATIONS.filter((destination) => !('canonical' in STUDIO_NAVIGATION[destination]));
export function canonicalStudioDestination(destination: StudioNavigationDestination): StudioNavigationDestination {
  const target: NavigationEntry = STUDIO_NAVIGATION[destination];
  return target.canonical ?? destination;
}
export const STUDIO_NAVIGATION_LABELS = Object.fromEntries(CANONICAL_STUDIO_NAVIGATION.map((destination) => [destination, STUDIO_NAVIGATION[destination].label]));

export const studioVoiceNavigationInputSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  currentDestination: studioNavigationDestinationSchema.nullable(),
}).strict();
export const studioVoiceNavigationDecisionSchema = z.object({
  destination: z.enum([...STUDIO_NAVIGATION_DESTINATIONS, 'none']),
}).strict();
export type StudioVoiceNavigationDecision = z.infer<typeof studioVoiceNavigationDecisionSchema>;

export type StudioNavigationContext = { eventId?: string | null; organizationId?: string | null; teamId?: string | null };

/** Fills a destination's hash; null when it needs an event or organization the context lacks. */
function fillStudioHref(destination: StudioNavigationDestination, context: StudioNavigationContext) {
  const template = STUDIO_NAVIGATION[destination].href;
  if (template.includes(':id') && !context.eventId) return null;
  if (template.includes(':org') && !context.organizationId) return null;
  const [path, query = ''] = template.split('?');
  const params = new URLSearchParams(query);
  if (params.get('team') === ':team') {
    if (context.teamId) params.set('team', context.teamId);
    else params.delete('team');
  }
  const filled = path.replace(':id', encodeURIComponent(context.eventId ?? '')).replace(':org', encodeURIComponent(context.organizationId ?? ''));
  return filled + (params.size ? '?' + params : '');
}

export function studioNavigationHref(destination: StudioNavigationDestination, context: StudioNavigationContext) {
  return fillStudioHref(destination, context) ??
    (destination === 'monitoring.posts' || destination === 'share.activity' ? '#inbox?view=activity' : STUDIO_NAVIGATION[destination].href.startsWith('#settings') ? '#settings/organizations' : '#events');
}

export function studioPlanRouteView(hash: string) {
  const route = parseStudioRoute(hash);
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  if (route?.kind !== 'event' ? path.split('/')[0] !== 'plan' : route.screen !== 'plan') return undefined;
  const parsed = studioPlanViewSchema.safeParse(new URLSearchParams(query).get('view'));
  return parsed.success ? parsed.data : undefined;
}

/**
 * The current hash with its routed panel opened at another section. A redesigned hash stays
 * redesigned: writing the old form would briefly route away and unmount the open panel.
 */
export function studioNavigationSectionHref(hash: string, section: string) {
  const [path, query = ''] = hash.split('?');
  const route = parseStudioRoute(hash);
  const panel = route && (STUDIO_NAVIGATION[routeNavigation(route)] as NavigationEntry).legacy?.panel;
  const destination = panel && STUDIO_NAVIGATION_DESTINATIONS.find((key) => {
    const legacy = (STUDIO_NAVIGATION[key] as NavigationEntry).legacy;
    return legacy?.panel === panel && legacy.section === section;
  });
  const href = route && destination && fillStudioHref(destination, {
    eventId: route.kind === 'event' ? route.eventId : null,
    organizationId: route.kind === 'settings' ? route.path[1] : null,
  });
  if (href) {
    const [targetPath, targetQuery = ''] = href.split('?');
    const merged = new URLSearchParams(targetQuery);
    for (const [key, value] of new URLSearchParams(query)) if (!merged.has(key)) merged.append(key, value);
    return targetPath + (merged.size ? '?' + merged : '');
  }
  const params = new URLSearchParams(query);
  params.set('section', section);
  return path + '?' + params;
}

export function studioNavigationWithoutPanel(hash: string) {
  const [path, query = ''] = hash.split('?');
  const params = new URLSearchParams(query);
  if (!params.has('panel')) return hash;
  params.delete('panel');
  params.delete('section');
  return path + (params.size ? '?' + params : '');
}

const LEGACY_EVENT_PAGES = ['plan', 'guests', 'chat', 'design', 'write', 'publish'];

/** The destination an old page-word hash names. This is the only reader of old page words. */
function legacyNavigationFromHash(hash: string): StudioNavigationDestination | null {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const [page, detail = ''] = path.split('/');
  const params = new URLSearchParams(query);
  const view = params.get('view') ?? '';
  const explicit = STUDIO_NAVIGATION_DESTINATIONS.find(destination => {
    const legacy = (STUDIO_NAVIGATION[destination] as NavigationEntry).legacy;
    return !!legacy && legacy.page === page && legacy.view === (['plan', 'guests', 'publish'].includes(page) ? view : ['chat', 'design', 'overview', 'accounts', 'campaigns'].includes(page) ? '' : detail) &&
      legacy.section === (params.get('section') ?? '') && legacy.panel === (params.get('panel') ?? '') && legacy.step === (params.get('step') ?? '');
  });
  if (explicit) return explicit;
  if (page === 'settings' && detail === 'preferences') return 'settings.appearance';
  if (page === 'analytics' && ['activity', 'calendar'].includes(detail)) return detail === 'calendar' ? 'publishing.calendar' : 'publishing.activity';
  const legacy = ({ studio: 'overview', overview: 'overview', plan: 'plan.overview', guests: 'guests.list', chat: 'chat', design: 'canvas', write: 'share', publish: 'share', analytics: 'monitoring.posts', inbox: 'monitoring.inbox', audience: 'monitoring.contacts', settings: 'settings.account', accounts: 'accounts', campaigns: 'organizations', publishing: 'publishing.activity' } satisfies Record<string, StudioNavigationDestination>)[page];
  const parsed = studioNavigationDestinationSchema.safeParse(legacy);
  return parsed.success ? parsed.data : null;
}

const ROUTE_STRUCTURE = ['view', 'panel', 'section', 'step', 'mode', 'layout', 'team'];

const segmentsMatch = (template: string, path: string) => {
  const expected = template.split('/');
  const actual = path.split('/');
  return expected.length === actual.length && expected.every((part, index) => part === ':id' || part === ':org' ? !!actual[index] : part === actual[index]);
};

/** The destination a redesigned hash opens, matched against the registry's own hashes. */
function routeNavigation(route: StudioRoute): StudioNavigationDestination {
  if (route.kind === 'event' && route.chat && route.screen === 'page') return 'chat';
  const [routePath, routeQuery = ''] = studioRouteHref(route.kind === 'event' ? { ...route, chat: false } : route).split('?');
  const routeParams = new URLSearchParams(routeQuery);
  const exact = CANONICAL_STUDIO_NAVIGATION.find((destination) => {
    const [path, query = ''] = STUDIO_NAVIGATION[destination].href.split('?');
    const params = new URLSearchParams(query);
    return destination !== 'chat' && segmentsMatch(path, routePath) &&
      ROUTE_STRUCTURE.every((key) => key === 'team' || (params.get(key) ?? '') === (routeParams.get(key) ?? ''));
  });
  if (exact) return exact;
  if (route.kind === 'settings') return route.path[0] === 'organizations' ? 'organizations' : 'settings.account';
  if (route.kind === 'event') return ({ page: 'plan.overview', poster: 'canvas', share: 'share', guests: 'guests.list', plan: 'plan.checklist', manage: 'manage', invite: 'invite', message: 'message' } as const)[route.screen];
  if (route.kind === 'home') return 'overview';
  return route.view === 'activity' ? 'publishing.activity' : route.view === 'contacts' ? 'monitoring.contacts' : 'monitoring.inbox';
}

export function studioNavigationFromHash(hash: string): StudioNavigationDestination | null {
  const route = parseStudioRoute(hash);
  return route ? routeNavigation(route) : legacyNavigationFromHash(hash);
}

/** Query values an old hash carries into its new place; structural words are rebuilt from the registry. */
function carriedLegacyQuery(hash: string, destination: StudioNavigationDestination) {
  const params = new URLSearchParams(hash.split('?')[1] ?? '');
  const legacy = (STUDIO_NAVIGATION[destination] as NavigationEntry).legacy;
  for (const key of ['view', 'panel', 'step', 'event', 'create']) params.delete(key);
  if (legacy?.section || legacy?.panel) params.delete('section');
  return params;
}

/**
 * The redesigned hash for an old Studio hash, or null when the hash is already current, is not a
 * Studio hash, or names an organization the context does not know yet (the caller retries later).
 */
export function redirectLegacyStudioHash(hash: string, context: StudioNavigationContext): string | null {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const [page = '', detail = ''] = path.split('/');
  const params = new URLSearchParams(query);
  if (page === 'inbox' && !detail) return params.has('view') ? null : '#inbox?view=messages' + (params.size ? '&' + params : '');
  if (page === 'settings') {
    const moved = ({ preferences: 'appearance', security: 'account', automation: 'account' } as Record<string, string>)[detail];
    return moved ? '#settings/' + moved + (query ? '?' + query : '') : null;
  }
  if ((STUDIO_ROUTE_WORDS as readonly string[]).includes(page)) return null;
  if (page === '' || (page === 'design' && (!detail || ['draft', 'example'].includes(detail))))
    return page === 'design' && !detail && context.eventId && context.eventId !== 'draft' ? '#event/' + encodeURIComponent(context.eventId) + '/poster' : '#events?create=1';
  if (page === 'campaigns' && detail) return '#settings/organizations/' + encodeURIComponent(decodeURIComponent(detail));
  const destination = legacyNavigationFromHash(hash);
  if (!destination) return null;
  const queryEvent = params.get('event') ?? '';
  const eventId = LEGACY_EVENT_PAGES.includes(page)
    ? (detail ? decodeURIComponent(detail) : context.eventId)
    : /^[a-f0-9-]{36}$/i.test(queryEvent) ? queryEvent : null;
  const href = fillStudioHref(destination, { ...context, eventId });
  if (!href) {
    if (STUDIO_NAVIGATION[destination].href.includes(':org')) return null;
    return studioNavigationHref(destination, { ...context, eventId });
  }
  const [targetPath, targetQuery = ''] = href.split('?');
  const merged = new URLSearchParams(targetQuery);
  for (const [key, value] of carriedLegacyQuery(hash, destination)) if (!merged.has(key)) merged.append(key, value);
  return targetPath + (merged.size ? '?' + merged : '');
}

/**
 * The old hash form of a redesigned hash, for screens that still read their subview from old page
 * words. Their workstreams retire this once each screen reads its route props instead.
 */
export function legacyStudioHash(hash: string) {
  const route = parseStudioRoute(hash);
  if (!route) return hash;
  // Plan without a view opens its remembered tab, as `#plan/:id` did.
  if (route.kind === 'event' && route.screen === 'plan' && !route.query.has('view'))
    return '#plan/' + (route.eventId === 'draft' ? '' : encodeURIComponent(route.eventId));
  const destination = routeNavigation(route);
  const legacy = (STUDIO_NAVIGATION[destination] as NavigationEntry).legacy;
  if (!legacy) return hash;
  const eventId = route.kind === 'event' ? route.eventId : '';
  const params = new URLSearchParams();
  const eventPage = LEGACY_EVENT_PAGES.includes(legacy.page);
  if (eventPage && legacy.view) params.set('view', legacy.view);
  if (legacy.page === 'analytics' && eventId && eventId !== 'draft') params.set('event', eventId);
  if (legacy.section) params.set('section', legacy.section);
  if (legacy.panel) params.set('panel', legacy.panel);
  if (legacy.step) params.set('step', legacy.step);
  const carried = route.kind === 'home' ? new URLSearchParams() : new URLSearchParams(route.query);
  for (const key of ROUTE_STRUCTURE) if (key !== 'section' || params.has('section')) carried.delete(key);
  for (const [key, value] of carried) if (!params.has(key)) params.append(key, value);
  const detail = eventPage ? (eventId === 'draft' ? '' : eventId) : legacy.view;
  return '#' + legacy.page + (detail ? '/' + encodeURIComponent(detail) : '') + (params.size ? '?' + params : '');
}

export function studioPlanDestination(tab: string | null | undefined) {
  const view = Object.entries(PLAN_VIEWS).find(([, name]) => name === tab)?.[0];
  const parsed = studioNavigationDestinationSchema.safeParse('plan.' + view);
  return parsed.success ? parsed.data : undefined;
}

const NAVIGATION_ALIASES: Partial<Record<StudioNavigationDestination, string[]>> = {
  overview: ['events', 'all events', 'events list', 'event list', 'home', 'my events'],
  'plan.overview': ['overview', 'event overview', 'event page', 'this event', 'event home'],
  'plan.checklist': ['checklist', 'tasks', 'task board', 'kanban', 'plan', 'planning'],
  'plan.run-of-show': ['outline', 'agenda', 'run of show', 'event outline', 'activity schedule'],
  'plan.budget': ['budget'], 'plan.notes': ['notes', 'reflection notes'],
  chat: ['conversation'],
  canvas: ['poster', 'artwork', 'posters'], 'canvas.history': ['version history', 'poster history'],
  'canvas.size': ['additional size', 'poster size', 'new size'], 'canvas.groups': ['carousel groups'],
  'share.accounts': ['share accounts'], 'share.types': ['post types'], 'share.review': ['share review', 'post review'],
  'guests.list': ['guests', 'guest list'], 'guests.orders': ['orders'], 'guests.tickets': ['tickets'],
  'guests.form.questions': ['registration questions', 'form questions'],
  'guests.form.page': ['public page settings', 'page settings', 'public page', 'rsvp page settings', 'form', 'form and page', 'rsvp', 'public rsvp page settings'],
  'guests.form.registration': ['registration', 'registration settings', 'capacity', 'waitlist'],
  'guests.check-in': ['check in', 'check-in', 'scan', 'scanner', 'scan tickets', 'check in guests'], 'guests.reports': ['reports'], 'guests.reports.attendance': ['attendance', 'attendance report'], 'guests.reports.payments': ['ticket payments', 'payment report'],
  'guests.email': ['attendee email', 'email settings', 'receipt email'], 'guests.readiness': ['readiness', 'readiness check'], 'guests.hub': ['attendee hub'], 'guests.sessions': ['sessions', 'sessions and agendas'],
  'monitoring.posts': ['monitoring', 'post metrics', 'performance', 'posts', 'post performance', 'delivery history', 'share history'], 'monitoring.inbox': ['inbox', 'messages', 'direct messages'], 'monitoring.contacts': ['contacts', 'audience'],
  'settings.account': ['settings', 'account', 'profile'], 'settings.appearance': ['appearance', 'theme', 'preferences'], 'settings.keybinds': ['keybinds', 'keyboard shortcuts'], 'settings.archived': ['archived events', 'archives'],
  'event.details': ['event details', 'date and location'], 'event.branding': ['event branding'], 'event.accounts': ['event accounts'],
  'organization.branding': ['organization settings', 'organization branding'], 'organization.teams': ['teams', 'organization teams'], 'organization.accounts': ['organization accounts'], 'organization.public': ['organizer page', 'organization public page'], 'organization.payments': ['organization payments', 'payment settings'],
  'library.places': ['saved places', 'place library'], accounts: ['accounts', 'connected accounts', 'social accounts'], organizations: ['organizations', 'organization list'], 'publishing.activity': ['publishing', 'publishing activity', 'all activity', 'activity'], 'publishing.calendar': ['publishing calendar', 'calendar'],
  manage: ['manage', 'manage event', 'event settings', 'event tools'],
  invite: ['invite', 'invites', 'invite guests', 'invitations'],
  message: ['message', 'message guests', 'email guests', 'guest messages'],
  'manage.discounts': ['discounts', 'discount codes', 'promo codes'],
  'manage.series': ['repeat dates', 'series', 'timed entry'],
};

const normalizeTarget = (value: string) => value.toLowerCase().replace(/[>&-]/g, ' ').replace(/\s+/g, ' ').trim();

function brandingDestination(current: StudioNavigationDestination | null): StudioNavigationDestination | null {
  if (!current) return null;
  if (current.startsWith('organization.') || current === 'library.places' || current === 'organizations') return 'organization.branding';
  if (current.startsWith('event.') || current === 'manage' || current.startsWith('manage.')) return 'event.branding';
  return null;
}

/** Only complete, single-purpose commands bypass the ordinary Chat task queue. */
export function explicitStudioNavigation(text: string, currentDestination: StudioNavigationDestination | null = null): StudioNavigationDestination | null {
  const command = text.trim().replace(/[.!?]$/, '').replace(/^please\s+/i, '').replace(/\s+please$/i, '');
  const match = /^(?:(?:can|could|would) you\s+)?(?:open|go to|take me to|switch to|show(?: me)?)\s+(?:the\s+)?(.+?)$/i.exec(command);
  if (!match) return null;
  const rawTarget = normalizeTarget(match[1]);
  const targets = [rawTarget, rawTarget.replace(/\s+(?:screen|tab|page|panel|dialog)$/, '')];
  const target = targets[1];
  if (!target) return null;
  if (['branding', 'brand', 'brand kit'].includes(target)) return brandingDestination(currentDestination);
  const names = (destination: StudioNavigationDestination) => [...(destination === 'overview' ? [] : [destination]), STUDIO_NAVIGATION[destination].label, ...(NAVIGATION_ALIASES[destination] ?? [])].map(normalizeTarget);
  // The whole phrase wins over the phrase without a trailing "page" or "screen".
  const exact = CANONICAL_STUDIO_NAVIGATION.filter(destination => names(destination).includes(rawTarget));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const matches = CANONICAL_STUDIO_NAVIGATION.filter(destination => names(destination).includes(target));
  return matches.length === 1 ? matches[0] : null;
}
