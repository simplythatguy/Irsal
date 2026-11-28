import type { EventGuest } from './event-operations.ts';
import { eventClockInstant } from './event-dates.ts';
import {
  CANONICAL_STUDIO_NAVIGATION,
  STUDIO_NAVIGATION,
  studioNavigationFromHash,
  studioNavigationHref,
  type StudioNavigationDestination,
} from './studio-navigation.ts';
import { parseStudioRoute, studioRouteHref } from './studio-route.ts';
import type { DesignRow } from './workspace.ts';
import { homeGroups } from './studio-home.ts';

export type PaletteGroup = 'recent' | 'tools' | 'guests' | 'events' | 'settings';
export const PALETTE_GROUP_TITLES: Record<PaletteGroup, string> = {
  recent: 'Recent',
  tools: 'Tools',
  guests: 'Guests',
  events: 'Events',
  settings: 'Settings',
};

export type PaletteEntry = {
  key: string;
  group: PaletteGroup;
  label: string;
  detail: string;
  href: string;
  destination?: StudioNavigationDestination;
  event?: DesignRow;
  guest?: EventGuest;
};

export type PaletteContext = {
  /** The open event, whose tools come first. */
  eventId: string | null;
  organizationId: string | null;
  teamId: string | null;
  /** Active events in Home order. */
  events: DesignRow[];
  /** Matching guests of the open event, from its existing guest list read. */
  guests: EventGuest[];
};

const LIMITS: Record<PaletteGroup, number> = { recent: 6, tools: 5, guests: 4, events: 4, settings: 4 };
const RECENT_LIMIT = 8;
/** Session-state key for recent places in the authenticated Studio's own read cache. */
export const STUDIO_PLACES = 'studio-places';
/**
 * Share's steps need a selection made on Share itself; Share opens at its first step.
 * Registration is a section of Tickets, so Tickets answers for it.
 */
const HIDDEN = new Set<StudioNavigationDestination>(['share.accounts', 'share.types', 'share.review', 'guests.form.registration']);
/** Words a merged destination still answers to. */
const ALSO: Partial<Record<StudioNavigationDestination, string>> = { 'guests.tickets': 'registration' };

function isSettings(destination: StudioNavigationDestination) {
  return STUDIO_NAVIGATION[destination].href.startsWith('#settings');
}
const needsEvent = (destination: StudioNavigationDestination) => STUDIO_NAVIGATION[destination].href.includes(':id');
const needsOrganization = (destination: StudioNavigationDestination) => STUDIO_NAVIGATION[destination].href.includes(':org');

const DESTINATIONS = CANONICAL_STUDIO_NAVIGATION.filter((destination) => !HIDDEN.has(destination));
/** The event page's own places, in its order; they lead any search that matches several tools. */
const MAIN: readonly StudioNavigationDestination[] = ['plan.overview', 'canvas', 'share', 'guests.list', 'plan.checklist', 'manage', 'invite', 'message'];
const mainOrder = (entry: PaletteEntry) => {
  const at = entry.destination ? MAIN.indexOf(entry.destination) : -1;
  return at < 0 ? MAIN.length : at;
};
/** Plan's views answer as one Plan; a view names itself only when the search names it ("budget"). */
const PLAN_VIEWS = new Set<StudioNavigationDestination>(['plan.checklist', 'plan.run-of-show', 'plan.budget', 'plan.notes']);
const planViewLabel = (destination: StudioNavigationDestination) => STUDIO_NAVIGATION[destination].label.replace(/^Plan > /, '').toLocaleLowerCase();
const EVENT_TOOLS = DESTINATIONS.filter(needsEvent);
const GLOBAL_TOOLS = DESTINATIONS.filter((destination) => !needsEvent(destination) && !isSettings(destination));
const SETTINGS = DESTINATIONS.filter(isSettings);

/** "Manage > Tickets" reads "Tickets"; "Plan > Checklist" reads "Plan · Checklist". */
export function paletteLabel(destination: StudioNavigationDestination) {
  if (destination === 'guests.list') return 'Guests';
  return STUDIO_NAVIGATION[destination].label.replace(/^(Manage|Settings) > /, '').replaceAll(' > ', ' · ');
}

