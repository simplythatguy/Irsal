import type { ArtworkPurpose } from './image-provider.ts';

export type ArtworkAttempt<R> = R & {
  url: string;
  generationMs: number;
  reviewMs: number;
  purpose: ArtworkPurpose;
  diagnostic?: Record<string, unknown>;
};

/** Each candidate is reviewed against the original, including escalated retries. */
export async function runArtworkAttempts<
  I,
  A extends { image: I; url: string; diagnostic?: Record<string, unknown> },
  R extends { preservesArtwork: boolean; evidence: string; correction: string },
>(options: {
  original: I;
  prompt: string;
  purpose: ArtworkPurpose;
  continuePreservedCleanup: boolean;
  generate: (
    prompt: string,
    reference: I,
    purpose: ArtworkPurpose,
  ) => Promise<A>;
  review: (original: I, candidate: I) => Promise<R>;
  accepted: (review: R) => boolean;
  failure: (checks: ArtworkAttempt<R>[]) => Error;
}) {
  const checks: ArtworkAttempt<R>[] = [];
  let reference = options.original;
  let correction = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    // Escalate after a rejected result; never downgrade during this request.
    const purpose = attempt ? 'edit' : options.purpose;
    const prompt = correction
      ? `${options.prompt}\nThe previous attempt failed review. Resolve this correction while still completing ALL of the original request: ${correction}\nPreserve the original composition and every unrelated element. Return the full image.`
      : options.prompt;
    const generatedAt = performance.now();
    const artwork = await options.generate(prompt, reference, purpose);
    const generationMs = Math.round(performance.now() - generatedAt);
    const reviewedAt = performance.now();
    const review = await options.review(options.original, artwork.image);
    checks.push({
      ...review,
      url: artwork.url,
      purpose,
      generationMs,
      reviewMs: Math.round(performance.now() - reviewedAt),
      diagnostic: artwork.diagnostic,
    });
    if (options.accepted(review)) return { artwork, checks };
    reference =
      options.continuePreservedCleanup && review.preservesArtwork
        ? artwork.image
        : options.original;
    correction = review.correction || review.evidence;
  }
  throw options.failure(checks);
}
