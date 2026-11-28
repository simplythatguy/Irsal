import type { SocialDelivery, SocialAnalyticsPost } from './social-contract.ts';
import type { WorkspaceIndex } from './workspace.ts';
import { latestMetrics } from './social-state.ts';

export function needsDeliveryAttention(d: SocialDelivery) {
  return (
    !d.hiddenAt &&
    !d.attentionDismissedAt &&
    (['failed', 'unconfirmed'].includes(d.status) || !!d.error)
  );
}
export type DeliveryFilter =
  | 'all'
  | 'scheduled'
  | 'published'
  | 'attention'
  | 'deleted';
export function matchesDeliveryFilter(d: SocialDelivery, filter: string) {
  return (
    !d.hiddenAt &&
    (filter === 'all' ||
      (filter === 'scheduled' && isUpcomingDelivery(d)) ||
      (filter === 'attention' && needsDeliveryAttention(d)) ||
      (filter === 'published' && d.status === 'published') ||
      (filter === 'deleted' && ['deleting', 'deleted'].includes(d.status)))
  );
}
export function isUpcomingDelivery(d: SocialDelivery) {
  return (
    !d.hiddenAt &&
    [
      'queued',
      'submitting',
      'scheduled',
      'publishing',
      'retrying',
      'cancelling',
    ].includes(d.status)
  );
}
export function recentStudioDesigns(index: WorkspaceIndex) {
  const groups = new Set(
    index.campaigns.filter((g) => !g.archived).map((g) => g.id),
  );
  return index.designs
    .filter((d) => !d.archived && (!d.campaignId || groups.has(d.campaignId)))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 4);
}
/** Never mix sandbox engagement with real posts, or turn absent metrics into 0. */
export function overviewMetrics(
  posts: SocialAnalyticsPost[],
  sandbox: boolean,
) {
  const eligible = posts.filter(
    (p) => p.status === 'published' && !p.hiddenAt && p.sandbox === sandbox,
  );
  return ['impressions', 'likes', 'comments'].map((key) => {
    const reported = eligible
      .map((p) => latestMetrics(p.records)?.metrics[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return {
      key,
      value: reported.length ? reported.reduce((a, b) => a + b, 0) : null,
      reported: reported.length,
      total: eligible.length,
    };
  });
}

export const deliveryMoment = (d: SocialDelivery) => Date.parse(d.scheduledAt ?? d.publishedAt ?? d.createdAt);

/** The calendar opens on today when it has posts, else on the day of the post nearest to now. */
export function calendarOpeningDay(posts: readonly SocialDelivery[], now: number, dayOf: (instant: number) => string) {
  const today = dayOf(now);
  let nearest: number | null = null;
  for (const post of posts) {
    const at = deliveryMoment(post);
    if (!Number.isFinite(at)) continue;
    if (dayOf(at) === today) return today;
    if (nearest === null || Math.abs(at - now) < Math.abs(nearest - now)) nearest = at;
  }
  return nearest === null ? today : dayOf(nearest);
}

export type DeliveryOutcome = 'live' | 'scheduled' | 'sending' | 'failed' | 'removed' | 'cancelled';

/** What a post amounts to for the host, in the words a row prints. */
export function deliveryOutcome(d: SocialDelivery): DeliveryOutcome {
  if (d.status === 'published') return 'live';
  if (d.status === 'scheduled') return 'scheduled';
  if (d.status === 'failed') return 'failed';
  if (d.status === 'deleted' || d.status === 'deleting') return 'removed';
  if (d.status === 'cancelled' || d.status === 'cancelling') return 'cancelled';
  return 'sending';
}

/** "5 live · 1 failed": each outcome in a group with its count, the ones that need the host first. */
export function outcomeSummary(deliveries: readonly SocialDelivery[]) {
  const order: DeliveryOutcome[] = ['failed', 'sending', 'scheduled', 'live', 'removed', 'cancelled'];
  const counts = new Map<DeliveryOutcome, number>();
  for (const d of deliveries) counts.set(deliveryOutcome(d), (counts.get(deliveryOutcome(d)) ?? 0) + 1);
  return order.filter((o) => counts.has(o)).map((outcome) => ({ outcome, count: counts.get(outcome)! }));
}

/** A day's timeline rows: one per event, in the order the events first appear, each holding that
 * event's posts newest first. A row never merges two events, so its poster is always its own. */
export function activityRows(deliveries: readonly SocialDelivery[]): SocialDelivery[][] {
  const rows = new Map<string, SocialDelivery[]>();
  for (const d of deliveries) {
    const key = d.designId ?? d.designName;
    rows.set(key, [...(rows.get(key) ?? []), d]);
  }
  return [...rows.values()].map((row) => [...row].sort((a, b) => deliveryMoment(b) - deliveryMoment(a)));
}
