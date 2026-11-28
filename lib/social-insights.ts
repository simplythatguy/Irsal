import { ApiError } from './server';
import { listZernioAccounts } from './zernio-accounts';
import { zernio, zernioProfile } from './zernio';
import { numericMetrics, object, objects } from './social-state';
import { providerPlatform } from './social-contract';
import type { AccountInsights } from './social-insights-contract';
const number = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const text = (v: unknown) => (typeof v === 'string' ? v : '');
export async function accountInsights(
  accountId: string | undefined,
  days: number,
): Promise<AccountInsights> {
  const accounts = (await listZernioAccounts(false)).accounts;
  const account = accountId
    ? accounts.find((a) => a.id === accountId)
    : accounts[0];
  if (accountId && !account)
    throw new ApiError('Account not found in your workspace.', 404);
  const to = new Date().toISOString().slice(0, 10),
    from = new Date(Date.now() - (days - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
  const output: AccountInsights = {
    accounts,
    accountId: account?.id ?? null,
    from,
    to,
    checkedAt: new Date().toISOString(),
    daily: [],
    followers: { current: null, growth: null, history: [] },
    bestTimes: [],
    frequency: [],
    decay: [],
    demographics: [],
    messaging: null,
    responseTime: null,
    warnings: [],
  };
  if (!account) return output;
  const scope = {
    accountId: account.profileId,
    profileId: zernioProfile(account.groupId),
    platform: providerPlatform(account.platform),
  };
  const queries: [string, string][] = [
    [
      'Daily engagement',
      'analytics/daily-metrics?' +
        new URLSearchParams({
          ...scope,
          fromDate: from,
          toDate: to,
          attribution: 'received',
          source: 'all',
        }),
    ],
    [
      'Followers',
      'accounts/follower-stats?' +
        new URLSearchParams({
          accountIds: account.profileId,
          profileId: scope.profileId,
          fromDate: from,
          toDate: to,
          granularity: 'daily',
        }),
    ],
    [
      'Posting times',
      'analytics/best-time?' + new URLSearchParams({ ...scope, source: 'all' }),
    ],
    [
      'Posting frequency',
      'analytics/posting-frequency?' +
        new URLSearchParams({ ...scope, source: 'all' }),
    ],
    [
      'Engagement over time',
      'analytics/content-decay?' +
        new URLSearchParams({ ...scope, source: 'all' }),
    ],
    [
      'Message volume',
      'analytics/inbox/volume?' +
        new URLSearchParams({ ...scope, fromDate: from, toDate: to }),
    ],
    [
      'Response time',
      'analytics/inbox/response-time?' +
        new URLSearchParams({ ...scope, fromDate: from, toDate: to }),
    ],
  ];
  if (account.platform === 'instagram')
    queries.push([
      'Audience',
      'analytics/instagram/demographics?' +
        new URLSearchParams({
          accountId: account.profileId,
          timeframe: 'this_month',
        }),
    ]);
  // Keep provider failures local to their section; never replace them with zeros.
  const results = await Promise.allSettled(
    queries.map(async ([section, path]) => ({
      section,
      data: await zernio(path),
    })),
  );
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.status === 'rejected') {
      output.warnings.push({
        section: queries[i][0],
        message:
          result.reason instanceof Error
            ? result.reason.message
            : 'Data is unavailable.',
      });
      continue;
    }
    const { section, data } = result.value;
    if (section === 'Daily engagement')
      output.daily = objects(data.dailyData)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(text(d.date)))
        .map((d) => ({
          date: text(d.date),
          metrics: numericMetrics(d.metrics),
        }));
    if (section === 'Followers') {
      const a = objects(data.accounts).find((a) => a._id === account.profileId);
      output.followers = {
        current: number(a?.currentFollowers),
        growth: number(a?.growth),
        history: objects(object(data.stats)[account.profileId]).flatMap((s) =>
          typeof s.date === 'string' && number(s.followers) !== null
            ? [{ date: s.date, count: Number(s.followers) }]
            : [],
        ),
      };
    }
    if (section === 'Posting times')
      output.bestTimes = objects(data.slots)
        .flatMap((s) =>
          number(s.day_of_week) !== null &&
          number(s.hour) !== null &&
          number(s.avg_engagement) !== null &&
          number(s.post_count) !== null
            ? [
                {
                  day: Number(s.day_of_week),
                  hour: Number(s.hour),
                  engagement: Number(s.avg_engagement),
                  posts: Number(s.post_count),
                },
              ]
            : [],
        )
        .filter(
          (s) =>
            s.day >= 0 &&
            s.day < 7 &&
            s.hour >= 0 &&
            s.hour < 24 &&
            s.posts > 0,
        )
        .sort((a, b) => b.engagement - a.engagement)
        .slice(0, 6);
    if (section === 'Posting frequency')
      output.frequency = objects(data.frequency)
        .filter((f) => f.platform === scope.platform)
        .flatMap((f) =>
          number(f.posts_per_week) !== null &&
          number(f.avg_engagement_rate) !== null &&
          number(f.weeks_count) !== null
            ? [
                {
                  posts: Number(f.posts_per_week),
                  rate: Number(f.avg_engagement_rate),
                  weeks: Number(f.weeks_count),
                },
              ]
            : [],
        );
    if (section === 'Engagement over time')
      output.decay = objects(data.buckets)
        .sort((a, b) => Number(a.bucket_order) - Number(b.bucket_order))
        .flatMap((b) =>
          text(b.bucket_label) &&
          number(b.avg_pct_of_final) !== null &&
          number(b.post_count) !== null
            ? [
                {
                  label: text(b.bucket_label),
                  percent: Number(b.avg_pct_of_final),
                  posts: Number(b.post_count),
                },
              ]
            : [],
        );
    if (section === 'Message volume')
      output.messaging = numericMetrics(data.summary);
    if (section === 'Response time')
      output.responseTime = numericMetrics(data.summary);
    if (section === 'Audience')
      output.demographics = Object.entries(object(data.demographics))
        .map(([dimension, entries]) => ({
          dimension,
          entries: objects(entries)
            .flatMap((e) =>
              text(e.dimension) && number(e.value) !== null
                ? [{ label: text(e.dimension), value: Number(e.value) }]
                : [],
            )
            .slice(0, 10),
        }))
        .filter((d) => d.entries.length > 0);
  }
  return output;
}
