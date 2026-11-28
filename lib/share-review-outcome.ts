import { postsLive, type PublishRequest, type SocialDelivery } from './social-contract.ts';

export type ShareReviewOperation = {
  requestId: string;
  deliveryIds: string[];
};

/** Only accepted requests from this review contribute to its completion. */
export function shareReviewOutcome(
  operations: ShareReviewOperation[],
  receipts: SocialDelivery[],
  pending: PublishRequest | null,
) {
  const counts = {
    accepted: 0,
    confirmed: 0,
    failed: 0,
    unconfirmed: 0,
    cancelled: 0,
    removed: 0,
  };
  const byId = new Map(receipts.map((receipt) => [receipt.id, receipt]));
  const ids = new Set(operations.flatMap((operation) => operation.deliveryIds));
  for (const id of ids) {
    const status = byId.get(id)?.status;
    switch (status) {
      case 'published':
        counts.confirmed++;
        break;
      case 'failed':
        counts.failed++;
        break;
      case 'unconfirmed':
      case undefined:
        counts.unconfirmed++;
        break;
      case 'cancelled':
      case 'cancelling':
        counts.cancelled++;
        break;
      case 'deleted':
      case 'deleting':
        counts.removed++;
        break;
      case 'queued':
      case 'submitting':
      case 'scheduled':
      case 'publishing':
      case 'retrying':
        counts.accepted++;
        break;
      default: {
        const exhaustive: never = status;
        throw Error('Unknown delivery state: ' + exhaustive);
      }
    }
  }
  if (
    pending &&
    !operations.some((operation) => operation.requestId === pending.requestId)
  )
    counts.unconfirmed += pending.targets.length * pending.schedules.length;
  return {
    ...counts,
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
  };
}

const posts = (count: number) => `${count} ${count === 1 ? 'post' : 'posts'}`;

/**
 * The receipt's title and line, from the receipts' real states: a post is
 * "sending" from acceptance until its provider confirms it, and "live" only
 * then. Nothing reads as done while any receipt still spins.
 */
export function shareResultHeading(
  outcome: ReturnType<typeof shareReviewOutcome>,
  { scheduledOnly, platforms }: { scheduledOnly: boolean; platforms: string[] },
) {
  const sent = outcome.total - outcome.cancelled - outcome.removed;
  if (!sent) return { title: 'No posts sent', status: '', repeats: false };
  if (scheduledOnly) return { title: `${posts(sent)} scheduled.`, status: 'Scheduled', repeats: true };
  const failed = outcome.failed ? `${outcome.failed} failed` : '';
  const inFlight = outcome.accepted + outcome.unconfirmed;
  if (inFlight) {
    const names = [...new Set(platforms)];
    const progress = outcome.confirmed
      ? `Live on ${outcome.confirmed} of ${sent}`
      : !outcome.accepted
        ? 'Checking delivery'
        : names.length && names.length <= 2
          ? `Going live on ${names.join(' and ')}`
          : 'Posting now';
    return {
      title: `${outcome.accepted ? 'Sending' : 'Checking'} ${posts(sent)}`,
      status: [progress, failed].filter(Boolean).join(' · '),
      repeats: false,
    };
  }
  // A line that only repeats the title is still announced, but not shown.
  if (outcome.confirmed === sent)
    return { title: `${postsLive(sent)}.`, status: 'Live on every account.', repeats: true };
  if (!outcome.confirmed) return { title: `${posts(sent)} failed.`, status: failed, repeats: true };
  return { title: `${outcome.confirmed} of ${posts(sent)} live.`, status: failed, repeats: false };
}
