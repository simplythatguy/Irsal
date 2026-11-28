import { api } from './client.ts';
import type { ReadCache } from './read-cache.ts';
import type { SocialAccount, SocialAnalyticsPost } from './social-contract.ts';

export type AnalyticsPage = {
  posts: SocialAnalyticsPost[];
  nextCursor: string | null;
  refreshing: boolean;
  sandbox: boolean;
  accounts?: SocialAccount[];
};

export type AnalyticsScope = {
  eventId?: string;
  accountId?: string;
  search?: string;
};

export function analyticsRange(days: number) {
  const to = new Date(),
    from = new Date();
  from.setDate(from.getDate() - days + 1);
  const day = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return { from: day(from), to: day(to) };
}

export function analyticsQuery(
  range: { from: string; to: string },
  platform = '',
  format = '',
  next?: string,
  scope: AnalyticsScope = {},
) {
  const start = new Date(range.from + 'T00:00:00');
  const end = new Date(range.to + 'T00:00:00');
  end.setDate(end.getDate() + 1);
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end <= start
  )
    throw Error('Choose a valid date range.');
  const query = new URLSearchParams({
    from: start.toISOString(),
    to: end.toISOString(),
  });
  if (platform) query.set('platform', platform);
  if (format) query.set('format', format);
  if (next) query.set('cursor', next);
  if (scope.eventId) query.set('event', scope.eventId);
  if (scope.accountId) query.set('account', scope.accountId);
  if (scope.search?.trim()) query.set('search', scope.search.trim());
  return '/api/social/analytics?' + query;
}

export function prefetchAnalytics(cache: ReadCache) {
  const url = analyticsQuery(analyticsRange(30));
  void cache.read(url, (sharedSignal) =>
    api<AnalyticsPage>(url, { signal: sharedSignal }),
  ).catch(() => {});
}
