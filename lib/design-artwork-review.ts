import { z } from 'zod';
import { createArtwork } from './design-assets';
import { generateReviewStructured } from './generation';
import { standaloneArtworkPrompt } from './design-reference';
import type { GeminiImage } from './gemini';
import { cleanupAccepted, ArtworkCleanupError } from './artwork-cleanup';
import { artworkEditAccepted, ArtworkEditError } from './artwork-edit';
import { artworkEditPurpose } from './image-provider';
import { runArtworkAttempts } from './artwork-attempts';
import {
  artworkAlignmentCheck,
  withArtworkAlignment,
  type ArtworkAlignment,
} from './artwork-alignment';

const letteringSchema = z.object({
  containsLettering: z.boolean(),
  containsFunctionalMarks: z.boolean(),
  preservesArtwork: z.boolean(),
  evidence: z.string().max(500),
  correction: z
    .string()
    .max(900)
    .describe(
      'If cleanup is incomplete, a concise imperative image-edit instruction naming exactly what to ERASE and its location, and what background should fill it. Do not simply describe what remains. Empty when accepted.',
    ),
});

/** The same gate applies to generated cleanup and externally inpainted candidates. */
export async function reviewArtworkCleanup(
  original: GeminiImage,
  candidate: GeminiImage,
  alignment = artworkAlignmentCheck(original),
) {
  const pendingReview = generateReviewStructured(
    letteringSchema,
    `Compare the first image (original complete poster study) with the second image (typography and its small functional marks removed). Inspect the SECOND image for remaining lettering, words, numerals, logos, captions, watermarks or typographic remnants. Separately report containsFunctionalMarks when small event-information icons (calendar, pin, clock, trophy, people, ticket, registration arrow) or close-fitting highlighter strips remain where text was removed. Both text and these small marks are intentionally removed to rebuild them as native linked elements. Removing their ink and local supporting highlights is intended, not lost artwork. Minor texture differences in the cleaned regions are expected. Large creative shapes, broad color fields and photographic markings such as a paper wireframe must remain. A simple abstract stroke is not lettering merely because it resembles a curve. Check that the original subjects, overall crop, large color fields, scale and placement are substantially preserved. Moving subjects, replacing materials, recentering or changing the layout is a failure. Report concrete visible evidence. Do not judge whether the original art direction is good.`,
    {},
    [original, candidate],
  );
  const geometry = alignment(candidate);
  return withArtworkAlignment(await pendingReview, geometry);
}

// A different asset URL does not establish editability: the image model can
// accidentally reproduce the study's lettering inside a newly generated image.
export async function generateCheckedArtwork(reference: GeminiImage) {
  const alignment = artworkAlignmentCheck(reference);
  return runArtworkAttempts<
    GeminiImage,
    Awaited<ReturnType<typeof createArtwork>>,
    z.infer<typeof letteringSchema> & { alignment: ArtworkAlignment }
  >({
    original: reference,
    prompt: standaloneArtworkPrompt(),
    purpose: 'cleanup',
    continuePreservedCleanup: true,
    generate: (prompt, editing, purpose) =>
      createArtwork(prompt, '4:5', [editing], undefined, '2K', purpose),
    review: (original, candidate) =>
      reviewArtworkCleanup(original, candidate, alignment),
    accepted: cleanupAccepted,
    failure: (checks) => new ArtworkCleanupError(checks),
  });
}

const artworkEditSchema = z.object({
  requestedChangeComplete: z.boolean(),
  preservesArtwork: z.boolean(),
  containsLettering: z.boolean(),
  hasNewArtifacts: z.boolean(),
  evidence: z.string().max(700),
  correction: z.string().max(1100),
});

export async function generateCheckedImageEdit(
  reference: GeminiImage,
  change: {
    prompt: string;
    aspectRatio: string;
    kind?: 'background-color' | 'complex';
  },
) {
  const alignment =
    change.kind === 'background-color'
      ? artworkAlignmentCheck(reference)
      : undefined;
  return runArtworkAttempts<
    GeminiImage,
    Awaited<ReturnType<typeof createArtwork>>,
    z.infer<typeof artworkEditSchema> & { alignment?: ArtworkAlignment }
  >({
    original: reference,
    prompt: `${change.prompt}\nEdit artwork only. No words, lettering, numbers, logos or watermarks; editable typography is composed separately. Preserve all unrelated subjects, materials, colors, lighting, scale and placement. Return the full image.`,
    purpose: artworkEditPurpose(change.kind),
    continuePreservedCleanup: false,
    generate: (prompt, original, purpose) =>
      createArtwork(
        prompt,
        change.aspectRatio,
        [original],
        undefined,
        '2K',
        purpose,
      ),
    review: async (original, candidate) => {
      const pendingReview = generateReviewStructured(
        artworkEditSchema,
        `Compare the first image (original artwork) with the second image (proposed edit). Check the requested change against both images. requestedChangeComplete requires the entire requested change to be visibly accomplished. preservesArtwork requires every unrelated subject, object, material, texture, color, lighting relationship, crop, scale and position to remain substantially unchanged. Inspect small details as well as the main subject; changing a backdrop does not authorize changing the tabletop, napkins, food, glassware or foreground objects. A requested object or material change does not authorize changes to adjacent objects. For explicit reframing or composition changes, judge preservation outside the requested scope. Report any added lettering, numerals, logos or watermarks in containsLettering and any new visual defects in hasNewArtifacts. Minor local synthesis texture differences inside the requested region are expected; altered protected details are a failure even if attractive. Give concrete visible evidence and a precise correction when any condition fails. Do not approve merely because the result looks plausible.`,
        { requestedChange: change.prompt, kind: change.kind ?? 'complex' },
        [original, candidate],
      );
      const geometry = alignment?.(candidate);
      const review = await pendingReview;
      return geometry ? withArtworkAlignment(review, geometry) : review;
    },
    accepted: artworkEditAccepted,
    failure: (checks) => new ArtworkEditError(checks),
  });
}
