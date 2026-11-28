import { dimensions, type DesignCanvas } from './document.ts';
import type { SocialAccount } from './social-contract.ts';
import type { SharePostType } from './share-review.ts';

/** One explicit delivery frame; source artwork is always contained, never cropped. */
export function shareReviewFrame(
  canvas: DesignCanvas,
  account: Pick<SocialAccount, 'platform' | 'provider'>,
  type: SharePostType,
) {
  const size = dimensions(canvas.document, canvas.format);
  const original = size.width / size.height;
  const [min, max] =
    type === 'story'
      ? [9 / 16, 9 / 16]
      : account.platform === 'instagram'
        ? [account.provider === 'zernio' ? 9 / 16 : 0.8, 1.91]
        : account.platform === 'tiktok'
          ? [200 / 1920, 1080 / 200]
          : account.platform === 'linkedin'
            ? [0.5, 2]
            : account.platform === 'x'
              ? [1 / 3, 3]
              : [0.1, 10];
  const ratio = Math.min(max, Math.max(min, original));
  const width = Math.min(
    1080,
    Math.round((account.platform === 'tiktok' ? 1920 : 2160) * ratio),
  );
  return { width, height: Math.round(width / ratio) };
}