export function paletteEventDate(row: DesignRow) {
  const start = row.lifecycle?.startsAt ? eventClockInstant(row.lifecycle.startsAt, row.lifecycle.timeZone || 'UTC') : NaN;
  if (!Number.isFinite(start)) return row.date ?? '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: row.lifecycle?.timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(start);
}

const GUEST_STATUS: Record<EventGuest['status'], string> = { going: 'Going', waitlist: 'Waitlist', cancelled: 'Cancelled' };

/** An event's name, with its date when another event shares the name, so two results never read the same. */
function eventName(row: DesignRow, context: PaletteContext) {
  const shared = context.events.some((other) => other.id !== row.id && other.name === row.name);
  const date = shared ? paletteEventDate(row) : '';
  return date ? row.name + ' · ' + date : row.name;
}

function tool(destination: StudioNavigationDestination, context: PaletteContext, event?: DesignRow): PaletteEntry {
  return {
    key: 'tool:' + destination + ':' + (event?.id ?? ''),
    group: isSettings(destination) ? 'settings' : 'tools',
    label: paletteLabel(destination),
    detail: event ? eventName(event, context) : isSettings(destination) ? 'Settings' : '',
    href: studioNavigationHref(destination, { eventId: event?.id, organizationId: context.organizationId, teamId: context.teamId }),
    destination,
    ...(event ? { event } : {}),
  };
}

/** Every token appears in the label, the full registry path or the detail; label-led matches rank first. */
function rank(entry: PaletteEntry, tokens: string[]) {
  const label = entry.label.toLocaleLowerCase();
  const path = entry.destination
    ? (STUDIO_NAVIGATION[entry.destination].label + ' ' + (ALSO[entry.destination] ?? '')).toLocaleLowerCase()
    : '';
  const haystack = label + ' ' + path + ' ' + entry.detail.toLocaleLowerCase();
  if (!tokens.every((token) => haystack.includes(token))) return -1;
  const query = tokens.join(' ');
  if (label.startsWith(query)) return 0;
  if (label.split(/[\s·]+/).some((word) => word.startsWith(tokens[0]))) return 1;
  return 2;
}

