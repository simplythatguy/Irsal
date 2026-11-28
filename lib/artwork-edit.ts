import type { ArtworkAttempt } from './artwork-attempts.ts';

export type ArtworkEditReview = {
  requestedChangeComplete: boolean;
  preservesArtwork: boolean;
  containsLettering: boolean;
  hasNewArtifacts: boolean;
  evidence: string;
  correction: string;
};

export function artworkEditAccepted(review: ArtworkEditReview) {
  return (
    review.requestedChangeComplete &&
    review.preservesArtwork &&
    !review.containsLettering &&
    !review.hasNewArtifacts
  );
}

export class ArtworkEditError extends Error {
  checks: ArtworkAttempt<ArtworkEditReview>[];
  constructor(checks: ArtworkAttempt<ArtworkEditReview>[]) {
    super(
      'The image change could not preserve the rest of your artwork. Your existing design is still available.',
    );
    this.checks = checks;
  }
}
