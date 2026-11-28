'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Dialog } from '@base-ui/react/dialog';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { format, parseISO } from 'date-fns';
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  CalendarDays,
  Check,
  ChevronDown,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { api } from '@/lib/client';
import {
  EVENT_CATEGORIES,
  type EventDirectory,
  type EventListing,
  type PublicOrganizer,
} from '@/lib/event-discovery';
import { LoadingIndicator } from '@/components/loading-indicator';
import { Calendar } from '@/components/ui/calendar';
import { formatMoney } from '@/lib/event-money';
import {
  discoveryLocationSearch,
  discoveryRequestSearch,
  extendListing,
  readDiscoveryListing,
  readDiscoveryLocation,
  readDiscoveryReturnPosition,
  startListing,
  type DiscoveryListing,
  type DiscoveryLocation,
} from '@/lib/event-discovery-navigation';

const savedKey = 'irsal-saved-public-events-v1';
// Loaded results per search, so Back and Forward return to the same list
// without refetching every page. Older lists revalidate from the first page.
const listings = new Map<string, DiscoveryListing>();
const listingKey = 'irsal-public-events-listing-v1';
const listingMaxAge = 10 * 60_000;
function rememberListing(listing: DiscoveryListing) {
  listings.delete(listing.scope);
  if (listings.size >= 20) listings.delete(listings.keys().next().value!);
  listings.set(listing.scope, listing);
}
function recallListing(scope: string) {
  const now = Date.now();
  const kept = readDiscoveryListing(
    listings.get(scope),
    scope,
    now,
    listingMaxAge,
  );
  if (kept) return kept;
  try {
    return readDiscoveryListing(
      JSON.parse(sessionStorage.getItem(listingKey) ?? 'null'),
      scope,
      now,
      listingMaxAge,
    );
  } catch {
    return null;
  }
}
// A saved view's list belongs to the bookmarks it was read with.
function listingScope(view: DiscoveryLocation, saved: string[]) {
  const search = discoveryLocationSearch(view);
  return view.onlySaved ? search + '#' + saved.join(',') : search;
}
const returnKey = 'irsal-public-events-return-v1';
// A reload asks for current results; later remounts in this document may reuse them.
let documentRestored = false;
function readSaved(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(savedKey) ?? '[]');
    return Array.isArray(value)
      ? value
          .filter(
            (x): x is string =>
              typeof x === 'string' && /^[a-f0-9-]{36}$/.test(x),
          )
          .slice(0, 100)
      : [];
  } catch {
    return [];
  }
}
export function PublicEventHeader({
  discovery = false,
}: {
  discovery?: boolean;
}) {
  return (
    <header className="public-event-brand">
      <Link href="/" aria-label="Irsal home" className="public-event-home">
        <Image src="/landing/irsal-mark.png" width={32} height={28} alt="" unoptimized priority />
        <span className="public-event-wordmark">
          irsal<span>.</span>
        </span>
      </Link>
      {!discovery && (
        <Link href="/events">
          Explore events <ArrowUpRight size={16} />
        </Link>
      )}
    </header>
  );
}
function EventCard({
  event,
  saved,
  onSave,
  onOpen,
}: {
  event: EventListing;
  saved: boolean;
  onSave: (slug: string) => void;
  onOpen?: () => void;
}) {
  return (
    <article className="discovery-event">
      <Link
        href={'/e/' + (event.urlSlug ?? event.slug)}
        className="discovery-event-art"
        aria-label={'View ' + event.title}
        onClick={onOpen}
      >
        {event.cover ? (
          <Image
            src={event.cover}
            alt=""
            width={600}
            height={750}
            unoptimized
          />
        ) : (
          <div className="discovery-event-lettering">
            <span>{event.category || 'An invitation'}</span>
            <strong>{event.title}</strong>
            <small>{event.organizer}</small>
          </div>
        )}
        <span className="discovery-price">
          {event.priceFrom === null
            ? 'Invitation required'
            : !event.priceTo
              ? 'Free'
              : event.priceFrom === 0
                ? 'Free & paid'
                : (event.priceFrom !== event.priceTo ? 'From ' : '') +
                  formatMoney(event.priceFrom ?? 0, event.currency ?? 'cad')}
        </span>
      </Link>
      <div className="discovery-event-topline">
        <span>{event.category || 'Event'}</span>
        <button
          className="discovery-save"
          aria-label={(saved ? 'Unsave ' : 'Save ') + event.title}
          aria-pressed={saved}
          onClick={() => onSave(event.slug)}
        >
          <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <h2>
        <Link href={'/e/' + (event.urlSlug ?? event.slug)} onClick={onOpen}>
          {event.title}
        </Link>
      </h2>
      <p>
        <CalendarDays size={15} />
        {event.date}
        {event.time ? ' · ' + event.time : ''}
      </p>
      <p>
        <MapPin size={15} />
        {event.venue}
      </p>
      {event.organizer &&
        (event.organizerSlug ? (
          <Link
            className="discovery-host-link"
            href={'/o/' + event.organizerSlug}
            onClick={onOpen}
          >
            {event.organizer}
          </Link>
        ) : (
          <span className="discovery-host-link">{event.organizer}</span>
        ))}
    </article>
  );
}
function useSavedEvents() {
  const [saved, setSaved] = useState<string[]>([]),
    [notice, setNotice] = useState(''),
    [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setSaved(readSaved());
        setReady(true);
      }
    });
    const sync = () => setSaved(readSaved());
    window.addEventListener('storage', sync);
    return () => {
      active = false;
      window.removeEventListener('storage', sync);
    };
  }, []);
  function toggle(slug: string) {
    const current = readSaved();
    if (!current.includes(slug) && current.length >= 100) {
      setNotice('You’ve saved 100 events. Remove one before saving another.');
      return;
    }
    const next = current.includes(slug)
      ? current.filter((id) => id !== slug)
      : [...current, slug];
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(next);
      setNotice(
        next.includes(slug)
          ? 'Event saved on this device.'
          : 'Event removed from saved events.',
      );
    } catch {
      setNotice(
        'This browser could not save the event. Bookmark its page instead.',
      );
    }
  }
  return { saved, toggle, notice, ready };
}

