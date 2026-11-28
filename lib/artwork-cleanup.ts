export type CleanupReview = {
  containsLettering: boolean;
  containsFunctionalMarks: boolean;
  preservesArtwork: boolean;
  evidence: string;
};
export function cleanupAccepted(review: CleanupReview) {
  return (
    !review.containsLettering &&
    !review.containsFunctionalMarks &&
    review.preservesArtwork
  );
}
/** Remove residual marks from the already cleaned image; restart only if art drifted. */
export function cleanupReference<T>(
  original: T,
  latest: T,
  review: CleanupReview,
) {
  return review.preservesArtwork ? latest : original;
}
export class ArtworkCleanupError extends Error {
  checks: (CleanupReview & {
    url: string;
    generationMs: number;
    reviewMs: number;
    diagnostic?: Record<string, unknown>;
  })[];
  constructor(
    checks: (CleanupReview & {
      url: string;
      generationMs: number;
      reviewMs: number;
      diagnostic?: Record<string, unknown>;
    })[],
  ) {
    super('The artwork cleanup couldn’t finish your poster. Please try again.');
    this.checks = checks;
  }
}
