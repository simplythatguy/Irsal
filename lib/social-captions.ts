import twitterText from 'twitter-text';
import {
  captionLimit,
  supportsCaption,
  type SocialFormat,
  type SocialPlatform,
} from './social-platforms.ts';
import { captionStyleIssues } from './social-caption-style.ts';
export {
  emojiCount,
  plainCaption,
  captionStyleIssues,
} from './social-caption-style.ts';

export function captionLength(text: string, platform: SocialPlatform) {
  if (platform === 'x') return twitterText.parseTweet(text).weightedLength;
  return Array.from(text).length;
}

export function captionValidation(
  text: string,
  platform: SocialPlatform,
  format: SocialFormat,
) {
  if (!supportsCaption(format))
    return text.trim()
      ? ['This format does not support a separate caption.']
      : [];
  const issues = captionStyleIssues(text);
  const count = captionLength(text, platform);
  const limit = captionLimit(platform, format);
  if (count > limit)
    issues.push(
      `Shorten this caption by ${count - limit} characters (${limit} maximum).`,
    );
  if (
    platform === 'x' &&
    text.trim() &&
    !twitterText.parseTweet(text).valid &&
    count <= limit
  )
    issues.push('This text contains characters X cannot publish.');
  return issues;
}
