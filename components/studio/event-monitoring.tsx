'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClimbingCount } from './climbing-count';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import {
  analyticsQuery,
  analyticsRange,
  type AnalyticsPage,
} from '@/lib/analytics-cache';
import {
  eventMonitoringPosts,
  eventPostsWithReceipts,
  eventUpcomingPostsUrl,
  monitoringMetrics,
  monitoringMetric,
  monitoringComparison,
  previousMonitoringPost,
} from '@/lib/event-monitoring';
import type {
  SocialAnalyticsPost,
  SocialDelivery,
} from '@/lib/social-contract';
import { DELIVERY_LABELS, FORMAT_NAMES, PLATFORM_NAMES } from '@/lib/social-contract';
import { mergeSocialDeliveries } from '@/lib/social-state';
import { matchesDeliveryFilter } from '@/lib/studio-overview';
import { parseStudioRoute, studioRouteHref } from '@/lib/studio-route';
import { useStudioState } from '@/hooks/use-studio-state';
import { useStudioLocation } from '@/hooks/use-studio-location';
import { useReadCache } from './read-cache';
import { ReadPlaceholder } from './read-placeholder';
import { ChoiceSelect } from './choice-select';
import { DeliveryBadge, DeliveryDetail, PostThumb } from './social-activity';
import { momentLabel, wrapBeforeSeparators } from '@/lib/moment-label';

type ReceiptPage = {
  deliveries: SocialDelivery[];
  updates?: SocialDelivery[];
  nextCursor: string | null;
};
const noReceipts: SocialDelivery[] = [];
const moving = new Set([
  'queued',
  'submitting',
  'scheduled',
  'publishing',
  'retrying',
  'unconfirmed',
  'cancelling',
  'deleting',
]);
const statusChoices = [
  { value: 'all', label: 'All posts' },
  { value: 'scheduled', label: 'Upcoming' },
  { value: 'published', label: DELIVERY_LABELS.published },
  { value: 'attention', label: 'Needs attention' },
  { value: 'deleted', label: 'Deleted' },
];
const periodChoices = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last year' },
];

function reportedMetrics(
  post: SocialAnalyticsPost,
  keys: readonly { key: string; label: string }[] = monitoringMetrics,
) {
  return [
    ...keys.flatMap((metric) => {
      const value = monitoringMetric(post, metric.key);
      return value === null ? [] : [{ ...metric, value }];
    }),
    ...(post.guests?.going
      ? [{ key: 'going', label: 'Going', value: post.guests.going }]
      : []),
    ...(post.guests?.checkedIn
      ? [
          {
            key: 'checked-in',
            label: 'Checked in',
            value: post.guests.checkedIn,
          },
        ]
      : []),
  ];
}

function postsHref(eventId: string, post: string) {
  const route = parseStudioRoute(window.location.hash);
  const query = new URLSearchParams(
    route?.kind === 'event' ? route.query : undefined,
  );
  if (post) query.set('post', post);
  else query.delete('post');
  return studioRouteHref({
    kind: 'event',
    eventId,
    screen: 'manage',
    row: 'posts',
    query,
    chat: route?.kind === 'event' && route.chat,
  });
}

const postTime = (post: SocialDelivery) =>
  new Date(post.publishedAt ?? post.scheduledAt ?? post.createdAt);

/** Manage → Posts: the event's delivery receipts and their reported metrics, newest first. */
/** One tabular line over the posts: how many are live, and the guests they brought. */
function PostsSummary({ posts }: { posts: readonly Pick<SocialAnalyticsPost, 'status' | 'guests'>[] }) {
  const live = posts.filter((post) => post.status === 'published').length;
  const going = posts.reduce((sum, post) => sum + (post.guests?.going ?? 0), 0);
  const noun = (count: number) => (count === 1 ? 'post' : 'posts');
  return (
    <p className="v2m-posts-summary ds-num">
      {live === posts.length ? (
        <>
          <b>{live}</b> {noun(live)} live
        </>
      ) : live ? (
        <>
          <b>{live}</b> of {posts.length} {noun(posts.length)} live
        </>
      ) : (
        <>
          <b>{posts.length}</b> {noun(posts.length)}
        </>
      )}
      {going > 0 && ` · brought ${going} ${going === 1 ? 'guest' : 'guests'}`}
    </p>
  );
}

