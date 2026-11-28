import { ApiError } from './server';
import { zernio, ZernioError } from './zernio';
import { requireZernioAccount } from './zernio-accounts';
import { object, objects } from './social-state';
import type { PublishTarget, SocialAccount } from './social-contract';
import type { DestinationOptions } from './social-destination-contract';
import { zernioMusicCatalog } from './zernio-audio';
import { validateWhatsAppShare } from './zernio-whatsapp-share';
const text = (v: unknown) => (typeof v === 'string' ? v : '');
export async function zernioDestinationOptions(
  id: string,
  kind: 'image' | 'video',
  subreddit?: string,
): Promise<DestinationOptions> {
  const a = await requireZernioAccount(id),
    path = `accounts/${encodeURIComponent(a.profileId)}/`;
  const result: DestinationOptions = {
    choices: [],
    privacy: [],
    canPost: true,
    maxVideoSeconds: null,
    interactions: {},
    flairs: [],
    rules: [],
  };
  const specs: Record<string, [string, string]> = {
    pinterest: ['pinterest-boards', 'boards'],
    discord: ['discord-channels', 'channels'],
    googlebusiness: ['gmb-locations', 'locations'],
    reddit: ['reddit-subreddits', 'subreddits'],
  };
  const spec = specs[a.platform];
  if (spec) {
    const data = await zernio(path + spec[0]);
    if (!Array.isArray(data[spec[1]]))
      throw new ZernioError('Destinations could not be read.', 0);
    result.choices = objects(data[spec[1]])
      .filter((c) => a.platform !== 'discord' || c.type === 0 || c.type === 5)
      .flatMap((c) =>
        text(c.id) && text(c.name)
          ? [
              {
                id: a.platform === 'reddit' ? text(c.name) : text(c.id),
                name: text(c.name),
              },
            ]
          : [],
      );
  }
  if (a.platform === 'reddit' && subreddit) {
    if (!result.choices.some((c) => c.id === subreddit))
      throw new ApiError('Choose a subreddit available to this account.');
    const [rules, flairs] = await Promise.all([
      zernio(path + `reddit-subreddits/${encodeURIComponent(subreddit)}/rules`),
      zernio(path + `reddit-flairs?${new URLSearchParams({ subreddit })}`),
    ]);
    result.rules = objects(rules.rules).map((r) => ({
      title: text(r.shortName),
      description: text(r.description),
    }));
    result.flairs = objects(flairs.flairs).map((f) => ({
      id: text(f.id),
      name: text(f.text),
    }));
  }
  if (a.platform === 'tiktok') {
    const data = await zernio(
      path +
        `tiktok/creator-info?mediaType=${kind === 'image' ? 'photo' : 'video'}`,
    );
    if (!Array.isArray(data.privacyLevels))
      throw new ZernioError(
        'TikTok publishing permissions could not be read.',
        0,
      );
    result.privacy = objects(data.privacyLevels).map((p) => ({
      id: text(p.value),
      name: text(p.label),
    }));
    if (!Array.isArray(data.commercialContentTypes))
      throw new ZernioError('TikTok disclosures could not be read.', 0);
    result.commercial = objects(data.commercialContentTypes)
      .filter((c) =>
        ['none', 'brand_organic', 'brand_content'].includes(text(c.value)),
      )
      .map((c) => ({ id: text(c.value), name: text(c.label) }));
    result.canPost = object(data.creator).canPostMore === true;
    const limits = object(data.postingLimits);
    result.maxVideoSeconds =
      typeof limits.maxVideoDurationSec === 'number'
        ? limits.maxVideoDurationSec
        : null;
    for (const [key, descriptor] of Object.entries(
      object(limits.interactionSettings),
    ))
      if (descriptor)
        result.interactions[key] = object(descriptor).enabled === true;
  }
  return result;
}
export async function validateZernioDestination(
  target: PublishTarget,
  account: SocialAccount,
  sendingAt = Date.now(),
) {
  if (account.provider === 'zernio' && account.platform === 'whatsapp') {
    if (!target.options.conversationId)
      throw new ApiError('Choose a contact or group conversation.');
    return validateWhatsAppShare(
      account,
      target.options.conversationId,
      sendingAt,
    );
  }
  if (account.provider === 'zernio' && target.options.musicSoundId) {
    const catalog = await zernioMusicCatalog(
      account,
      target.options.musicCountry,
    );
    if (
      !catalog.some(
        (track) =>
          track.id === target.options.musicSoundId ||
          object(track.clip).id === target.options.musicSoundId,
      )
    )
      throw new ApiError(
        'This track is no longer in the account’s music library. Choose a current track.',
      );
  }
  if (
    account.provider !== 'zernio' ||
    !['pinterest', 'discord', 'googlebusiness', 'reddit', 'tiktok'].includes(
      account.platform,
    )
  )
    return;
  const o = target.options,
    options = await zernioDestinationOptions(
      account.id,
      target.media[0].kind,
      o.subreddit,
    );
  if (
    ['pinterest', 'discord', 'googlebusiness'].includes(account.platform) &&
    !options.choices.some((c) => c.id === o.destinationId)
  )
    throw new ApiError(
      'Choose an available destination for ' + account.name + '.',
    );
  if (account.platform === 'reddit') {
    if (!options.choices.some((c) => c.id === o.subreddit))
      throw new ApiError('Choose an available subreddit.');
    if (o.flairId && !options.flairs.some((f) => f.id === o.flairId))
      throw new ApiError('Choose a current subreddit flair.');
  }
  if (account.platform === 'tiktok') {
    if (!options.commercial?.some((c) => c.id === o.commercialContentType))
      throw new ApiError('Choose an available TikTok commercial disclosure.');
    if (!options.canPost)
      throw new ApiError(
        'TikTok is not accepting more posts from this account right now.',
        429,
      );
    if (!options.privacy.some((p) => p.id === o.privacy))
      throw new ApiError('Choose a privacy level currently allowed by TikTok.');
    if (
      target.media[0].kind === 'video' &&
      options.maxVideoSeconds !== null &&
      (target.media[0].duration ?? 0) > options.maxVideoSeconds
    )
      throw new ApiError(
        `This TikTok account allows videos up to ${options.maxVideoSeconds} seconds.`,
      );
    for (const [field, key] of [
      ['allow_comment', 'allowComment'],
      ['allow_duet', 'allowDuet'],
      ['allow_stitch', 'allowStitch'],
    ] as const) {
      if (field in options.interactions) {
        if (o[key] === undefined)
          throw new ApiError('Choose each TikTok interaction setting.');
        if (o[key] && !options.interactions[field])
          throw new ApiError(
            'TikTok does not allow this interaction for this account.',
          );
      }
    }
  }
  if (account.platform === 'discord')
    return options.choices.find((c) => c.id === o.destinationId);
}
