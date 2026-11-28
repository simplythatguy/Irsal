import { SHARE_PLATFORMS, type SocialAccount } from './social-platforms.ts';

export type SharePostType =
  | 'post'
  | 'carousel'
  | 'story'
  | 'message'
  | 'thumbnail';
export const SHARE_TYPE_NAMES: Record<SharePostType, string> = {
  post: 'Post',
  carousel: 'Carousel',
  story: 'Story',
  message: 'Message',
  thumbnail: 'Thumbnail',
};
export function shareTypesFor(
  account: Pick<SocialAccount, 'platform' | 'provider'>,
): SharePostType[] {
  if (!SHARE_PLATFORMS.some((platform) => platform === account.platform))
    return [];
  if (
    account.provider !== 'zernio' &&
    !['instagram', 'x', 'linkedin'].includes(account.platform)
  )
    return [];
  if (account.platform === 'youtube') return ['thumbnail'];
  if (account.platform === 'instagram') return ['post', 'carousel', 'story'];
  if (account.platform === 'tiktok') return ['post', 'carousel'];
  if (account.platform === 'whatsapp') return ['message'];
  return ['post'];
}

export function shareAccounts(accounts: SocialAccount[], defaults?: string[]) {
  const scope = defaults === undefined ? null : new Set(defaults);
  return accounts.filter(
    (account) =>
      (!scope || scope.has(account.id)) && shareTypesFor(account).length > 0,
  );
}

/** Filtering stable source order is intentionally independent of click order. */
export function orderedShareAccounts(
  accounts: SocialAccount[],
  selected: readonly string[],
) {
  const ids = new Set(selected);
  return accounts.filter((a) => ids.has(a.id));
}
