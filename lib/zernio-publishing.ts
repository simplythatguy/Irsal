import { ApiError } from './server';
import { zernio, zernioProfile, ZernioError } from './zernio';
import { zernioId } from './zernio-accounts';
import { canonicalJson, numericMetrics, object, objects } from './social-state';
import {
  providerPlatform,
  type PublishTarget,
  type SocialAccount,
} from './social-contract';

export function zernioPostRequest(
  target: PublishTarget,
  account: SocialAccount,
  urls: string[],
  scheduledAt: string | null,
) {
  if (account.provider !== 'zernio' || urls.length !== target.media.length)
    throw new ApiError('Invalid publishing destination.');
  const options: Record<string, unknown> = {};
  const o = target.options;
  if (['youtube', 'pinterest', 'reddit'].includes(account.platform))
    options.title = o.title;
  if (account.platform === 'pinterest') {
    options.boardId = o.destinationId;
    if (o.realisticAiVideo) options.isAiGenerated = true;
  }
  if (account.platform === 'discord') options.channelId = o.destinationId;
  if (account.platform === 'googlebusiness')
    options.locationId = o.destinationId;
  if (account.platform === 'reddit') {
    options.subreddit = o.subreddit;
    if (o.flairId) options.flairId = o.flairId;
  }
  if (account.platform === 'youtube') {
    options.visibility = o.privacy;
    options.madeForKids = o.madeForKids;
    options.containsSyntheticMedia = !!o.realisticAiVideo;
  }
  if (account.platform === 'tiktok')
    options.tiktokSettings = {
      privacyLevel: o.privacy,
      allowComment: o.allowComment,
      ...(target.media[0].kind === 'video'
        ? {
            allowDuet: o.allowDuet,
            allowStitch: o.allowStitch,
            videoMadeWithAi: !!o.realisticAiVideo,
          }
        : {}),
      contentPreviewConfirmed: o.contentPreviewConfirmed,
      expressConsentGiven: o.expressConsentGiven,
      commercialContentType: o.commercialContentType,
      mediaType: target.media[0].kind === 'image' ? 'photo' : 'video',
      ...(target.media[0].kind === 'image'
        ? { autoAddMusic: o.autoAddMusic === true }
        : {}),
      ...(o.musicSoundId
        ? { musicSoundInfo: { musicSoundId: o.musicSoundId } }
        : {}),
      ...(target.media[0].kind === 'image'
        ? { description: target.caption }
        : {}),
    };
  if (account.platform === 'instagram') {
    if (o.collaborators?.length && target.format !== 'story')
      options.collaborators = o.collaborators;
    if (o.userTags?.length) options.userTags = o.userTags;
  }
  if (account.platform === 'instagram' && o.realisticAiVideo)
    options.madeWithAi = true;
  if (target.format === 'story') options.contentType = 'story';
  if (target.format === 'reel' && account.platform === 'facebook')
    options.contentType = 'reel';
  if (target.format === 'reel' && account.platform === 'instagram')
    options.shareToFeed = true;
  if (account.platform === 'x' && target.options.realisticAiVideo)
    options.madeWithAi = true;
  return {
    content:
      target.format === 'story'
        ? ''
        : account.platform === 'tiktok' &&
            target.media[0].kind === 'image' &&
            o.title
          ? o.title
          : target.caption,
    ...(scheduledAt
      ? { scheduledFor: new Date(scheduledAt).toISOString(), timezone: 'UTC' }
      : { publishNow: true }),
    mediaItems: urls.map((url, index) => ({
      url,
      type: target.media[index].kind,
      ...(target.options.altText ? { altText: target.options.altText } : {}),
    })),
    platforms: [
      {
        platform: providerPlatform(account.platform),
        accountId: account.profileId,
        platformSpecificData: options,
      },
    ],
  };
}

