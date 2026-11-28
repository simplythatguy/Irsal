import type { SocialAnalyticsPost, SocialDelivery } from './social-contract.ts';
import { latestMetrics, mergeSocialDeliveries } from './social-state.ts';

export const monitoringMetrics = [
  { key: 'impressions', label: 'Views' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'shares', label: 'Shares' },
  { key: 'reposts', label: 'Reposts' },
] as const;

/** Provider snapshots are cumulative, so use one latest snapshot, never a sum. */
export function monitoringMetric(
  post: SocialAnalyticsPost,
  key: string,
): number | null {
  if (post.status !== 'published') return null;
  const record = latestMetrics(post.records);
  const value =
    record?.metrics[key] ??
    (key === 'reposts' ? record?.metrics.retweets : undefined);
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/** Event identity is designId. campaignName/campaignId refer to organizations. */
export function eventMonitoringPosts(
  posts: SocialAnalyticsPost[],
  eventId: string,
  accountId = '',
  search = '',
) {
  const needle = search.trim().toLocaleLowerCase();
  return [...new Map(posts.map((post) => [post.id, post])).values()]
    .filter(
      (post) =>
        post.designId === eventId &&
        !post.hiddenAt &&
        (!accountId || post.account.id === accountId) &&
        (!needle ||
          `${post.caption} ${post.account.name} ${post.designName}`
            .toLocaleLowerCase()
            .includes(needle)),
    )
    .sort(
      (a, b) =>
        Date.parse(b.publishedAt ?? b.scheduledAt ?? b.createdAt) -
        Date.parse(a.publishedAt ?? a.scheduledAt ?? a.createdAt),
    );
}

/** Upcoming receipts lie outside the metrics window, so Posts reads them separately. */
export function eventUpcomingPostsUrl(eventId: string, tracked: string[] = []) {
  const query = new URLSearchParams({
    design: eventId,
    filter: 'scheduled',
    limit: '100',
  });
  if (tracked.length) query.set('tracked', tracked.slice(0, 200).join(','));
  return '/api/publish?' + query;
}

/** The newest receipt state wins; metrics and guest counts stay with the analytics row. */
export function eventPostsWithReceipts(
  posts: SocialAnalyticsPost[],
  receipts: SocialDelivery[],
): SocialAnalyticsPost[] {
  if (!receipts.length) return posts;
  const analytics = new Map(posts.map((post) => [post.id, post]));
  return mergeSocialDeliveries(posts, receipts).map((delivery) => ({
    records: [],
    statsUnavailable: null,
    guests: null,
    ...analytics.get(delivery.id),
    ...delivery,
  }));
}

/** Compare only the same account/provider/platform/format in the same live/test scope. */
export function previousMonitoringPost(
  post: SocialAnalyticsPost,
  posts: SocialAnalyticsPost[],
) {
  if (post.status !== 'published' || !post.publishedAt) return null;
  const publishedAt = Date.parse(post.publishedAt);
  let previous: SocialAnalyticsPost | null = null;
  let previousTime = -Infinity;
  for (const candidate of posts) {
    if (
      candidate.id === post.id ||
      candidate.hiddenAt ||
      candidate.status !== 'published' ||
      !candidate.publishedAt ||
      candidate.account.id !== post.account.id ||
      candidate.account.platform !== post.account.platform ||
      candidate.account.provider !== post.account.provider ||
      candidate.format !== post.format ||
      candidate.sandbox !== post.sandbox
    )
      continue;
    const time = Date.parse(candidate.publishedAt);
    if (time < publishedAt && time > previousTime) {
      previous = candidate;
      previousTime = time;
    }
  }
  return previous;
}

export function monitoringComparison(
  post: SocialAnalyticsPost,
  previous: SocialAnalyticsPost | null,
  key: string,
) {
  const current = monitoringMetric(post, key);
  const earlier = previous ? monitoringMetric(previous, key) : null;
  if (current === null || earlier === null) return null;
  return {
    current,
    previous: earlier,
    difference: current - earlier,
    percent: earlier > 0 ? ((current - earlier) / earlier) * 100 : null,
  };
}
