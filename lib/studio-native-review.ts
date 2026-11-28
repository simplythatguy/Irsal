import { socialMediaSchema, type SocialMedia } from './social-media-schema.ts';
import type { SocialPlatform } from './social-platforms.ts';
import type { StudioCommand, StudioToolResult } from './studio-tools.ts';

type Immutable<T> = T extends object
  ? { readonly [K in keyof T]: Immutable<T[K]> }
  : T;

export type StudioShareReviewDestination = {
  id: string;
  account: {
    id: string;
    name: string;
    platform: SocialPlatform;
    username?: string;
    connectionName?: string;
  };
  postType: string;
  recipient: {
    id: string;
    name: string;
    kind: 'conversation' | 'channel';
  } | null;
  caption: string;
  timing: { at: string | null; label: string; timeZone: string | null };
  details: { label: string; value: string }[];
  media: SocialMedia[];
};
export type StudioShareReview = Immutable<{
  id: string;
  kind: 'share';
  operationId: string;
  eventId: string;
  revision: number;
  action: 'publish' | 'schedule' | 'retry_failed' | 'cancel_schedule';
  recovery: boolean;
  destinations: StudioShareReviewDestination[];
}>;
export type StudioMediaReviewEvidence = {
  readonly reviewId: string;
  readonly mediaKeys: readonly string[];
};
export type StudioAgentExecution = {
  signal: AbortSignal;
  confirmed: boolean;
  reviewEvidence?: StudioMediaReviewEvidence;
};

/** Native browser channel only. Symbols are neither JSON nor model tool output. */
const nativeReview = Symbol('studio-native-media-review');
type NativeResult = StudioToolResult & { [nativeReview]?: StudioShareReview };

export function freezeStudioSnapshot<T>(value: T): Immutable<T> {
  const copy = structuredClone(value);
  function freeze(item: unknown) {
    if (!item || typeof item !== 'object' || Object.isFrozen(item)) return;
    Object.values(item).forEach(freeze);
    Object.freeze(item);
  }
  freeze(copy);
  return copy as Immutable<T>;
}

export function createStudioShareReview(
  input: Omit<StudioShareReview, 'id' | 'kind'>,
): StudioShareReview {
  if (!input.destinations.length || input.destinations.length > 240)
    throw Error('No concrete publishing destinations are available to review.');
  for (const destination of input.destinations) {
    if (!destination.media.length || destination.media.length > 12)
      throw Error(
        'Prepare every destination’s images before reviewing this action.',
      );
    for (const value of destination.media) {
      const media = socialMediaSchema.parse(value);
      if (media.kind !== 'image' || media.contentType !== 'image/jpeg')
        throw Error(
          'Review this media in the native delivery details before continuing.',
        );
    }
  }
  return freezeStudioSnapshot({
    ...input,
    id: crypto.randomUUID(),
    kind: 'share' as const,
  });
}

export function withStudioNativeReview(
  result: StudioToolResult,
  review: StudioShareReview,
): StudioToolResult {
  Object.defineProperty(result, nativeReview, {
    value: review,
    enumerable: false,
  });
  return result;
}

export function studioNativeReview(result: StudioToolResult) {
  return (result as NativeResult)[nativeReview];
}

export function studioReviewMatchesCommand(
  review: StudioShareReview,
  command: StudioCommand,
) {
  return (
    command.tool === 'submit_share' &&
    review.kind === 'share' &&
    review.operationId === command.operationId &&
    review.eventId === command.eventId &&
    review.revision === command.revision &&
    review.action === command.args.action
  );
}

/** The existing authenticated owner-checked route serves the prepared upload itself. */
export function studioReviewMediaUrl(media: Pick<SocialMedia, 'id'>) {
  return `/api/assets/${encodeURIComponent(media.id)}`;
}

export function studioReviewMediaKey(
  review: StudioShareReview,
  destination: number,
  index: number,
) {
  const row = review.destinations[destination],
    media = row.media[index];
  return JSON.stringify([
    row.id,
    destination,
    index,
    media.id,
    media.canvasId ?? null,
    media.sourceFingerprint ?? null,
    media.width,
    media.height,
    media.presentation ?? null,
  ]);
}

export function studioReviewMediaKeys(review: StudioShareReview) {
  return review.destinations.flatMap((row, destination) =>
    row.media.map((_, index) =>
      studioReviewMediaKey(review, destination, index),
    ),
  );
}

export function studioReviewEvidenceMatches(
  review: StudioShareReview,
  evidence?: StudioMediaReviewEvidence,
) {
  const keys = studioReviewMediaKeys(review);
  return (
    !!evidence &&
    evidence.reviewId === review.id &&
    keys.length > 0 &&
    keys.length === evidence.mediaKeys.length &&
    keys.every((key, index) => key === evidence.mediaKeys[index])
  );
}

/** Call only with the ordered keys of successfully displayed, full prepared frames. */
export function studioReviewEvidence(
  review: StudioShareReview,
  loadedKeys: readonly string[],
) {
  const evidence = { reviewId: review.id, mediaKeys: [...loadedKeys] };
  return studioReviewEvidenceMatches(review, evidence)
    ? freezeStudioSnapshot(evidence)
    : undefined;
}
