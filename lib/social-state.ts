import { providerPlatform, safeWebUrl } from './social-platforms.ts';
import type {
  DeliveryStatus,
  MetricRecord,
  SocialAccount,
  SocialDelivery,
  SocialAnalyticsPost,
  SocialComment,
} from './social-contract';

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value))
    return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonicalJson(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}
export function objects(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? (value.filter(
        (v) => v && typeof v === 'object' && !Array.isArray(v),
      ) as Record<string, unknown>[])
    : [];
}
export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
export function numericMetrics(value: unknown) {
  return Object.fromEntries(
    Object.entries(object(value)).filter(
      ([k, v]) =>
        /^[a-zA-Z0-9_.]{1,100}$/.test(k) &&
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v >= 0,
    ),
  ) as Record<string, number>;
}
export function platformResult(
  post: Record<string, unknown>,
  account: SocialAccount,
) {
  return objects(post.platforms).find(
    (p) =>
      p.profile_id === account.profileId &&
      p.platform === providerPlatform(account.platform),
  );
}
export function providerDeliveryState(
  post: Record<string, unknown>,
  account: SocialAccount,
  scheduledAt: string | null,
): {
  status: DeliveryStatus;
  error: string | null;
  permalink: string | null;
  publishedAt: string | null;
} {
  const target = platformResult(post, account);
  let status: DeliveryStatus = 'publishing';
  let error: string | null = null;
  if (target?.status === 'published') status = 'published';
  else if (target?.status === 'cancelled') status = 'cancelled';
  else if (target?.status === 'deleted') status = 'deleted';
  else if (target?.status === 'pending_deletion') status = 'deleting';
  else if (
    post.status === 'media_processing_failed' ||
    target?.status === 'failed'
  ) {
    status = 'failed';
    const detail =
      target?.error ||
      objects(post.media).find((m) => m.status === 'failed')?.error_message;
    error =
      typeof detail === 'string'
        ? detail
        : 'The platform could not publish this post.';
  } else if (target?.status === 'failed_waiting_for_retry') {
    status = 'retrying';
    error = typeof target.error === 'string' ? target.error : null;
  } else if (
    ['pending', 'scheduled'].includes(String(post.status)) &&
    scheduledAt &&
    Date.parse(scheduledAt) > Date.now()
  )
    status = 'scheduled';
  else if (!target) status = 'unconfirmed';
  const attempted =
    typeof target?.attempted_at === 'string' &&
    Number.isFinite(Date.parse(target.attempted_at))
      ? new Date(target.attempted_at).toISOString()
      : null;
  return {
    status,
    error,
    permalink:
      status === 'published'
        ? safeWebUrl(
            typeof target?.permalink === 'string' ? target.permalink : null,
          )
        : null,
    publishedAt: status === 'published' ? attempted : null,
  };
}
export function preserveDeliveryState(
  current: DeliveryStatus,
  incoming: DeliveryStatus,
) {
  if (['cancelled', 'deleted'].includes(current)) return current;
  if (
    current === 'published' &&
    !['published', 'deleting', 'deleted'].includes(incoming)
  )
    return current;
  if (current === 'deleting' && incoming !== 'deleted') return 'deleting';
  return incoming;
}

/** Render provider text as text; only allow web URLs for comment attachments. */
export function socialComments(
  value: unknown,
  replies = true,
): SocialComment[] {
  return objects(value).flatMap((comment) => {
    if (
      typeof comment.id !== 'string' ||
      !['synced', 'published'].includes(String(comment.status))
    )
      return [];
    const date =
      typeof comment.posted_at === 'string'
        ? comment.posted_at
        : comment.created_at;
    return [
      {
        id: comment.id,
        ...(typeof object(comment.actions).token === 'string'
          ? { actions: comment.actions as SocialComment['actions'] }
          : {}),
        body: typeof comment.body === 'string' ? comment.body : '',
        author:
          typeof comment.author_username === 'string' &&
          comment.author_username.trim()
            ? comment.author_username
            : 'Unknown author',
        postedAt:
          typeof date === 'string' && Number.isFinite(Date.parse(date))
            ? new Date(date).toISOString()
            : null,
        likes:
          typeof comment.like_count === 'number' &&
          Number.isFinite(comment.like_count) &&
          comment.like_count >= 0
            ? comment.like_count
            : null,
        hidden: comment.is_hidden === true,
        attachments: objects(comment.attachments).flatMap((attachment) => {
          const url = safeWebUrl(
            typeof attachment.url === 'string' ? attachment.url : null,
          );
          return url ? [{ type: String(attachment.type), url }] : [];
        }),
        replies: replies ? socialComments(comment.replies, false) : [],
      },
    ];
  });
}

