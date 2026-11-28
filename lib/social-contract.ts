import { z } from 'zod';
import {
  SOCIAL_PLATFORMS,
  PLATFORM_NAMES,
  FORMAT_NAMES,
  formatsFor,
  supportsCaption,
  mediaLimit,
  type SocialPlatform,
  type SocialFormat,
  type SocialAccount,
  type DeliveryStatus,
} from './social-platforms.ts';
import { captionValidation } from './social-captions.ts';
import { postLinkLimit, reviewPostText } from './social-post-links.ts';
import { socialMediaSchema, type SocialMedia } from './social-media-schema.ts';
export * from './social-platforms.ts';
export {
  captionLength,
  captionValidation,
  captionStyleIssues,
  plainCaption,
  emojiCount,
} from './social-captions.ts';
export { socialMediaSchema, type SocialMedia } from './social-media-schema.ts';

export const socialPlatformSchema = z.enum(SOCIAL_PLATFORMS);

export const socialOptionsSchema = z
  .object({
    postType: z
      .enum(['post', 'carousel', 'story', 'message', 'thumbnail'])
      .optional(),
    captionScope: z.string().max(16000).optional(),
    carouselGroupId: z.string().max(100).optional(),
    collaborators: z
      .array(z.string().regex(/^[a-zA-Z0-9._]{1,30}$/))
      .max(3)
      .optional(),
    userTags: z
      .array(
        z
          .object({
            username: z.string().regex(/^[a-zA-Z0-9._]{1,30}$/),
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            mediaIndex: z.number().int().min(0).max(11),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    autoAddMusic: z.boolean().optional(),
    musicSoundId: z
      .string()
      .regex(/^\d{1,40}$/)
      .optional(),
    musicCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    conversationId: z.string().min(1).max(1000).optional(),
    recipientName: z.string().max(200).optional(),
    altText: z.string().max(1000).optional(),
    title: z.string().max(300).optional(),
    destinationId: z.string().max(200).optional(),
    subreddit: z.string().max(100).optional(),
    flairId: z.string().max(150).optional(),
    privacy: z.string().max(80).optional(),
    madeForKids: z.boolean().optional(),
    contentPreviewConfirmed: z.boolean().optional(),
    previewBasis: z.string().max(20000).optional(),
    expressConsentGiven: z.boolean().optional(),
    commercialContentType: z
      .enum(['none', 'brand_organic', 'brand_content'])
      .optional(),
    allowComment: z.boolean().optional(),
    allowDuet: z.boolean().optional(),
    allowStitch: z.boolean().optional(),
    // Read earlier drafts; the old blanket poster flag is no longer submitted.
    madeWithAi: z.boolean().optional(),
    realisticAiVideo: z.boolean().optional(),
  })
  .strict();
export type SocialOptions = z.infer<typeof socialOptionsSchema>;

export const socialScheduleSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(80),
  at: z.iso.datetime({ offset: true }).nullable(),
  captions: z
    .record(
      z.string().max(300),
      z.object({ text: z.string().max(10000), basis: z.string().max(80) }),
    )
    .optional(),
});
export const shareDraftSchema = z.object({
  canvasIds: z.array(z.string().max(100)).max(12),
  accountIds: z.array(z.string().max(300)).max(50).optional(),
  frameFormat: z
    .enum(['portrait', 'story', 'square', 'landscape', 'print', 'custom'])
    .optional(),
  uploads: z.array(socialMediaSchema).max(25),
  mediaKind: z.enum(['image', 'video']),
  schedules: z.array(socialScheduleSchema).min(1).max(8),
});
export type ShareDraft = z.infer<typeof shareDraftSchema>;

export const publishTargetSchema = z.object({
  id: z.string().min(1).max(300),
  accountId: z.string().min(1).max(300),
  format: z.enum(['post', 'story', 'reel']),
  caption: z.string().max(10000),
  captionBasis: z.string().max(80),
  media: z.array(socialMediaSchema).min(1).max(12),
  options: socialOptionsSchema,
  /** Reviewed public event page; each delivery sends it with its own token. */
  link: z.url({ protocol: /^https?$/ }).max(500).optional(),
});
export type PublishTarget = z.infer<typeof publishTargetSchema>;
export const publishRequestSchema = z
  .object({
    requestId: z.uuid(),
    designId: z.uuid(),
    sourceRevision: z.number().int().positive(),
    targets: z.array(publishTargetSchema).min(1).max(30),
    schedules: z.array(socialScheduleSchema).min(1).max(8),
  })
  .strict();
export type PublishRequest = z.infer<typeof publishRequestSchema>;

export type SocialDelivery = {
  id: string;
  batchId: string;
  designId: string | null;
  designName: string;
  campaignName?: string | null;
  label: string;
  account: SocialAccount;
  format: SocialFormat;
  caption: string;
  /** The exact event link this post sent, with its own token. */
  link?: string | null;
  media: SocialMedia[];
  options: SocialOptions;
  status: DeliveryStatus;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  permalink: string | null;
  error: string | null;
  providerPostId?: string;
  sandbox: boolean;
  canRetry: boolean;
  canCancel: boolean;
  canDelete: boolean;
  canHide: boolean;
  hiddenAt: string | null;
  attentionDismissedAt?: string | null;
  deletionSource: 'platform' | 'user' | null;
  lastCheckedAt: string | null;
};
export type SocialDeliveryAction =
  | 'cancel'
  | 'retry'
  | 'refresh'
  | 'delete'
  | 'hide'
  | 'dismiss'
  | 'mark-deleted';
export type SocialComment = {
  actions?: {
    token: string;
    reply: boolean;
    remove: boolean;
    hide: boolean;
    like: boolean;
    liked: boolean;
  };
  id: string;
  body: string;
  author: string;
  postedAt: string | null;
  likes: number | null;
  hidden: boolean;
  attachments: { type: string; url: string }[];
  replies: SocialComment[];
};
export type SocialCommentsResponse = {
  comments: SocialComment[];
  nextPage: number | null;
  nextCursor?: string | null;
  unavailable: string | null;
};

export type SocialBatch = {
  id: string;
  requestId: string;
  createdAt: string;
  deliveries: SocialDelivery[];
};
export type MetricRecord = {
  recordedAt: string;
  metrics: Record<string, number>;
  raw: Record<string, number>;
};
export type SocialAnalyticsPost = SocialDelivery & {
  records: MetricRecord[];
  statsUnavailable: string | null;
  /** People registered through this post's own link; null when it has none. */
  guests?: { going: number; checkedIn: number } | null;
};

export function targetIssues(
  target: PublishTarget,
  account: SocialAccount,
  _sandbox: boolean,
) {
  const issues: string[] = [];
  const { platform } = account;
  if (target.options.postType === 'thumbnail')
    issues.push('YouTube thumbnails can be generated and downloaded only.');
  const postType = target.options.postType;
  if (postType && postType !== 'thumbnail') {
    const types =
      platform === 'instagram'
        ? ['post', 'carousel', 'story']
        : platform === 'tiktok'
          ? ['post', 'carousel']
          : platform === 'whatsapp'
            ? ['message']
            : ['post'];
    if (
      !types.includes(postType) ||
      target.format !== (postType === 'story' ? 'story' : 'post')
    )
      issues.push('Choose a supported account and post type.');
    if (postType === 'carousel' && target.media.length < 2)
      issues.push('Choose at least two posters for this carousel.');
    if (postType !== 'carousel' && target.media.length !== 1)
      issues.push('Choose one poster for this post type.');
  }
  if (account.status !== 'active' || account.unavailable)
    issues.push(
      account.unavailable || 'Reconnect this account before publishing.',
    );
  if (account.expiresAt && Date.parse(account.expiresAt) <= Date.now())
    issues.push('This connection expired. Reconnect the account.');
  if (account.provider === 'zernio') {
    const o = target.options;
    if ((o.conversationId || o.recipientName) && platform !== 'whatsapp')
      issues.push('Contact and group conversations require WhatsApp.');
    if (
      o.destinationId &&
      !['discord', 'pinterest', 'googlebusiness', 'slack'].includes(platform)
    )
      issues.push(
        'This account does not support a separate channel destination.',
      );
    if (
      o.title &&
      !['youtube', 'pinterest', 'reddit', 'tiktok'].includes(platform)
    )
      issues.push('This post type does not support a separate title.');
    if (platform === 'tiktok' && (o.title?.length ?? 0) > 90)
      issues.push('Use a TikTok photo title of up to 90 characters.');
    if (platform === 'whatsapp' && o.altText !== undefined)
      issues.push('WhatsApp image messages do not support separate alt text.');
    if (
      o.collaborators?.length &&
      (platform !== 'instagram' || target.format === 'story')
    )
      issues.push(
        'Collaborators are available on Instagram posts and carousels.',
      );
    if (
      o.userTags?.length &&
      (platform !== 'instagram' ||
        o.userTags.some((tag) => tag.mediaIndex >= target.media.length))
    )
      issues.push('Choose an existing Instagram image for each user tag.');
    if (
      (o.autoAddMusic || o.musicSoundId) &&
      (platform !== 'tiktok' || target.media[0]?.kind !== 'image')
    )
      issues.push('This audio choice requires a TikTok photo post.');
    if (o.autoAddMusic && o.musicSoundId)
      issues.push('Choose automatic music or a library track.');
    if (o.autoAddMusic && o.commercialContentType !== 'none')
      issues.push(
        'Choose a Commercial Music Library track for commercial content.',
      );
    if (platform === 'whatsapp' && !o.conversationId)
      issues.push('Choose a contact or group conversation.');
    if (platform === 'slack' && o.destinationId)
      issues.push('Choose the connected Slack channel account.');
    if (
      ['youtube', 'pinterest', 'reddit'].includes(platform) &&
      !o.title?.trim()
    )
      issues.push('Add a title for this destination.');
    if (
      ['youtube', 'pinterest'].includes(platform) &&
      (o.title?.length ?? 0) > 100
    )
      issues.push('Use a title of up to 100 characters.');
    if (
      ['pinterest', 'discord', 'googlebusiness'].includes(platform) &&
      !o.destinationId
    )
      issues.push('Choose where this post will be published.');
    if (platform === 'reddit' && !o.subreddit?.trim())
      issues.push('Choose a subreddit and review its posting rules.');
    if (
      platform === 'youtube' &&
      (!['public', 'unlisted', 'private'].includes(o.privacy ?? '') ||
        o.madeForKids === undefined)
    )
      issues.push('Choose the video audience and visibility.');
    if (
      platform === 'tiktok' &&
      (!o.privacy ||
        !o.contentPreviewConfirmed ||
        !o.expressConsentGiven ||
        !o.commercialContentType)
    )
      issues.push(
        'Choose TikTok privacy and disclosures, preview the post, then confirm consent.',
      );
    if (platform === 'tiktok' && o.previewBasis !== socialPreviewBasis(target))
      issues.push('Preview and confirm the current TikTok content.');
    if (
      platform === 'tiktok' &&
      o.privacy === 'SELF_ONLY' &&
      o.commercialContentType === 'brand_content'
    )
      issues.push('Branded content cannot be private on TikTok.');
  }
  const kind = target.media[0]?.kind ?? 'image';
  if (!formatsFor(platform, kind).includes(target.format))
    issues.push(
      `${PLATFORM_NAMES[platform]} cannot publish this media as ${FORMAT_NAMES[target.format].toLowerCase()}.`,
    );
  if (!target.media.length) issues.push('Choose an image or video.');
  if (target.media.some((m) => m.kind !== kind))
    issues.push('Use images together or one video for this post.');
  const maximum = mediaLimit(platform, target.format, kind);
  if (target.media.length > maximum)
    issues.push(
      `Choose ${maximum === 1 ? 'one media item' : `up to ${maximum} images`} for this destination.`,
    );
  for (const media of target.media) {
    const maxBytes =
      kind === 'image'
        ? ((
            {
              facebook: 4_000_000,
            } as Partial<Record<SocialPlatform, number>>
          )[platform] ?? 8_000_000)
        : 50_000_000;
    if (media.bytes > maxBytes)
      issues.push(
        `${media.name} must be smaller than ${maxBytes / 1_000_000} MB.`,
      );
    if (kind === 'image') {
      const [minW, minH] =
        platform === 'linkedin'
          ? [552, 276]
          : platform === 'facebook' && target.format === 'story'
            ? [500, 500]
            : [200, 200];
      if (media.width < minW || media.height < minH)
        issues.push(`${media.name} needs at least ${minW} × ${minH} pixels.`);
      if (
        platform === 'instagram' &&
        target.format === 'post' &&
        (media.width / media.height <
          (account.provider === 'zernio' ? 9 / 16 : 0.8) - 0.001 ||
          media.width / media.height > 1.91 + 0.001)
      )
        issues.push(
          'Choose an image within this Instagram connection’s supported aspect ratios.',
        );
    } else {
      const duration = media.duration ?? 0;
      const min =
        platform === 'instagram' ||
        (platform === 'facebook' && target.format !== 'post')
          ? 3
          : 1;
      const max =
        target.format === 'story'
          ? 60
          : platform === 'facebook' && target.format === 'reel'
            ? 90
            : platform === 'x'
              ? 140
              : platform === 'linkedin'
                ? 900
                : 3600;
      if (duration < min || duration > max)
        issues.push(
          `${PLATFORM_NAMES[platform]} needs a video between ${min} and ${max} seconds for this format.`,
        );
    }
  }
  if (supportsCaption(target.format) && !target.caption.trim())
    issues.push('Add a caption, or draft one from your event.');
  const linkLimit =
    target.link === undefined
      ? null
      : postLinkLimit(platform, target.format, target.options.postType);
  if (linkLimit) issues.push(linkLimit);
  issues.push(
    ...captionValidation(
      linkLimit ? target.caption : reviewPostText(target.caption, target.link),
      platform,
      target.format,
    ),
  );
  if (platform === 'whatsapp' && target.media.some((m) => m.bytes > 5_000_000))
    issues.push('WhatsApp images must be smaller than 5 MB.');
  return [...new Set(issues)];
}

export function scheduleIssues(
  schedules: PublishRequest['schedules'],
  now = Date.now(),
) {
  const issues: string[] = [];
  if (schedules.filter((s) => !s.at).length > 1)
    issues.push('Only one occurrence can publish now.');
  const times = new Set<string>();
  for (const schedule of schedules) {
    if (!schedule.at) continue;
    const at = Date.parse(schedule.at);
    if (!Number.isFinite(at) || at < now + 60_000)
      issues.push('Schedule at least one minute in the future.');
    if (at > now + 180 * 86400_000)
      issues.push('Schedule within the next 180 days.');
    if (times.has(String(at)))
      issues.push('Choose a different time for each follow-up.');
    times.add(String(at));
  }
  return [...new Set(issues)];
}

export function providerOptions(
  target: Pick<PublishTarget, 'format' | 'options' | 'media'>,
  account: SocialAccount,
) {
  const { options: o, format } = target;
  const image = target.media[0]?.kind === 'image';
  const params: Record<string, unknown> = {};
  if (['instagram', 'facebook'].includes(account.platform))
    params.format = format;
  if (account.platform === 'facebook') params.page_id = account.placementId;
  if (account.platform === 'linkedin' && account.placementId)
    params.organization_id = account.placementId;
  if (o.altText && image && supportsCaption(format))
    params.alt_text = target.media.map(() => o.altText);
  if (o.realisticAiVideo && !image && account.platform === 'instagram')
    params.made_with_ai = true;
  return params;
}

export function socialPreviewBasis(
  target: Pick<PublishTarget, 'caption' | 'media'>,
) {
  return JSON.stringify({
    caption: target.caption,
    media: target.media.map((m) => m.id),
  });
}