/** Normalize at the provider boundary, keeping existing immutable receipt semantics. */
export function normalizeZernioPost(
  raw: unknown,
  account: SocialAccount,
): Record<string, unknown> {
  const post = object(raw),
    targets = objects(post.platforms);
  const target = targets.find(
    (p) =>
      zernioId(p.accountId) === account.profileId &&
      p.platform === providerPlatform(account.platform),
  );
  // Irsal creates one provider post per destination. Extra/mismatched targets
  // are not safe to adopt, delete or retry from this receipt.
  if (typeof post._id !== 'string' || targets.length !== 1 || !target)
    throw new ZernioError(
      'The service has not confirmed this destination. Irsal will keep checking.',
      0,
    );
  const remoteAccount = object(target.accountId);
  if (
    remoteAccount.profileId &&
    zernioId(remoteAccount.profileId) !== zernioProfile(account.groupId)
  )
    throw new ZernioError(
      'The provider returned a different workspace destination.',
      0,
    );
  const status =
    target.removedFromPlatformAt ||
    (target.status === 'cancelled' && target.platformPostId)
      ? 'deleted'
      : target.status;
  return {
    ...post,
    id: post._id,
    body: post.content,
    profile_group_id: account.groupId,
    media: objects(post.mediaItems).map((m) => ({ source_url: m.url })),
    platforms: [
      {
        ...target,
        profile_id: account.profileId,
        status,
        error: target.errorMessage,
        permalink: target.platformPostUrl,
        attempted_at: target.publishedAt,
      },
    ],
  };
}
export async function readZernioPost(id: string, account: SocialAccount) {
  const result = await zernio(`posts/${encodeURIComponent(id)}`);
  const post = normalizeZernioPost(result.post, account);
  if (post.id !== id)
    throw new ZernioError('The provider returned a different post.', 0);
  return post;
}
export async function createZernioPost(
  request: Record<string, unknown>,
  account: SocialAccount,
  key: string,
) {
  const result = await zernio('posts', {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: canonicalJson(request),
  });
  // A 202 with only postId is an accepted write: preserve that ID and fetch it,
  // never invent a final status from a successful HTTP code.
  if (!result.post && typeof result.postId === 'string')
    return readZernioPost(result.postId, account);
  return normalizeZernioPost(result.post, account);
}
export async function retryZernioPost(
  id: string,
  account: SocialAccount,
  key: string,
) {
  const existing = await readZernioPost(id, account);
  const target = objects(existing.platforms)[0];
  if (target.status !== 'failed') return existing;
  const response = await zernio(`posts/${encodeURIComponent(id)}/retry`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: '{}',
  });
  return normalizeZernioPost(response.post, account);
}
export async function unpublishZernioPost(
  id: string,
  account: SocialAccount,
  key: string,
) {
  await readZernioPost(id, account);
  const result = await zernio(`posts/${encodeURIComponent(id)}/unpublish`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ platform: providerPlatform(account.platform) }),
  });
  if (result.success !== true)
    throw new ZernioError(
      'Deletion is not confirmed. Irsal will check the post.',
      0,
    );
  return {
    success: true,
    deleting: [{ platform: providerPlatform(account.platform) }],
  };
}
export async function cancelZernioPost(
  id: string,
  account: SocialAccount,
  key: string,
) {
  const post = await readZernioPost(id, account);
  if (
    post.status !== 'scheduled' ||
    typeof post.scheduledFor !== 'string' ||
    Date.parse(post.scheduledFor) < Date.now() + 60_000
  )
    throw new ZernioError(
      'Publishing may have started. Check this destination before cancelling again.',
      409,
    );
  await zernio(`posts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'Idempotency-Key': key },
  });
  // Zernio deletes the receipt and explicitly does not guarantee stopping a
  // worker that has already started. A removed record cannot certify cancellation.
  return { confirmed: false };
}
export async function zernioPostStats(id: string, account: SocialAccount) {
  const result = await zernio(
    `analytics?${new URLSearchParams({ postId: id, profileId: zernioProfile(account.groupId), accountId: account.profileId })}`,
  );
  const target = objects(result.platformAnalytics).find(
    (p) =>
      zernioId(p.accountId) === account.profileId &&
      p.platform === providerPlatform(account.platform),
  );
  if (!target || target.syncStatus !== 'synced') return [];
  const stats = object(target.analytics);
  const recorded =
    typeof stats.lastUpdated === 'string' ? stats.lastUpdated : null;
  if (!recorded || !Number.isFinite(Date.parse(recorded))) return [];
  return [
    {
      recorded_at: recorded,
      stats: numericMetrics(stats),
      raw_stats: numericMetrics(stats),
    },
  ];
}