/** Merge paginated refreshes without reviving hidden rows or stale receipts. */
export function mergeSocialDeliveries(
  previous: SocialDelivery[],
  incoming: SocialDelivery[],
) {
  const rows = new Map(previous.map((row) => [row.id, row]));
  for (const row of incoming) {
    const current = rows.get(row.id);
    // JSON timestamps lose PostgreSQL's sub-millisecond precision. Terminal
    // removals still win when a stale read has the same serialized timestamp.
    if (
      (current?.hiddenAt && !row.hiddenAt) ||
      (current?.status === 'deleted' && row.status !== 'deleted')
    )
      continue;
    if (!current || Date.parse(row.updatedAt) >= Date.parse(current.updatedAt))
      rows.set(row.id, row);
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
}
export function latestMetrics(records: MetricRecord[]) {
  let latest: MetricRecord | null = null;
  let latestTime = -Infinity;
  for (const record of records) {
    const time = Date.parse(record.recordedAt);
    if (!Number.isFinite(time))
      return (
        [...records].sort(
          (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt),
        )[0] ?? null
      );
    if (time > latestTime) {
      latest = record;
      latestTime = time;
    }
  }
  return latest;
}
export function metricTotal(posts: SocialAnalyticsPost[], key: string) {
  const values = posts
    .map((p) => latestMetrics(p.records)?.metrics[key])
    .filter((v): v is number => typeof v === 'number');
  return {
    value: values.length ? values.reduce((a, b) => a + b, 0) : null,
    reporting: values.length,
    total: posts.length,
  };
}
export function csvCell(value: unknown) {
  let text =
    typeof value === 'string'
      ? value
      : value == null
        ? ''
        : (JSON.stringify(value) ?? '');
  if (
    /^[=+@-]/.test(text.trimStart()) ||
    [9, 10, 13].includes(text.charCodeAt(0)) ||
    Array.from(text).some((c) => c.charCodeAt(0) < 9)
  )
    text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function analyticsCsv(posts: SocialAnalyticsPost[]) {
  const metrics = [
    ...new Set(
      posts.flatMap((p) =>
        Object.keys(latestMetrics(p.records)?.metrics ?? {}),
      ),
    ),
  ].sort();
  const rows: unknown[][] = [
    [
      'Delivery ID',
      'Design',
      'Project',
      'Account',
      'Platform',
      'Format',
      'Status',
      'Published at',
      'Scheduled at',
      'Sandbox',
      'Caption',
      'Post URL',
      'Metrics captured at',
      ...metrics,
    ],
  ];
  for (const p of posts) {
    const latest = latestMetrics(p.records);
    rows.push([
      p.id,
      p.designName,
      p.campaignName,
      p.account.name,
      p.account.platform,
      p.format,
      p.status,
      p.publishedAt,
      p.scheduledAt,
      p.sandbox,
      p.caption,
      p.permalink,
      latest?.recordedAt,
      ...metrics.map((k) => latest?.metrics[k]),
    ]);
  }
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
export function canCancelDelivery(
  value: Pick<SocialDelivery, 'status' | 'scheduledAt'>,
  attempted: boolean,
  now = Date.now(),
) {
  return (
    (['queued', 'scheduled'].includes(value.status) && !attempted) ||
    (value.status === 'scheduled' &&
      !!value.scheduledAt &&
      Date.parse(value.scheduledAt) > now + 90_000)
  );
}

export function browserTimeZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
