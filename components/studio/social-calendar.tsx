'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/client';
import { openStudioHash, useStudioLocation } from '@/hooks/use-studio-location';
import { countLabel } from '@/lib/count-label';
import { dayLabel } from '@/lib/moment-label';
import { calendarOpeningDay, deliveryMoment, matchesDeliveryFilter, needsDeliveryAttention } from '@/lib/studio-overview';
import { eventDayKey } from '@/lib/studio-home';
import type { WorkspaceIndex } from '@/lib/workspace';
import { useReadCache } from './read-cache';
import type { SocialDelivery } from '@/lib/social-contract';
import { DeliveryRows } from './social-activity';
import { ReadPlaceholder } from './read-placeholder';
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Whole weeks around the month, Monday first, so the neighbouring days carry their posts too. */
function calendarWeeks(monthKey: string) {
  const month = new Date(monthKey + '-01T12:00:00');
  const lead = (month.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((lead + length) / 7) * 7;
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - lead);
  const days = Array.from({ length: cells }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  return {
    days,
    from: days[0].toISOString(),
    to: new Date(start.getFullYear(), start.getMonth(), start.getDate() + cells).toISOString(),
  };
}
type ActivityPage = { items: SocialDelivery[]; cursor: string | null };
/** The Activity list's first page, under the same cache key, so opening either view warms the other. */
function activityRead(filter: string) {
  return {
    key: 'activity:all:' + filter,
    fetch: async (signal: AbortSignal): Promise<ActivityPage> => {
      const page = await api<{ deliveries: SocialDelivery[]; nextCursor: string | null }>(
        '/api/publish?' + new URLSearchParams({ filter }),
        { signal },
      );
      return { items: page.deliveries, cursor: page.nextCursor };
    },
  };
}
/** Which part to draw: the month beside the chosen day's posts, or either alone (the wide Inbox
 * puts them in its two panes). */
export type CalendarPart = 'both' | 'month' | 'day';

/** Without a chosen day the calendar opens on the routed month, else where the posts are: today
 * when it has any, else the day of the post nearest to now, so it never opens on an empty month
 * while posts exist elsewhere. `pressed` marks the chosen day; a month shown beside the whole list
 * chooses none. `monthHref` moves the month without choosing a day. */
export function SocialCalendar({
  filter,
  dayHref,
  monthHref = dayHref,
  part = 'both',
  pressed = true,
}: {
  filter: string;
  dayHref: (day: string) => string;
  monthHref?: (day: string) => string;
  part?: CalendarPart;
  pressed?: boolean;
}) {
  const { query } = useStudioLocation();
  const cache = useReadCache();
  const [today] = useState(() => dayKey(new Date()));
  const routeDate = new Date((query.day ?? '') + 'T12:00:00');
  const routeDay = Number.isFinite(routeDate.getTime()) && dayKey(routeDate) === query.day ? query.day : null;
  const routeMonth = /^\d{4}-\d{2}$/.test(query.month ?? '') ? query.month + '-01' : null;
  const opening = useCallback(
    (page: ActivityPage) =>
      calendarOpeningDay(
        page.items.filter((d) => matchesDeliveryFilter(d, filter)),
        Date.now(),
        (instant) => dayKey(new Date(instant)),
      ),
    [filter],
  );
  const [opened, setOpened] = useState<{ filter: string; day: string } | null>(() => {
    const page = cache.peek<ActivityPage>(activityRead(filter).key);
    return page ? { filter, day: opening(page) } : null;
  });
  const openingDay = opened?.filter === filter ? opened.day : null;
  useEffect(() => {
    if (routeDay || routeMonth || openingDay) return;
    const controller = new AbortController();
    const read = activityRead(filter);
    void cache
      .read(read.key, read.fetch, false, controller.signal)
      .then((page) => setOpened({ filter, day: opening(page) }))
      .catch(() => {
        if (!controller.signal.aborted) setOpened({ filter, day: today });
      });
    return () => controller.abort();
  }, [routeDay, routeMonth, openingDay, filter, cache, opening, today]);
  const selected = routeDay ?? routeMonth ?? openingDay;
  if (!selected) return <ReadPlaceholder label="Reading scheduled posts" />;
  return (
    <CalendarMonth
      filter={filter}
      dayHref={dayHref}
      monthHref={monthHref}
      today={today}
      selected={selected}
      part={part}
      pressed={pressed}
    />
  );
}

function CalendarMonth({
  filter,
  dayHref,
  monthHref,
  today,
  selected,
  part,
  pressed,
}: {
  filter: string;
  dayHref: (day: string) => string;
  monthHref: (day: string) => string;
  today: string;
  selected: string;
  part: CalendarPart;
  pressed: boolean;
}) {
  const date = new Date(selected + 'T12:00:00');
  const month = new Date(date.getFullYear(), date.getMonth(), 1);
  const setSelected = (value: string) => {
    openStudioHash(dayHref(value));
  };
  const cache = useReadCache();
  const { days, from, to } = useMemo(() => calendarWeeks(selected.slice(0, 7)), [selected]);
  const [initial] = useState(() =>
    cache.peek<{ deliveries: SocialDelivery[]; nextCursor: string | null }>(
      '/api/publish?' +
        new URLSearchParams({ fromDate: from, toDate: to, limit: '100' }),
    ),
  );
  const readKey =
    '/api/publish?' +
    new URLSearchParams({ fromDate: from, toDate: to, limit: '100' });
  const [cohort, setCohort] = useState(readKey);
  const [posts, setPosts] = useState<SocialDelivery[]>(
      initial?.deliveries ?? [],
    ),
    [cursor, setCursor] = useState<string | null>(initial?.nextCursor ?? null),
    [busy, setBusy] = useState(!initial),
    [loaded, setLoaded] = useState(!!initial),
    [error, setError] = useState('');
  if (cohort !== readKey) {
    const cached = cache.peek<{
      deliveries: SocialDelivery[];
      nextCursor: string | null;
    }>(readKey);
    setCohort(readKey);
    setPosts(cached?.deliveries ?? []);
    setCursor(cached?.nextCursor ?? null);
    setLoaded(!!cached);
    setBusy(!cached);
    setError('');
  }
  const active = useRef<AbortController | null>(null);
  const load = useCallback(
    async (next?: string, force = false) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setError('');
      try {
        const q = new URLSearchParams({
          fromDate: from,
          toDate: to,
          limit: '100',
        });
        if (next) q.set('cursor', next);
        const url = '/api/publish?' + q;
        const cached = cache.peek<{
          deliveries: SocialDelivery[];
          nextCursor: string | null;
        }>(url);
        if (cached && !next) {
          setPosts(cached.deliveries);
          setLoaded(true);
          setCursor(cached.nextCursor);
        }
        const result = await cache.read(
          url,
          (sharedSignal) =>
            api<{ deliveries: SocialDelivery[]; nextCursor: string | null }>(url, {
              signal: sharedSignal,
            }),
          force,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setPosts((previous) =>
          next
            ? [
                ...new Map(
                  [...previous, ...result.deliveries].map((d) => [d.id, d]),
                ).values(),
              ]
            : result.deliveries,
        );
        setCursor(result.nextCursor);
        setLoaded(true);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [from, to, cache, setPosts],
  );
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    // Returning to the window refreshes the month, so it needs no refresh button.
    const refresh = () => void load(undefined, true);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
      active.current?.abort();
    };
  }, [load]);
  const changeMonth = (offset: number) => {
    openStudioHash(monthHref(dayKey(new Date(month.getFullYear(), month.getMonth() + offset, 1))));
  };
  const [events] = useState(() => {
    const byDay = new Map<string, { id: string; name: string }[]>();
    const now = Date.now();
    for (const row of cache.peek<WorkspaceIndex>('/api/workspace')?.designs ?? []) {
      const key = row.archived ? null : eventDayKey(row, now);
      if (key) byDay.set(key, [...(byDay.get(key) ?? []), { id: row.id, name: row.name }]);
    }
    return byDay;
  });
  const postsByDay = useMemo(() => {
    const grouped = new Map<string, SocialDelivery[]>();
    for (const post of posts) {
      if (!matchesDeliveryFilter(post, filter)) continue;
      const key = dayKey(
        new Date(post.scheduledAt ?? post.publishedAt ?? post.createdAt),
      );
      const day = grouped.get(key);
      if (day) day.push(post);
      else grouped.set(key, [post]);
    }
    return grouped;
  }, [posts, filter]);
  // Newest first, as the list orders a day, so a day reads the same in both views.
  const selectedPosts = [...(postsByDay.get(selected) ?? [])].sort((a, b) => deliveryMoment(b) - deliveryMoment(a));
  const monthKey = dayKey(month).slice(0, 7);
  const shown = [...postsByDay].reduce((sum, [key, day]) => sum + (key.startsWith(monthKey) ? day.length : 0), 0);
  const selectedEvents = events.get(selected) ?? [];
  return (
    <div className="social-calendar" data-part={part}>
      {part !== 'day' && (
        <section className="social-calendar-month" aria-labelledby="social-calendar-title">
          <div className="social-calendar-heading">
            <h3 id="social-calendar-title">
              {month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
              {shown > 0 && (
                <span className="social-calendar-total">
                  {' · '}
                  {countLabel(shown, 'post')}
                </span>
              )}
            </h3>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous month"
              data-prefetch-href={monthHref(dayKey(new Date(month.getFullYear(), month.getMonth() - 1, 1)))}
              onClick={() => changeMonth(-1)}
            >
              <ChevronLeft size={18} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next month"
              data-prefetch-href={monthHref(dayKey(new Date(month.getFullYear(), month.getMonth() + 1, 1)))}
              onClick={() => changeMonth(1)}
            >
              <ChevronRight size={18} />
            </Button>
          </div>
          {error && (
            <p className="inbox-error" role="alert">
              {error}
            </p>
          )}
          <fieldset className="social-calendar-grid" aria-label="Choose a day">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
              <span key={i} className="social-calendar-weekday" aria-hidden="true">
                {d}
              </span>
            ))}
            {days.map((date) => {
              const key = dayKey(date),
                items = postsByDay.get(key) ?? [],
                named = events.get(key) ?? [];
              return (
                <button
                  key={key}
                  data-prefetch-href={dayHref(key)}
                  aria-pressed={pressed && selected === key}
                  aria-current={key === today ? 'date' : undefined}
                  aria-label={[
                    date.toLocaleDateString([], { dateStyle: 'full' }),
                    ...named.map((event) => event.name),
                    `${items.length} ${cursor ? 'loaded ' : ''}${items.length === 1 ? 'post' : 'posts'}`,
                    ...(items.some(needsDeliveryAttention) ? ['needs attention'] : []),
                  ].join(', ')}
                  data-attention={items.some(needsDeliveryAttention) || undefined}
                  data-outside={date.getMonth() !== month.getMonth() || undefined}
                  data-event={named.length > 0 || undefined}
                  onClick={() => setSelected(key)}
                >
                  <time dateTime={key}>{date.getDate()}</time>
                  {/* One mark for posts, a dot each up to three; an event's own day rings its date. */}
                  {items.length > 0 && (
                    <span className="social-calendar-marks" aria-hidden="true">
                      {items.slice(0, 3).map((item) => (
                        <span key={item.id} />
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
          </fieldset>
          {cursor && (
            <div className="social-calendar-coverage">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                data-prefetch-read={
                  '/api/publish?' +
                  new URLSearchParams({
                    fromDate: from,
                    toDate: to,
                    limit: '100',
                    cursor,
                  })
                }
                onClick={() => void load(cursor)}
              >
                Load more posts
              </Button>
            </div>
          )}
        </section>
      )}
      {part !== 'month' && (
        <section className="social-calendar-day" aria-labelledby="social-calendar-day-title">
          <h3 id="social-calendar-day-title" className="ibx-day-label">
            {dayLabel(date)}
            {Math.abs(date.getTime() - new Date(today + 'T12:00:00').getTime()) < 6 * 86_400_000 &&
              ' · ' + date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
          </h3>
          {selectedEvents.map((event) => (
            <a key={event.id} className="social-calendar-event" href={'#event/' + event.id} data-prefetch-href={'#event/' + event.id}>
              {event.name}
            </a>
          ))}
          {!loaded && busy ? (
            <ReadPlaceholder label="Reading scheduled posts" />
          ) : selectedPosts.length ? (
            <DeliveryRows
              deliveries={selectedPosts}
              onUpdate={(updated) =>
                setPosts((previous) =>
                  previous.map((p) => (p.id === updated.id ? updated : p)),
                )
              }
            />
          ) : (
            !selectedEvents.length && (
              <p className="social-muted">{cursor ? 'No loaded posts on this day' : 'No posts on this day'}</p>
            )
          )}
        </section>
      )}
    </div>
  );
}