type DiscoveryFilters = Pick<
  DiscoveryLocation,
  'location' | 'category' | 'price' | 'from' | 'to'
>;
const emptyFilters: DiscoveryFilters = {
  location: '',
  category: '',
  price: 'all',
  from: '',
  to: '',
};
function filtersFor(view: DiscoveryLocation): DiscoveryFilters {
  const { location, category, price, from, to } = view;
  return { location, category, price, from, to };
}
function dateLabel(value: string) {
  return value ? format(parseISO(value), 'MMM d, yyyy') : 'Any date';
}
function appliedFilterLabels(filters: DiscoveryFilters) {
  return [
    filters.location,
    filters.category,
    filters.price === 'free'
      ? 'Free tickets'
      : filters.price === 'paid'
        ? 'Paid tickets'
        : '',
    filters.from && filters.to
      ? dateLabel(filters.from) + ' – ' + dateLabel(filters.to)
      : filters.from
        ? 'From ' + dateLabel(filters.from)
        : filters.to
          ? 'Through ' + dateLabel(filters.to)
          : '',
  ].filter(Boolean);
}

function DiscoveryFilterDrawer({
  view,
  onApply,
}: {
  view: DiscoveryLocation;
  onApply: (filters: DiscoveryFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => filtersFor(view));
  const [dateBoundary, setDateBoundary] = useState<'from' | 'to' | null>(null);
  const [month, setMonth] = useState(() => new Date());
  const closeButton = useRef<HTMLButtonElement>(null);
  const throughButton = useRef<HTMLButtonElement>(null);
  const calendar = useRef<HTMLDivElement>(null);
  const count = appliedFilterLabels(view).length;
  useEffect(() => {
    if (dateBoundary)
      calendar.current?.scrollIntoView({
        block: 'nearest',
        behavior: 'instant',
      });
  }, [dateBoundary]);
  function editDate(boundary: 'from' | 'to') {
    setDateBoundary(dateBoundary === boundary ? null : boundary);
    const value = draft[boundary] || draft.from || draft.to;
    setMonth(value ? parseISO(value) : new Date());
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(filtersFor(view));
          setDateBoundary(null);
        }
        setOpen(next);
      }}
    >
      <Dialog.Trigger
        className="public-event-secondary discovery-filter-trigger"
        aria-label={count ? `Filters, ${count} applied` : 'Filters'}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        Filters
        {count > 0 && <span className="discovery-filter-count">{count}</span>}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="discovery-filter-overlay" />
        <Dialog.Popup
          className="discovery-filter-panel"
          initialFocus={closeButton}
        >
          <div className="discovery-filter-header">
            <Dialog.Title>Filters</Dialog.Title>
            <Dialog.Close
              ref={closeButton}
              className="discovery-icon-button"
              aria-label="Close filters"
            >
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Choose filters, then apply them to your event search. Closing this
            panel discards unapplied changes.
          </Dialog.Description>
          <form
            className="discovery-filter-form"
            onSubmit={(event) => {
              event.preventDefault();
              onApply({ ...draft, location: draft.location.trim() });
              setOpen(false);
            }}
          >
            <div className="discovery-filter-body">
              <div className="discovery-filter-field">
                <label htmlFor="discovery-location">Location</label>
                <div className="discovery-location-input">
                  <MapPin size={17} aria-hidden="true" />
                  <input
                    id="discovery-location"
                    value={draft.location}
                    maxLength={150}
                    onChange={(event) =>
                      setDraft({ ...draft, location: event.target.value })
                    }
                    placeholder="City or venue"
                  />
                </div>
              </div>
              <fieldset className="discovery-filter-field">
                <legend id="discovery-category-label">Category</legend>
                <RadioGroup
                  className="discovery-category-choices"
                  aria-labelledby="discovery-category-label"
                  value={draft.category}
                  onValueChange={(category) => setDraft({ ...draft, category })}
                >
                  {['', ...EVENT_CATEGORIES].map((category) => (
                    <Radio.Root
                      key={category}
                      value={category}
                      className="discovery-choice"
                    >
                      <span>{category || 'All categories'}</span>
                      <Radio.Indicator className="discovery-choice-check">
                        <Check size={15} aria-hidden="true" />
                      </Radio.Indicator>
                    </Radio.Root>
                  ))}
                </RadioGroup>
              </fieldset>
              <fieldset className="discovery-filter-field">
                <legend id="discovery-price-label">Price</legend>
                <RadioGroup
                  className="discovery-price-choices"
                  aria-labelledby="discovery-price-label"
                  value={draft.price}
                  onValueChange={(price) => setDraft({ ...draft, price })}
                >
                  <Radio.Root value="all" className="discovery-choice">
                    Any price
                  </Radio.Root>
                  <Radio.Root value="free" className="discovery-choice">
                    Free tickets
                  </Radio.Root>
                  <Radio.Root value="paid" className="discovery-choice">
                    Paid tickets
                  </Radio.Root>
                </RadioGroup>
              </fieldset>
              <fieldset className="discovery-filter-field">
                <legend>Dates</legend>
                <div className="discovery-date-fields">
                  {(['from', 'to'] as const).map((boundary) => (
                    <div className="discovery-date-field" key={boundary}>
                      <button
                        type="button"
                        ref={boundary === 'to' ? throughButton : undefined}
                        className="discovery-date-button"
                        aria-expanded={dateBoundary === boundary}
                        aria-controls={
                          dateBoundary === boundary
                            ? 'discovery-filter-calendar'
                            : undefined
                        }
                        onClick={() => editDate(boundary)}
                      >
                        <span>{boundary === 'from' ? 'From' : 'Through'}</span>
                        <span>
                          {dateLabel(draft[boundary])}
                          <ChevronDown size={14} aria-hidden="true" />
                        </span>
                      </button>
                      {draft[boundary] && (
                        <button
                          type="button"
                          className="discovery-icon-button discovery-date-clear"
                          aria-label={
                            boundary === 'from'
                              ? 'Clear from date'
                              : 'Clear through date'
                          }
                          onClick={() => setDraft({ ...draft, [boundary]: '' })}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {dateBoundary && (
                  <div id="discovery-filter-calendar" ref={calendar}>
                    <Calendar
                      className="discovery-calendar"
                      mode="single"
                      required
                      month={month}
                      onMonthChange={setMonth}
                      selected={
                        draft[dateBoundary]
                          ? parseISO(draft[dateBoundary])
                          : undefined
                      }
                      disabled={
                        dateBoundary === 'to' && draft.from
                          ? { before: parseISO(draft.from) }
                          : undefined
                      }
                      aria-label={
                        dateBoundary === 'from' ? 'From date' : 'Through date'
                      }
                      onSelect={(date) => {
                        const value = format(date, 'yyyy-MM-dd');
                        setDraft({
                          ...draft,
                          [dateBoundary]: value,
                          ...(dateBoundary === 'from' && draft.to < value
                            ? { to: '' }
                            : {}),
                        });
                        setDateBoundary(dateBoundary === 'from' ? 'to' : null);
                        throughButton.current?.focus();
                      }}
                    />
                  </div>
                )}
              </fieldset>
            </div>
            <div className="discovery-filter-footer">
              <button
                type="button"
                className="discovery-reset"
                disabled={!appliedFilterLabels(draft).length}
                onClick={() => {
                  setDraft(emptyFilters);
                  setDateBoundary(null);
                }}
              >
                Reset filters
              </button>
              <button type="submit" className="discovery-apply">
                Apply filters <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function EventDiscovery({
  initial,
  initialError = '',
  initialView = readDiscoveryLocation(''),
}: {
  initial: EventDirectory | null;
  initialError?: string;
  initialView?: DiscoveryLocation;
}) {
  const [data, setData] = useState(
      () =>
        initial &&
        startListing(listingScope(initialView, []), initial, Date.now()),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(initialError),
    [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle'),
    [announcement, setAnnouncement] = useState('');
  const [query, setQuery] = useState(initialView.q);
  const [view, setView] = useState<DiscoveryLocation>(initialView);
  const onlySaved = view.onlySaved;
  const requests = useRef<{
    controller: AbortController | null;
    version: number;
  }>({
    controller: null,
    version: 0,
  });
  const restoreScroll = useRef<number | null>(null);
  const results = useRef<HTMLElement>(null);
  // Try again leaves the page as it loads, so its outcome receives focus.
  const retryFocus = useRef<{ from: number } | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const { saved, toggle, notice, ready } = useSavedEvents();
  // An observer can still deliver a queued entry after its list was replaced,
  // so loading more checks what is shown and loading now, not its render.
  const shown = useRef(data);
  // The server-rendered list waits for its restore before it may load more.
  const pending = useRef<'first' | 'more' | null>('first');
  const begin = useCallback((kind: 'first' | 'more' | null) => {
    requests.current.controller?.abort();
    const controller = new AbortController();
    requests.current.controller = controller;
    const request = ++requests.current.version;
    pending.current = kind;
    if (kind !== 'more') retryFocus.current = null;
    return {
      signal: controller.signal,
      current: () =>
        request === requests.current.version && !controller.signal.aborted,
    };
  }, []);
  const show = useCallback((listing: DiscoveryListing | null) => {
    shown.current = listing;
    if (listing) rememberListing(listing);
    setData(listing);
  }, []);
  const load = useCallback(
    async (next: DiscoveryLocation, ids: string[]) => {
      const request = begin('first');
      setBusy(true);
      setError('');
      setMore('idle');
      setAnnouncement('');
      try {
        const result = await api<EventDirectory>(
          '/api/events/discover?' + discoveryRequestSearch(next, ids),
          { signal: request.signal },
        );
        if (request.current())
          show(startListing(listingScope(next, ids), result, Date.now()));
      } catch (cause) {
        if (request.current()) {
          show(null);
          setError(
            cause instanceof Error
              ? cause.message
              : 'Events could not be loaded.',
          );
        }
      } finally {
        if (request.current()) {
          pending.current = null;
          setBusy(false);
        }
      }
    },
    [begin, show],
  );
  const loadMore = useCallback(async () => {
    if (pending.current || shown.current !== data || !data?.next) return;
    const page = data.next;
    const request = begin('more');
    setMore('loading');
    setAnnouncement('');
    try {
      const result = await api<EventDirectory>(
        '/api/events/discover?' + discoveryRequestSearch(view, saved, page),
        { signal: request.signal },
      );
      if (!request.current()) return;
      pending.current = null;
      const { listing, added } = extendListing(data, page, result);
      show(listing);
      setMore('idle');
      setAnnouncement(
        added === 1 ? '1 more event' : added ? added + ' more events' : '',
      );
    } catch {
      if (!request.current()) return;
      pending.current = null;
      setMore('failed');
      setAnnouncement('More events could not load.');
    }
  }, [begin, data, saved, show, view]);
  // A fresh observer reports at once, so each loaded page rechecks the end.
  const observeEnd = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) void loadMore();
        },
        { rootMargin: '0px 0px 1600px 0px' },
      );
      observer.observe(node);
      return () => observer.disconnect();
    },
    [loadMore],
  );
  function restoreFields(next: DiscoveryLocation) {
    setQuery(next.q);
    setView(next);
  }
  useEffect(() => {
    if (!ready) return;
    const scope = requests.current;
    let active = true;
    const restore = () => {
      const next = readDiscoveryLocation(window.location.search);
      const search = discoveryLocationSearch(next);
      if (window.location.search.slice(1) !== search)
        history.replaceState(
          history.state,
          '',
          '/events' + (search ? '?' + search : ''),
        );
      const state: unknown = history.state;
      restoreScroll.current = readDiscoveryReturnPosition(
        state && typeof state === 'object' && 'irsalDiscoveryReturn' in state
          ? state.irsalDiscoveryReturn
          : null,
        search,
      );
      if (restoreScroll.current === null) {
        try {
          const value: unknown = JSON.parse(
            sessionStorage.getItem(returnKey) ?? 'null',
          );
          restoreScroll.current = readDiscoveryReturnPosition(value, search);
          sessionStorage.removeItem(returnKey);
        } catch {
          // Browser history can restore the position when storage is unavailable.
        }
      }
      restoreFields(next);
      const [entry] = (performance.getEntriesByType?.('navigation') ??
        []) as PerformanceNavigationTiming[];
      const reloaded = !documentRestored && entry?.type === 'reload';
      documentRestored = true;
      if (reloaded) restoreScroll.current = null;
      const kept =
        restoreScroll.current === null || reloaded
          ? null
          : recallListing(listingScope(next, readSaved()));
      if (kept) {
        begin(null);
        setBusy(false);
        setError('');
        setMore('idle');
        setAnnouncement('');
        // A new object, so restoring the same list still runs the scroll effect.
        show({ ...kept });
        return;
      }
      // Revalidate public visibility from the first page on mount and Back/Forward.
      void load(next, readSaved());
    };
    queueMicrotask(() => {
      if (active) restore();
    });
    window.addEventListener('popstate', restore);
    return () => {
      active = false;
      scope.version++;
      scope.controller?.abort();
      window.removeEventListener('popstate', restore);
    };
  }, [begin, load, ready, show]);
  // Removals already hide cards; an event saved elsewhere needs a fresh list.
  const knownSaved = useRef<string[] | null>(null);
  useEffect(() => {
    if (!ready) return;
    const before = knownSaved.current;
    knownSaved.current = saved;
    if (!before || !onlySaved || saved.every((id) => before.includes(id)))
      return;
    let active = true;
    queueMicrotask(() => {
      if (active) void load(view, saved);
    });
    return () => {
      active = false;
    };
  }, [load, onlySaved, ready, saved, view]);
  useEffect(() => {
    const pending = retryFocus.current;
    if (!pending || more === 'loading') return;
    retryFocus.current = null;
    if (more === 'failed') retryButton.current?.focus();
    else
      results.current
        ?.querySelectorAll<HTMLElement>('.discovery-event h2 a')
        [pending.from]?.focus();
  }, [data, more]);
  useEffect(() => {
    if (busy || !data || restoreScroll.current === null) return;
    const scrollY = restoreScroll.current;
    restoreScroll.current = null;
    const frame = requestAnimationFrame(() =>
      window.scrollTo({ top: scrollY, behavior: 'instant' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [busy, data]);
  function rememberPosition() {
    const value = {
      search: discoveryLocationSearch(view),
      scrollY: window.scrollY,
    };
    const state: unknown = history.state;
    history.replaceState(
      {
        ...(state && typeof state === 'object' ? state : {}),
        irsalDiscoveryReturn: value,
      },
      '',
      window.location.href,
    );
    try {
      sessionStorage.setItem(returnKey, JSON.stringify(value));
      if (data?.scope === listingScope(view, saved))
        sessionStorage.setItem(listingKey, JSON.stringify(data));
    } catch {
      // The current browser history entry still carries the return position.
    }
  }
  function navigate(next: DiscoveryLocation) {
    const search = discoveryLocationSearch(next);
    if (search === discoveryLocationSearch(view)) {
      results.current?.scrollIntoView({ block: 'start' });
      return;
    }
    rememberPosition();
    history.pushState(
      {
        ...history.state,
        irsalDiscoveryReturn: {
          search,
          scrollY: results.current?.offsetTop ?? 0,
        },
      },
      '',
      '/events' + (search ? '?' + search : ''),
    );
    restoreScroll.current = null;
    setView(next);
    void load(next, saved);
    results.current?.scrollIntoView({ block: 'start' });
  }
  const appliedFilters = appliedFilterLabels(view);
  const visibleEvents =
    data?.events.filter((event) => !onlySaved || saved.includes(event.slug)) ??
    [];
  return (
    <main className="public-event-page discovery-page event-directory">
      <PublicEventHeader discovery />
      <section className="discovery-intro">
        <h1>Explore events</h1>
      </section>
      <div className="discovery-toolbar">
        <search aria-label="Find events" className="discovery-search-region">
          <form
            className="discovery-search"
            onSubmit={(event) => {
              event.preventDefault();
              navigate({ ...view, q: query.trim() });
            }}
          >
            <label htmlFor="discovery-search" className="sr-only">
              What are you looking for?
            </label>
            <Search size={18} aria-hidden="true" />
            <input
              id="discovery-search"
              value={query}
              maxLength={150}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search events"
            />
            <button
              type="submit"
              aria-label="Find events"
              className="discovery-icon-button"
            >
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
        </search>
        <DiscoveryFilterDrawer
          view={view}
          onApply={(filters) =>
            navigate({ ...view, ...filters, q: query.trim() })
          }
        />
      </div>
      {appliedFilters.length > 0 && (
        <div className="discovery-applied" aria-label="Applied filters">
          <p>{appliedFilters.join(' · ')}</p>
          <button
            type="button"
            className="discovery-reset"
            onClick={() => navigate({ ...view, ...emptyFilters })}
          >
            Clear filters
          </button>
        </div>
      )}
      <section
        className="discovery-results"
        aria-label="Events"
        aria-busy={busy}
        ref={results}
      >
        <div className="discovery-results-heading">
          <div>
            <h2>{onlySaved ? 'Your saved events' : 'Events'}</h2>
            <output className="discovery-refresh">
              {busy && data ? 'Updating events…' : ''}
            </output>
          </div>
          <button
            className="public-event-secondary"
            aria-pressed={onlySaved}
            onClick={() => {
              navigate({ ...view, onlySaved: !onlySaved });
            }}
          >
            <Bookmark size={16} />
            {onlySaved ? 'Show all events' : 'Saved on this device'}
          </button>
        </div>
        {error && (
          <div role="alert" className="public-event-error">
            {error}
            <button onClick={() => void load(view, saved)}>Try again</button>
          </div>
        )}
        {busy && !data ? (
          <LoadingIndicator label="Finding events" />
        ) : (
          data && (
            <>
              {!visibleEvents.length && !data.next ? (
                <div className="discovery-empty">
                  <CalendarDays size={32} />
                  <h3>
                    {onlySaved
                      ? 'A little space for future plans.'
                      : 'Nothing here just yet.'}
                  </h3>
                  <p>
                    {onlySaved
                      ? 'Save events with the bookmark button. Your list stays on this device.'
                      : 'Try another date or location, or check back for new gatherings.'}
                  </p>
                </div>
              ) : (
                <div className="discovery-grid">
                  {visibleEvents.map((event) => (
                    <EventCard
                      key={event.slug}
                      event={event}
                      saved={saved.includes(event.slug)}
                      onSave={toggle}
                      onOpen={rememberPosition}
                    />
                  ))}
                </div>
              )}
              {data.next &&
                !busy &&
                (more === 'loading' ? (
                  <LoadingIndicator
                    label="Loading more events"
                    className="discovery-more"
                  />
                ) : more === 'failed' ? (
                  <div className="discovery-more">
                    <button
                      type="button"
                      className="discovery-reset"
                      ref={retryButton}
                      onClick={() => {
                        retryFocus.current = { from: visibleEvents.length };
                        void loadMore();
                      }}
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <div
                    className="discovery-more"
                    ref={observeEnd}
                    aria-hidden="true"
                  />
                ))}
            </>
          )
        )}
        <output className="sr-only">{announcement}</output>
        {notice && <output className="discovery-notice">{notice}</output>}
      </section>
    </main>
  );
}
export function OrganizerPage({
  slug,
  initial,
}: {
  slug: string;
  initial: PublicOrganizer | null;
}) {
  const [data, setData] = useState(initial),
    [error, setError] = useState(''),
    [collection, setCollection] = useState(''),
    [past, setPast] = useState(false);
  const { saved, toggle, notice } = useSavedEvents();
  useEffect(() => {
    let active = true;
    void api<PublicOrganizer>('/api/organizers/public/' + slug)
      .then((value) => {
        if (active) {
          setData(value);
          const id = new URLSearchParams(window.location.search).get(
            'collection',
          );
          if (id && value.collections.some((c) => c.id === id))
            setCollection(id);
        }
      })
      .catch((cause) => {
        if (active) {
          setError(cause.message);
          setData(null);
        }
      });
    return () => {
      active = false;
    };
  }, [slug]);
  const [now] = useState(() => Date.now());
  const selected = data?.collections.find((c) => c.id === collection);
  const events =
    data?.events.filter(
      (e) =>
        (!selected || selected.eventSlugs.includes(e.slug)) &&
        (past
          ? !!e.endsAt && Date.parse(e.endsAt) <= now
          : !e.endsAt || Date.parse(e.endsAt) > now),
    ) ?? [];
  return (
    <main className="public-event-page discovery-page">
      <PublicEventHeader />
      {!data ? (
        error ? (
          <section className="discovery-empty">
            <h1>Organizer page unavailable</h1>
            <p>{error}</p>
            <Link href="/events">Explore other events</Link>
          </section>
        ) : (
          <LoadingIndicator label="Opening organizer page" page />
        )
      ) : (
        <>
          <section className="organizer-public-heading">
            <span className="organizer-monogram" aria-hidden="true">
              {data.name.slice(0, 1)}
            </span>
            <span className="discovery-eyebrow">
              Your host{data.city ? ' · ' + data.city : ''}
            </span>
            <h1>{data.name}</h1>
            <p>{data.bio}</p>
            {data.website && (
              <a
                href={data.website}
                target="_blank"
                rel="noreferrer"
                className="public-event-secondary"
              >
                Visit website <ArrowUpRight size={16} />
              </a>
            )}
          </section>
          <section className="discovery-results">
            <div className="discovery-results-heading">
              <div>
                <h2>{selected?.name ?? 'Gather with us'}</h2>
                {selected?.description && <p>{selected.description}</p>}
              </div>
              <div className="organizer-event-filters">
                <label htmlFor="organizer-collection">
                  Collection
                  <select
                    id="organizer-collection"
                    value={collection}
                    onChange={(e) => {
                      setCollection(e.target.value);
                      history.replaceState(
                        null,
                        '',
                        '/o/' +
                          slug +
                          (e.target.value
                            ? '?collection=' + e.target.value
                            : ''),
                      );
                    }}
                  >
                    <option value="">All events</option>
                    {data.collections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="public-event-secondary"
                  aria-pressed={past}
                  onClick={() => setPast(!past)}
                >
                  {past ? 'Show upcoming' : 'Past events'}
                </button>
              </div>
            </div>
            {!events.length ? (
              <div className="discovery-empty">
                <h3>
                  {past
                    ? 'No past events here.'
                    : 'The next gathering is taking shape.'}
                </h3>
                <p>Check back for more from {data.name}.</p>
              </div>
            ) : (
              <div className="discovery-grid">
                {events.map((event) => (
                  <EventCard
                    key={event.slug}
                    event={event}
                    saved={saved.includes(event.slug)}
                    onSave={toggle}
                  />
                ))}
              </div>
            )}
            {notice && <output className="discovery-notice">{notice}</output>}
          </section>
        </>
      )}
    </main>
  );
}
