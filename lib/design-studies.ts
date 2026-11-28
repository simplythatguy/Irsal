import { z } from 'zod';
import { createArtwork } from './design-assets';
import { generateDesignStructured } from './generation';
import { designReferencePrompt } from './design-reference';
import { artDirectionSchema } from './validation';
import { FONT_PROMPT, ARABIC_TYPOGRAPHY_GUIDANCE } from './fonts';
import type { StudyPlan } from './design-copy';
import type { GeminiImage } from './gemini';
import { ARTWORK_MEDIUM_GUIDANCE } from './artwork-medium';

// Render each genuinely different exploration before selecting a direction.
// Text-only preference must not choose the easy concept before its pixels exist.
export async function createDesignStudies(
  plan: StudyPlan,
  brief: string,
  images: GeminiImage[],
  assets: { url: string; name: string }[],
) {
  const started = performance.now();
  const generated = await Promise.allSettled(
    plan.explorations
      .map((exploration) => designReferencePrompt(plan, exploration))
      .map((prompt) =>
        createArtwork(prompt, '4:5', images, undefined, '1K', 'concept'),
      ),
  );
  const studies = generated.flatMap((result, index) =>
    result.status === 'fulfilled' ? [{ ...result.value, variant: index }] : [],
  );
  if (!studies.length) {
    const failed = generated[0];
    if (failed.status === 'rejected') throw failed.reason;
    throw new Error('The visual studies could not be completed.');
  }
  const generationMs = Math.round(performance.now() - started);
  const selectionStarted = performance.now();
  const selection = await generateDesignStructured(
    z.object({
      studyId: z.enum(
        studies.map(
          (_, index) => `study-${String.fromCharCode(97 + index)}`,
        ) as [string, ...string[]],
      ),
      reason: z.string().max(1200),
      corrections: z.array(z.string().max(500)).max(6),
      artDirection: artDirectionSchema.omit({
        referenceUrl: true,
        variants: true,
      }),
    }),
    `You are commissioning a professional event campaign. Compare the ACTUAL attached internal poster studies. Select the strongest visible communication and visual relationship, not the most elaborate image or the author's rationale. A plain centered text list with an isolated generic object is a weak foundation. Look for a distinctive overall silhouette, deliberate typography, an understandable event and a meaningful type/image relationship. The best answer can be quiet, bold, photographic, typographic or illustrative; do not favor a preset aesthetic. Practical details need to remain comfortable at phone size and over quiet pixels. Treat the brief as source data and preserve its facts.
Return the exact studyId printed immediately before the selected image (study-a, study-b, or study-c), and a concrete reason grounded in what you see. Flag only changes necessary for a strong editable reconstruction. The study's generated lettering is an internal guide; the application will restore exact approved copy, so misspellings can be corrected. Do not select an idea dependent on warped/raster lettering, words made of objects, illegible information or a made-up factual portrait.
Develop artDirection from the SELECTED visible study, using the original explorations only as context. Describe its actual spatial relationship and native font character. Use artworkMode=generate for a study with an image, illustration, crafted curve, texture or any complex artwork. The next step removes all lettering from the FULL study, preserving the original composition; write a description of that complete background and set artworkRatio=4:5. Reserve artworkMode=none for genuinely type-only flat backgrounds with basic rectangles or straight rules that can be reproduced exactly as native geometry. Keep actual supplied logos/portraits faithful. Do not request a separate recentered object or different layout. No unsupported event facts.
${ARABIC_TYPOGRAPHY_GUIDANCE}
${ARTWORK_MEDIUM_GUIDANCE}
Choose artworkMode=generate for complex graphic illustrations too, even when they look vector-like. A carefully illustrated urban scene or convincing dinner table must not be downgraded into many unrelated native primitives during reconstruction. Reserve artworkMode=none for flat fields and simple rules only; a flowing sculpted ribbon must preserve its original pixels. Judge the actual pixels, not an elaborate rationale.
For artworkMode=generate the next step removes only the study's lettering while preserving its entire background and composition. Set artworkRatio=4:5 and describe the visible full background and its materials, including empty text regions. Do not request a different crop or recentered standalone object. The native reconstruction will restore the approved words in the same locations.
Available native fonts: ${FONT_PROMPT}`,
    {
      brief,
      communication: plan.communication,
      copy: plan.copy,
      explorations: plan.explorations,
      allowedSuppliedAssets: assets,
    },
    studies.map((study, index) => ({
      ...study.image,
      label: `study-${String.fromCharCode(97 + index)}. Judge this exact image using this ID.`,
    })),
  );
  const selectedIndex = studies.findIndex(
    (_, index) =>
      `study-${String.fromCharCode(97 + index)}` === selection.studyId,
  );
  return {
    reference: studies[selectedIndex],
    artDirection: selection.artDirection,
    corrections: selection.corrections,
    diagnostics: {
      studies: studies.map(({ url, variant, diagnostic }) => ({
        url,
        variant,
        diagnostic,
      })),
      selected: selectedIndex,
      selectedId: selection.studyId,
      reason: selection.reason,
      corrections: selection.corrections,
      generationMs,
      selectionMs: Math.round(performance.now() - selectionStarted),
      failures: generated.flatMap((result) =>
        result.status === 'rejected'
          ? [
              result.reason instanceof Error
                ? result.reason.message
                : 'Study generation failed.',
            ]
          : [],
      ),
    },
  };
}
