import { z } from 'zod';
import {
  discoveryQuerySchema,
  type EventDirectory,
  type EventListing,
} from './event-discovery';

// Results scroll continuously, so the address names the search, never a page.
// Older ?page=N links still parse and load from the first page.
export type DiscoveryLocation = Omit<
  z.infer<typeof discoveryQuerySchema>,
  'saved' | 'after' | 'page'
> & {
  onlySaved: boolean;
};

export function readDiscoveryLocation(search: string): DiscoveryLocation {
  const params = new URLSearchParams(search);
  params.delete('page');
  const parsed = discoveryQuerySchema.safeParse({
    ...Object.fromEntries(params),
    saved: '',
  });
  const {
    saved: _saved,
    after: _after,
    page: _page,
    ...filters
  } = parsed.success ? parsed.data : discoveryQuerySchema.parse({});
  return {
    ...filters,
    onlySaved: params.get('view') === 'saved',
  };
}

export function discoveryLocationSearch(view: DiscoveryLocation): string {
  const params = new URLSearchParams();
  for (const key of ['q', 'location', 'category', 'from', 'to'] as const)
    if (view[key]) params.set(key, view[key]);
  if (view.price !== 'all') params.set('price', view.price);
  if (view.onlySaved) params.set('view', 'saved');
  return params.toString();
}

export type DiscoveryPage = { page: number; cursor: string | null };
const firstPage: DiscoveryPage = { page: 1, cursor: null };

export function discoveryRequestSearch(
  view: DiscoveryLocation,
  saved: string[],
  page: DiscoveryPage = firstPage,
): string {
  const params = new URLSearchParams(discoveryLocationSearch(view));
  params.delete('view');
  params.set('page', String(page.page));
  if (page.cursor) params.set('after', page.cursor);
  if (view.onlySaved) params.set('saved', saved.join(',') || 'none');
  return params.toString();
}

/** The loaded run of results for one search, from its first page onward. */
export type DiscoveryListing = {
  scope: string;
  events: EventListing[];
  next: DiscoveryPage | null;
  loadedAt: number;
};

function nextPage(
  requested: DiscoveryPage,
  result: EventDirectory,
): DiscoveryPage | null {
  // A page that does not advance would request itself forever.
  return result.nextPage && result.nextPage > requested.page
    ? { page: result.nextPage, cursor: result.nextCursor ?? null }
    : null;
}

export function startListing(
  scope: string,
  result: EventDirectory,
  loadedAt: number,
): DiscoveryListing {
  return {
    scope,
    events: result.events,
    next: nextPage(firstPage, result),
    loadedAt,
  };
}

export function extendListing(
  listing: DiscoveryListing,
  requested: DiscoveryPage,
  result: EventDirectory,
): { listing: DiscoveryListing; added: number } {
  const seen = new Set(listing.events.map((event) => event.slug));
  const added = result.events.filter((event) => !seen.has(event.slug));
  return {
    listing: {
      ...listing,
      events: [...listing.events, ...added],
      next: nextPage(requested, result),
    },
    added: added.length,
  };
}

const listingSchema = z.object({
  scope: z.string(),
  events: z.array(
    z.custom<EventListing>(
      (value) =>
        typeof value === 'object' &&
        value !== null &&
        'slug' in value &&
        typeof value.slug === 'string',
    ),
  ),
  next: z
    .object({
      page: z.number().int().min(2).max(1000),
      cursor: z.string().max(240).nullable(),
    })
    .nullable(),
  loadedAt: z.number(),
});
export function readDiscoveryListing(
  value: unknown,
  scope: string,
  now: number,
  maxAge: number,
): DiscoveryListing | null {
  const parsed = listingSchema.safeParse(value);
  return parsed.success &&
    parsed.data.scope === scope &&
    now - parsed.data.loadedAt <= maxAge &&
    now >= parsed.data.loadedAt
    ? parsed.data
    : null;
}

const returnPositionSchema = z.object({
  search: z.string(),
  scrollY: z.number().min(0),
});
export function readDiscoveryReturnPosition(
  value: unknown,
  search: string,
): number | null {
  const parsed = returnPositionSchema.safeParse(value);
  return parsed.success && parsed.data.search === search
    ? parsed.data.scrollY
    : null;
}