function best(entries: PaletteEntry[], tokens: string[], limit: number) {
  return entries
    .map((entry, order) => ({ entry, order, rank: rank(entry, tokens) }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, limit)
    .map((item) => item.entry);
}

/** One Plan per event unless the search names a view; Checklist is the board Plan opens on. */
function collapsePlan(entries: PaletteEntry[], tokens: string[]) {
  const named = (destination: StudioNavigationDestination) => tokens.some((token) => planViewLabel(destination).includes(token));
  const seen = new Set<string>();
  const out: PaletteEntry[] = [];
  for (const entry of entries) {
    if (!entry.destination || !PLAN_VIEWS.has(entry.destination) || named(entry.destination)) {
      out.push(entry);
      continue;
    }
    const plan = entry.event?.id ?? '';
    if (seen.has(plan)) continue;
    seen.add(plan);
    const board = entry.destination === 'plan.checklist' ? entry : entries.find((other) => other.destination === 'plan.checklist' && other.event?.id === entry.event?.id);
    out.push({ ...(board ?? entry), key: 'tool:plan:' + plan, label: 'Plan' });
  }
  return out;
}

/** Grouped results in display order: matching events, then tools (the open event's first), guests and settings. */
export function paletteResults(query: string, context: PaletteContext): PaletteEntry[] {
  const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const current = context.events.find((row) => row.id === context.eventId);
  const others = context.events.filter((row) => row.id !== context.eventId);
  // Within each event its main places come first, so a search for the event's name opens on them.
  const forEvent = (row: DesignRow) =>
    EVENT_TOOLS.map((destination) => tool(destination, context, row)).sort((a, b) => mainOrder(a) - mainOrder(b));
  const tools = collapsePlan(
    [...(current ? forEvent(current) : []), ...GLOBAL_TOOLS.map((destination) => tool(destination, context)), ...others.flatMap(forEvent)],
    tokens,
  );
  const settings = SETTINGS.filter((destination) => !needsOrganization(destination) || context.organizationId).map((destination) => tool(destination, context));
  const guests: PaletteEntry[] = current
    ? context.guests.map((guest) => ({
        key: 'guest:' + guest.id,
        group: 'guests',
        label: guest.name,
        detail: (guest.checkedInAt ? 'Checked in' : GUEST_STATUS[guest.status]) + ' · ' + current.name,
        href: '#event/' + encodeURIComponent(current.id) + '/guests',
        guest,
      }))
    : [];
  const events: PaletteEntry[] = context.events.map((row) => ({
    key: 'event:' + row.id,
    group: 'events',
    label: row.name,
    detail: paletteEventDate(row),
    href: '#event/' + encodeURIComponent(row.id),
    event: row,
  }));
  // A matching event leads as itself, so its Event page tool would open the same page twice.
  const matched = best(events, tokens, LIMITS.events);
  const opened = new Set(matched.map((entry) => entry.href));
  const places = best(tools.filter((entry) => !opened.has(entry.href)), tokens, LIMITS.tools);
  // Guests come from the server's own name/email search, so they are not filtered again here.
  return [
    ...matched,
    ...places,
    ...guests.slice(0, LIMITS.guests),
    ...best(settings, tokens, LIMITS.settings),
  ];
}

/** The place a hash names, without the Chat sheet flag. Create and unsaved drafts are not places. */
export function paletteRecentHref(hash: string) {
  const route = parseStudioRoute(hash);
  if (!route || (route.kind === 'home' && route.create) || (route.kind === 'event' && route.eventId === 'draft')) return null;
  return studioRouteHref(route.kind === 'event' ? { ...route, chat: false } : route);
}

export function rememberPlace(places: readonly string[], hash: string) {
  const href = paletteRecentHref(hash);
  if (!href) return places;
  if (places[0] === href) return places;
  return [href, ...places.filter((place) => place !== href)].slice(0, RECENT_LIMIT);
}

/**
 * The empty palette: recent places, then the next events in Home's order and the open event's main
 * tools that recents do not already name, so it always offers somewhere to go.
 */
export function paletteSuggestions(places: readonly string[], context: PaletteContext, currentHash = '', now = Date.now()): PaletteEntry[] {
  const recents = paletteRecents(places, context, currentHash);
  const here = paletteRecentHref(currentHash);
  const taken = new Set([here, ...recents.map((entry) => entry.href)]);
  const upcoming = homeGroups(context.events, now).days.flatMap((day) => day.rows.map((item) => item.row));
  const events: PaletteEntry[] = upcoming
    .filter((row) => row.id !== context.eventId && !taken.has('#event/' + encodeURIComponent(row.id)))
    .slice(0, LIMITS.events - 1)
    .map((row) => ({ key: 'event:' + row.id, group: 'events', label: row.name, detail: paletteEventDate(row), href: '#event/' + encodeURIComponent(row.id), event: row }));
  const current = context.events.find((row) => row.id === context.eventId);
  const tools = (
    current
      ? MAIN.filter((destination) => destination !== 'plan.overview').map((destination) => tool(destination, context, current))
      : (['publishing.activity', 'monitoring.inbox'] as const).map((destination) => tool(destination, context))
  )
    .map((entry) => (entry.destination === 'plan.checklist' ? { ...entry, label: 'Plan' } : entry))
    .filter((entry) => !taken.has(entry.href))
    .slice(0, LIMITS.tools);
  return [...recents, ...(current ? [...tools, ...events] : [...events, ...tools])];
}

/** Recent places as entries; an event that is no longer listed drops out. */
export function paletteRecents(places: readonly string[], context: PaletteContext, currentHash = ''): PaletteEntry[] {
  const here = paletteRecentHref(currentHash);
  const entries: PaletteEntry[] = [];
  for (const href of places) {
    if (href === here) continue;
    const route = parseStudioRoute(href);
    const destination = studioNavigationFromHash(href);
    if (!route || !destination) continue;
    const event = route.kind === 'event' ? context.events.find((row) => row.id === route.eventId) : undefined;
    if (route.kind === 'event' && !event) continue;
    entries.push({
      key: 'recent:' + href,
      group: 'recent',
      label: destination === 'plan.overview' && event ? event.name : paletteLabel(destination),
      detail: destination === 'plan.overview' ? (event ? paletteEventDate(event) : '') : event ? eventName(event, context) : route.kind === 'settings' ? 'Settings' : '',
      href,
      destination,
      ...(event ? { event } : {}),
    });
  }
  return entries.slice(0, LIMITS.recent);
}
