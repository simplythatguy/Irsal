import { z } from 'zod';
import {
  PLATFORM_NAMES,
  type SocialFormat,
  type SocialPlatform,
} from './social-platforms.ts';

/** Opaque per-delivery token. No `-`, so a link never trips the `--` caption rule. */
export const POST_LINK_TOKEN = /^[A-Za-z0-9]{16}$/;
/** A malformed token is dropped rather than failing the guest's registration. */
export const postLinkTokenSchema = z
  .string()
  .regex(POST_LINK_TOKEN)
  .optional()
  .catch(undefined);
const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Same length as a real token, so review counts the exact posted length. */
const REVIEW_TOKEN = 'x'.repeat(16);

/** Platforms whose post text turns a URL into a link people can open. */
const CLICKABLE: ReadonlySet<SocialPlatform> = new Set([
  'x',
  'linkedin',
  'whatsapp',
  'discord',
  'slack',
]);

/** Why this post cannot carry its own event link, or null when it can. */
export function postLinkLimit(
  platform: SocialPlatform,
  format: SocialFormat,
  postType?: string,
): string | null {
  if (postType === 'thumbnail') return 'YouTube thumbnails are not posted.';
  if (format === 'story') return 'Stories carry no caption or link.';
  if (CLICKABLE.has(platform)) return null;
  if (platform === 'instagram')
    return 'Instagram captions can’t hold a clickable link.';
  if (platform === 'tiktok')
    return 'TikTok captions can’t hold a clickable link.';
  return 'This post can’t carry a tracked event link.';
}

export function newPostLinkToken() {
  let token = '';
  while (token.length < 16)
    for (const byte of crypto.getRandomValues(new Uint8Array(24)))
      // 248 is the largest multiple of 62 below 256, so every letter is equally likely.
      if (byte < 248 && token.length < 16) token += ALPHABET[byte % 62];
  return token;
}

/** The public page path a post would carry, matching the QR rule: alias, else slug. */
export function eventPagePath(registration: {
  state: string;
  slug: string | null;
  publicSlug?: string | null;
}) {
  const slug = registration.publicSlug || registration.slug;
  return (registration.state === 'open' || registration.state === 'closed') &&
    slug
    ? `/e/${slug}`
    : null;
}

export function trackedPostLink(link: string, token: string) {
  return `${link}?via=${token}`;
}

/**
 * The text a post actually sends. The event link already written in the
 * caption takes this post's token; otherwise the link follows the caption.
 */
export function postText(caption: string, trackedLink?: string) {
  if (!trackedLink) return caption;
  const base = trackedLink.slice(0, trackedLink.indexOf('?'));
  const inline = new RegExp(
    base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
      '(?![A-Za-z0-9_/?#=&%~+-])(?!\\.[A-Za-z0-9])',
    'g',
  );
  if (inline.test(caption)) return caption.replace(inline, trackedLink);
  const text = caption.trimEnd();
  return text ? `${text}\n\n${trackedLink}` : trackedLink;
}

/** Review shows and validates the posted text with a same-length stand-in token. */
export function reviewPostText(caption: string, link?: string) {
  return link ? postText(caption, trackedPostLink(link, REVIEW_TOKEN)) : caption;
}

/** A well-formed `?via=` token from a page URL; anything else is ignored. */
export function postLinkFromSearch(search: string) {
  const token = new URLSearchParams(search).get('via') ?? '';
  return POST_LINK_TOKEN.test(token) ? token : undefined;
}

/** "X post", "WhatsApp message", "Instagram story" for a saved receipt. */
export function postLinkLabel(platform: string, postType: string) {
  const name =
    platform === 'x'
      ? 'X'
      : (PLATFORM_NAMES[platform as SocialPlatform] ?? platform);
  return `${name} ${postType === 'carousel' || postType === 'message' || postType === 'story' ? postType : 'post'}`;
}
