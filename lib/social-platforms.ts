import { countLabel } from './count-label.ts';
/** Reviewed against the provider and platform contracts on 2026-09-15. */
export const SOCIAL_PLATFORMS = [
  'instagram',
  'facebook',
  'linkedin',
  'x',
  'tiktok',
  'youtube',
  'threads',
  'pinterest',
  'bluesky',
  'reddit',
  'googlebusiness',
  'telegram',
  'discord',
  'slack',
  'snapchat',
  'whatsapp',
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
/** New connections only. Keep the wider enum above for historical receipts. */
export const SHARE_PLATFORMS = [
  'instagram',
  'whatsapp',
  'x',
  'youtube',
  'linkedin',
  'discord',
  'slack',
  'tiktok',
] as const;
export const SOCIAL_FORMATS = ['post', 'story', 'reel'] as const;
export type SocialFormat = (typeof SOCIAL_FORMATS)[number];
export type MediaKind = 'image' | 'video';
export const PLATFORM_NAMES: Record<SocialPlatform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  x: 'X (Twitter)',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  threads: 'Threads',
  pinterest: 'Pinterest',
  bluesky: 'Bluesky',
  reddit: 'Reddit',
  googlebusiness: 'Google Business',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  snapchat: 'Snapchat',
  whatsapp: 'WhatsApp',
};
export const FORMAT_NAMES: Record<SocialFormat, string> = {
  post: 'Feed post',
  story: 'Story',
  reel: 'Reel',
};
export function providerPlatform(platform: SocialPlatform) {
  return platform === 'x' ? 'twitter' : platform;
}
const socialPlatforms = new Set<string>(SOCIAL_PLATFORMS);

export function isSocialPlatform(value: unknown): value is SocialPlatform {
  return typeof value === 'string' && socialPlatforms.has(value);
}

export function normalizePlatform(platform: string): SocialPlatform | null {
  const normalized = platform === 'twitter' ? 'x' : platform;
  return isSocialPlatform(normalized) ? normalized : null;
}

export type SocialAccount = {
  provider?: 'postproxy' | 'zernio';
  id: string;
  profileId: string;
  groupId: string;
  platform: SocialPlatform;
  name: string;
  connectionName: string;
  username?: string;
  status: string;
  placementId: string | null;
  avatarUrl?: string;
  expiresAt?: string;
  syncStatus?: string;
  unavailable?: string;
};
export type SocialConnection = {
  provider?: 'postproxy' | 'zernio';
  id: string;
  groupId: string;
  platform: SocialPlatform;
  name: string;
  status: string;
  syncStatus?: string;
};
export type SocialAccountsResponse = {
  provider?: 'postproxy' | 'zernio';
  configured: boolean;
  publishing: boolean;
  sandbox: boolean;
  accounts: SocialAccount[];
  connections: SocialConnection[];
  error?: string;
};

export const DELIVERY_STATES = [
  'queued',
  'submitting',
  'scheduled',
  'publishing',
  'retrying',
  'published',
  'failed',
  'unconfirmed',
  'cancelling',
  'cancelled',
  'deleting',
  'deleted',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATES)[number];
export const DELIVERY_LABELS: Record<DeliveryStatus, string> = {
  queued: 'Queued',
  submitting: 'Sending',
  scheduled: 'Scheduled',
  publishing: 'Going live',
  retrying: 'Retrying automatically',
  published: 'Live',
  failed: 'Needs attention',
  unconfirmed: 'Checking delivery',
  cancelling: 'Cancelling',
  cancelled: 'Cancelled',
  deleting: 'Deleting',
  deleted: 'Deleted',
};

/** A post is live only once its platform confirms it (`processed` or acceptance is not enough). A
 * WhatsApp message has no public post: its confirmed state is delivery to the conversation. */
export function deliveryLabel(delivery: { status: DeliveryStatus; account: { platform: SocialPlatform } }) {
  return delivery.status === 'published' && delivery.account.platform === 'whatsapp'
    ? 'Delivered'
    : DELIVERY_LABELS[delivery.status];
}

/** "1 post live", "3 posts live": the one count of confirmed posts, wherever it is shown. */
export const postsLive = (count: number) => `${countLabel(count, 'post')} live`;

// Postproxy's platform capabilities, checked against its API references.
export function supportsPostDeletion(
  platform: SocialPlatform,
  provider?: 'postproxy' | 'zernio',
) {
  if (provider === 'zernio')
    return !['instagram', 'tiktok', 'snapchat', 'whatsapp'].includes(platform);
  return ['facebook', 'linkedin', 'x'].includes(platform);
}

export function commentsUnavailable(
  platform: SocialPlatform,
  format: SocialFormat,
  provider?: 'postproxy' | 'zernio',
) {
  if (format === 'story')
    return 'Story replies are messages, so they are not available in post comments.';
  if (provider !== 'zernio' && (platform === 'linkedin' || platform === 'x'))
    return `${PLATFORM_NAMES[platform]} comments are not available through this connection yet.`;
  return null;
}

export function formatsFor(
  platform: SocialPlatform,
  kind: MediaKind,
): SocialFormat[] {
  if (platform === 'whatsapp') return kind === 'image' ? ['post'] : [];
  if (platform === 'youtube' && kind !== 'video') return [];
  if (platform === 'instagram' || platform === 'facebook')
    return kind === 'video' ? ['reel', 'post', 'story'] : ['post', 'story'];
  return ['post'];
}

export function supportsCaption(format: SocialFormat) {
  return format !== 'story';
}

export function captionLimit(platform: SocialPlatform, format?: SocialFormat) {
  if (format && !supportsCaption(format)) return 0;
  return {
    instagram: 2200,
    facebook: format === 'reel' ? 2200 : 10000,
    linkedin: 3000,
    x: 280,
    tiktok: 2200,
    youtube: 5000,
    threads: 500,
    pinterest: 500,
    bluesky: 300,
    reddit: 10000,
    googlebusiness: 1500,
    telegram: 1024,
    discord: 2000,
    slack: 10000,
    snapchat: 100,
    whatsapp: 1024,
  }[platform];
}

export function safeWebUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function validDate(value: string | undefined) {
  return (
    !!value &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

export function mediaLimit(
  platform: SocialPlatform,
  format: SocialFormat,
  kind: MediaKind,
) {
  if (format === 'story' || format === 'reel' || kind === 'video') return 1;
  return (
    (
      {
        x: 4,
        instagram: 10,
        facebook: 10,
        linkedin: 12,
        bluesky: 4,
        threads: 10,
        tiktok: 12,
        reddit: 12,
        telegram: 10,
        discord: 10,
        slack: 10,
      } as Partial<Record<SocialPlatform, number>>
    )[platform] ?? 1
  );
}

export function metricAvailability(
  platform: SocialPlatform,
  format: SocialFormat,
  account: Pick<SocialAccount, 'placementId' | 'provider'>,
) {
  if (account.provider === 'zernio') return null;
  if (platform === 'instagram' && format === 'story')
    return 'Instagram does not provide Story analytics through this connection.';
  if (platform === 'linkedin' && !account.placementId)
    return 'LinkedIn provides post analytics for company pages, not personal profiles.';
  return null;
}