export function ManagePosts({ eventId }: { eventId: string }) {
  const cache = useReadCache();
  const location = useStudioLocation();
  const [days, setDays] = useStudioState('monitoring-period', '30');
  const [status, setStatus] = useStudioState('posts-status:' + eventId, 'all');
  const [account, setAccount] = useStudioState(
    'monitoring-account:' + eventId,
    '',
  );
  const [search, setSearch] = useStudioState(
    'monitoring-search:' + eventId,
    '',
  );
  const range = analyticsRange(Number(days));
  const url = analyticsQuery(range, '', '', undefined, {
    eventId,
    accountId: account,
    search,
  });
  const readKey = eventId + ':' + url;
  const [state, setState] = useState(() => ({
    key: readKey,
    data: cache.peek<AnalyticsPage>(url) ?? null,
    busy: !cache.peek(url),
    error: '',
  }));
  let current = state;
  if (state.key !== readKey) {
    current = {
      key: readKey,
      data: cache.peek<AnalyticsPage>(url) ?? null,
      busy: !cache.peek(url),
      error: '',
    };
    setState(current);
  }
  const upcomingUrl = eventUpcomingPostsUrl(eventId);
  const [receiptState, setReceipts] = useState(() => ({
    eventId,
    items: cache.peek<ReceiptPage>(upcomingUrl)?.deliveries ?? noReceipts,
    error: '',
  }));
  let receipts = receiptState;
  if (receiptState.eventId !== eventId) {
    receipts = {
      eventId,
      items: cache.peek<ReceiptPage>(upcomingUrl)?.deliveries ?? noReceipts,
      error: '',
    };
    setReceipts(receipts);
  }
  const generation = useRef(0);
  const loadedPages = useRef<{ key: string; cursors: (string | undefined)[] }>({
    key: readKey,
    cursors: [undefined],
  });
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const activeRead = useRef<AbortController | null>(null);
  const tracked = useRef<string[]>([]);
  const load = useCallback(
    async (cursor?: string, force = false, signal?: AbortSignal) => {
      if (signal?.aborted) return;
      activeRead.current?.abort();
      const controller = new AbortController();
      activeRead.current = controller;
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const version = ++generation.current;
      setState((value) =>
        value.key === readKey ? { ...value, busy: true, error: '' } : value,
      );
      try {
        if (loadedPages.current.key !== readKey)
          loadedPages.current = { key: readKey, cursors: [undefined] };
        const cursors = cursor ? [cursor] : loadedPages.current.cursors;
        const pages = await Promise.all(
          cursors.map((pageCursor) => {
            const nextUrl = pageCursor
              ? url + '&cursor=' + encodeURIComponent(pageCursor)
              : url;
            return cache.read(
              nextUrl,
              (sharedSignal) =>
                api<AnalyticsPage>(nextUrl, { signal: sharedSignal }),
              force,
              controller.signal,
            );
          }),
        );
        if (controller.signal.aborted || version !== generation.current) return;
        const lastPage = pages.at(-1)!;
        const data: AnalyticsPage = {
          ...lastPage,
          posts: [
            ...new Map(
              pages
                .flatMap((page) => page.posts)
                .map((post) => [post.id, post]),
            ).values(),
          ],
          refreshing: pages.some((page) => page.refreshing),
        };
        if (cursor && !loadedPages.current.cursors.includes(cursor))
          loadedPages.current.cursors.push(cursor);
        setState((value) =>
          value.key !== readKey
            ? value
            : {
                ...value,
                data:
                  cursor && value.data
                    ? {
                        ...data,
                        posts: [
                          ...new Map(
                            [...value.data.posts, ...data.posts].map((post) => [
                              post.id,
                              post,
                            ]),
                          ).values(),
                        ],
                      }
                    : data,
                busy: false,
                error: '',
              },
        );
      } catch (cause) {
        if (!controller.signal.aborted && version === generation.current)
          setState((value) =>
            value.key === readKey
              ? { ...value, busy: false, error: (cause as Error).message }
              : value,
          );
      } finally {
        signal?.removeEventListener('abort', abort);
        if (activeRead.current === controller) activeRead.current = null;
      }
    },
    [cache, url, readKey],
  );
  const syncReceipts = useCallback(
    async (signal: AbortSignal) => {
      const ids = tracked.current;
      const receiptUrl = eventUpcomingPostsUrl(eventId, ids);
      try {
        const page = ids.length
          ? await api<ReceiptPage>(receiptUrl, { signal })
          : await cache.read(
              receiptUrl,
              (sharedSignal) =>
                api<ReceiptPage>(receiptUrl, { signal: sharedSignal }),
              true,
              signal,
            );
        if (signal.aborted) return;
        setReceipts((value) =>
          value.eventId !== eventId
            ? value
            : {
                eventId,
                items: mergeSocialDeliveries(value.items, [
                  ...page.deliveries,
                  ...(page.updates ?? []),
                ]),
                error: '',
              },
        );
      } catch (cause) {
        if (!signal.aborted)
          setReceipts((value) =>
            value.eventId === eventId
              ? { ...value, error: (cause as Error).message }
              : value,
          );
      }
    },
    [cache, eventId],
  );
  const cancelPending = useCallback(() => {
    generation.current++;
    activeRead.current?.abort();
  }, []);
  useEffect(() => {
    if (!eventId) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted)
        void load(undefined, false, controller.signal);
    });
    const refresh = () => {
      if (document.visibilityState === 'visible')
        void load(undefined, true, controller.signal);
    };
    const timer = setInterval(refresh, 60_000);
    window.addEventListener('online', refresh);
    return () => {
      controller.abort();
      cancelPending();
      clearInterval(timer);
      window.removeEventListener('online', refresh);
    };
  }, [eventId, load, cancelPending]);
  useEffect(() => {
    if (!eventId) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void syncReceipts(controller.signal);
    });
    const check = () => {
      if (document.visibilityState === 'visible')
        void syncReceipts(controller.signal);
    };
    const timer = setInterval(check, 8000);
    window.addEventListener('online', check);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [eventId, syncReceipts]);
  const posts = eventPostsWithReceipts(
    current.data?.posts ?? [],
    receipts.items,
  );
  useEffect(() => {
    tracked.current = posts
      .filter((post) => !post.hiddenAt && moving.has(post.status))
      .map((post) => post.id);
  });
  const visible = eventMonitoringPosts(posts, eventId, account, search).filter(
    (post) => matchesDeliveryFilter(post, status),
  );
  const choices = current.data?.accounts ?? [
    ...new Map(
      eventMonitoringPosts(posts, eventId).map((post) => [
        post.account.id,
        post.account,
      ]),
    ).values(),
  ];
  const requested = location.query.post ?? '';
  const detail = requested
    ? eventMonitoringPosts(posts, eventId).find((post) => post.id === requested)
    : undefined;
  const busy = current.busy;
  const error = current.error || receipts.error;
  function updated(delivery: SocialDelivery) {
    cache.invalidatePrefix('/api/social/analytics?');
    cache.invalidatePrefix('/api/publish?');
    setReceipts((value) =>
      value.eventId === eventId
        ? { ...value, items: mergeSocialDeliveries(value.items, [delivery]) }
        : value,
    );
  }
  function refreshAll() {
    void load(undefined, true);
    const controller = new AbortController();
    void syncReceipts(controller.signal);
  }
  const filtered = !!(search || account || status !== 'all');
  // Filters appear once there is more than one post to sort, and stay while any is set.
  const [sortable, setSortable] = useState(false);
  if (!sortable && eventMonitoringPosts(posts, eventId).length > 1) setSortable(true);
  return (
    <div className="event-monitoring-posts">
      {(sortable || filtered || days !== '30') && (
      <div className="event-monitoring-toolbar">
        <Input
          aria-label="Search event posts"
          placeholder="Search posts"
          maxLength={200}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="event-monitoring-filters">
          <ChoiceSelect
            aria-label="Post status"
            value={status}
            onValueChange={setStatus}
            items={statusChoices}
          />
          <ChoiceSelect
            aria-label="Post account"
            value={account}
            onValueChange={setAccount}
            items={[
              {
                value: '',
                label: 'All accounts',
                prefetchRead: analyticsQuery(
                  analyticsRange(Number(days)),
                  '',
                  '',
                  undefined,
                  {
                    eventId,
                    search,
                  },
                ),
              },
              ...(account && !choices.some((choice) => choice.id === account)
                ? [{ value: account, label: 'Selected account' }]
                : []),
              ...choices.map((choice) => ({
                value: choice.id,
                label: `${choice.name} · ${PLATFORM_NAMES[choice.platform]}`,
                prefetchRead: analyticsQuery(
                  analyticsRange(Number(days)),
                  '',
                  '',
                  undefined,
                  {
                    eventId,
                    accountId: choice.id,
                    search,
                  },
                ),
              })),
            ]}
          />
          <ChoiceSelect
            aria-label="Post period"
            value={days}
            onValueChange={setDays}
            items={periodChoices.map((choice) => ({
              ...choice,
              prefetchRead: analyticsQuery(
                analyticsRange(Number(choice.value)),
                '',
                '',
                undefined,
                { eventId, accountId: account, search },
              ),
            }))}
          />
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh event posts"
          title="Refresh event posts"
          disabled={busy || !eventId}
          onClick={refreshAll}
        >
          <RefreshCw size={17} className={busy ? 'animate-spin' : ''} />
        </Button>
      </div>
      )}
      {error && (
        <p className="event-management-error" role="alert">
          {error}
        </p>
      )}
      {visible.length > 0 && <PostsSummary posts={visible} />}
      {current.data?.sandbox && (
        <p className="social-sandbox v2m-sandbox">
          Sandbox · Test receipts and metrics, not real engagement
        </p>
      )}
      {!current.data && busy ? (
        <ReadPlaceholder label="Opening event posts" />
      ) : (
        <div className="event-post-list" aria-busy={busy}>
          {visible.map((post) => {
            // Rows omit reported zeros; the post detail keeps every reported value.
            const metrics = reportedMetrics(post).filter(
              (m) => m.value !== 0 && m.key !== 'going' && m.key !== 'checked-in',
            );
            const going = post.guests?.going ?? 0;
            const checkedIn = post.guests?.checkedIn ?? 0;
            return (
              <button
                key={post.id}
                type="button"
                className="event-post-row"
                onClick={(event) => {
                  detailTrigger.current = event.currentTarget;
                  window.location.hash = postsHref(eventId, post.id);
                }}
                data-prefetch-read={
                  '/api/publish/' + encodeURIComponent(post.id)
                }
              >
                <PostThumb delivery={post} />
                <span className="event-post-row-body">
                  <span className="event-post-row-heading">
                    <strong>{post.account.name}</strong>
                    <small>
                      <span className="sr-only">{PLATFORM_NAMES[post.account.platform]} · </span>
                      {wrapBeforeSeparators(FORMAT_NAMES[post.format] + ' · ')}
                      <time dateTime={postTime(post).toISOString()}>
                        {wrapBeforeSeparators(momentLabel(postTime(post)))}
                      </time>
                      {wrapBeforeSeparators((post.sandbox && !current.data?.sandbox ? ' · Sandbox' : '') + ' · ')}
                      <DeliveryBadge delivery={post} />
                    </small>
                  </span>
                  <span className="event-post-caption">{post.caption || post.label || post.designName}</span>
                  {going > 0 && (
                    <span className="event-post-result">
                      Brought <ClimbingCount id={'post-going:' + post.id} value={going} />{' '}
                      {going === 1 ? 'guest' : 'guests'}
                      {checkedIn > 0 && (
                        <>
                          {' · '}
                          <ClimbingCount id={'post-in:' + post.id} value={checkedIn} /> checked in
                        </>
                      )}
                    </span>
                  )}
                  {post.error && (
                    <small
                      className={
                        'event-post-row-error' +
                        (post.status === 'failed' ? ' social-error' : '')
                      }
                    >
                      {post.error}
                    </small>
                  )}
                  {metrics.length > 0 && (
                    <dl className="event-post-row-metrics">
                      {metrics.map((metric) => (
                        <div key={metric.key}>
                          <dt>{metric.value === 1 ? metric.label.replace(/s$/, '') : metric.label}</dt>
                          <dd>{metric.value.toLocaleString()}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </span>
                <ChevronRight className="event-post-row-chevron" size={16} aria-hidden="true" />
              </button>
            );
          })}
          {!visible.length && !busy && !error && (
            <p className="inbox-empty">
              {filtered
                ? 'No event posts match these filters.'
                : 'No Irsal posts for this event in this period.'}
            </p>
          )}
        </div>
      )}
      {current.data?.nextCursor && (
        <div className="event-management-actions">
          <Button
            variant="outline"
            disabled={busy}
            data-prefetch-read={
              url + '&cursor=' + encodeURIComponent(current.data.nextCursor)
            }
            onClick={() => void load(current.data!.nextCursor!)}
          >
            Load more posts
          </Button>
        </div>
      )}
      <Dialog
        open={!!requested}
        onOpenChange={(open) => {
          if (!open && location.query.post)
            window.location.hash = postsHref(eventId, '');
        }}
      >
        <DialogContent
          className="social-post-dialog event-monitoring-detail"
          finalFocus={detailTrigger}
        >
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle>{detail.account.name}</DialogTitle>
                <DialogDescription>
                  {PLATFORM_NAMES[detail.account.platform]} ·{' '}
                  {momentLabel(postTime(detail))}
                </DialogDescription>
              </DialogHeader>
              <DeliveryDetail
                key={detail.id}
                delivery={detail}
                onUpdate={updated}
                performance={
                  detail.status === 'published' ? (
                    <PostMetrics
                      post={detail}
                      posts={posts}
                      partial={!!current.data?.nextCursor}
                    />
                  ) : undefined
                }
              />
            </>
          ) : requested && !current.data && busy ? (
            <>
              <DialogHeader>
                <DialogTitle>Post</DialogTitle>
              </DialogHeader>
              <ReadPlaceholder label="Opening post" />
            </>
          ) : requested ? (
            <OutsidePost id={requested} eventId={eventId} onUpdate={updated} />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A linked post outside the loaded period still opens from its own receipt. */
function OutsidePost({
  id,
  eventId,
  onUpdate,
}: {
  id: string;
  eventId: string;
  onUpdate: (delivery: SocialDelivery) => void;
}) {
  const cache = useReadCache();
  const url = '/api/publish/' + encodeURIComponent(id);
  const [read, setRead] = useState<{
    delivery: SocialDelivery | null;
    error: string;
  }>(() => ({
    delivery: cache.peek<{ delivery: SocialDelivery }>(url)?.delivery ?? null,
    error: '',
  }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void cache
      .read(
        url,
        (sharedSignal) =>
          api<{ delivery: SocialDelivery }>(url, { signal: sharedSignal }),
        attempt > 0,
        controller.signal,
      )
      .then((result) => {
        if (!controller.signal.aborted)
          setRead({ delivery: result.delivery, error: '' });
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setRead((value) => ({ ...value, error: (cause as Error).message }));
      });
    return () => controller.abort();
  }, [cache, url, attempt]);
  const delivery =
    read.delivery?.id === id && read.delivery.designId === eventId
      ? read.delivery
      : null;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{delivery?.account.name ?? 'Post'}</DialogTitle>
        {delivery && (
          <DialogDescription>
            {PLATFORM_NAMES[delivery.account.platform]} ·{' '}
            {momentLabel(postTime(delivery))}
          </DialogDescription>
        )}
      </DialogHeader>
      {delivery ? (
        <DeliveryDetail
          key={delivery.id}
          delivery={delivery}
          onUpdate={(next) => {
            setRead({ delivery: next, error: '' });
            onUpdate(next);
          }}
        />
      ) : read.error ? (
        <div role="alert" className="event-management-actions">
          <p className="event-management-error">{read.error}</p>
          <Button variant="outline" onClick={() => setAttempt((v) => v + 1)}>
            Try again
          </Button>
        </div>
      ) : read.delivery ? (
        <p className="inbox-empty">This post belongs to another event.</p>
      ) : (
        <ReadPlaceholder label="Opening post" />
      )}
    </>
  );
}

function PostMetrics({
  post,
  posts,
  partial,
}: {
  post: SocialAnalyticsPost;
  posts: SocialAnalyticsPost[];
  partial: boolean;
}) {
  const previous = previousMonitoringPost(post, posts);
  const latest = [...post.records].sort(
    (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt),
  )[0];
  const extra = Object.keys(latest?.metrics ?? {})
    .filter(
      (key) =>
        !monitoringMetrics.some((metric) => metric.key === key) &&
        key !== 'retweets',
    )
    .map((key) => ({ key, label: key.replaceAll('_', ' ') }));
  const metrics = reportedMetrics(post, [...monitoringMetrics, ...extra]);
  const comparisons = previous
    ? monitoringMetrics.flatMap((metric) => {
        const comparison = monitoringComparison(post, previous, metric.key);
        return comparison ? [{ ...metric, comparison }] : [];
      })
    : [];
  return (
    <div className="event-post-performance">
      {metrics.length > 0 && (
        <dl className="event-post-metrics">
          {metrics.map((metric) => (
            <div key={metric.key}>
              <dt>{metric.label}</dt>
              <dd>{metric.value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="event-management-note">
        {latest
          ? `Lifetime totals · Updated ${momentLabel(latest.recordedAt)}`
          : 'No metrics reported yet'}
      </p>
      {post.statsUnavailable && (
        <p className="event-management-note">{post.statsUnavailable}</p>
      )}
      {previous && comparisons.length > 0 && (
        <section className="event-management-section">
          <h3>Compared with the previous post</h3>
          <p className="event-management-note">
            Same account and format ·{' '}
            {momentLabel(previous.publishedAt!)}. Lifetime
            totals have different collection periods.
            {partial ? ' Uses loaded posts in this period.' : ''}
          </p>
          <dl className="event-post-comparison">
            {comparisons.map(({ key, label, comparison }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {`${comparison.difference > 0 ? '+' : ''}${comparison.difference.toLocaleString()}${comparison.percent !== null ? ` (${comparison.percent > 0 ? '+' : ''}${comparison.percent.toFixed(1)}%)` : ''}`}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
