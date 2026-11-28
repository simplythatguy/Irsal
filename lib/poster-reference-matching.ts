import { rankPosterTaste, type PosterTasteCatalog } from './poster-taste.ts';

/** Scan the whole private index locally. Keyword and structural scores
 * shortlist candidates but never establish subject relevance, so no library
 * image becomes a close pixel reference. Generation proceeds without private
 * examples, including subjects absent from the library. */
export async function matchPosterReferences(input: {
  catalog: PosterTasteCatalog;
  brief: string;
  aspectRatio: number;
}) {
  const started = performance.now();
  const ranked = rankPosterTaste(input);
  const matches = ranked
    .filter(
      (entry) => !entry.excluded && (entry.direct > 0 || entry.structural > 0),
    )
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  const closeMatches: typeof matches = [];
  return {
    matches,
    closeMatches,
    diagnostic: {
      mode: 'local' as const,
      catalogCount: ranked.length,
      scannedCount: ranked.length,
      semanticCount: 0,
      checkedCount: 0,
      fallbackCount: ranked.length,
      matchCount: matches.length,
      closeMatchCount: 0,
      inputTokens: 0,
      elapsedMs: Math.round(performance.now() - started),
    },
  };
}

/** A compact library summary plus detailed close matches: never dump all
 * annotations into Astra. Every image remains visible in the overview sheet. */
export function posterReferenceGuidance(
  catalog: PosterTasteCatalog,
  matches: Awaited<ReturnType<typeof matchPosterReferences>>['matches'],
  closeMatches = matches.filter(({ item }) => item.detailEligible !== false),
) {
  const families: Record<string, number> = {};
  for (const item of catalog.items)
    families[item.family] = (families[item.family] ?? 0) + 1;
  const structures = [
    ...new Set(matches.flatMap(({ item }) => item.structures ?? [])),
  ];
  const focus = closeMatches
    .slice(0, 3)
    .map(({ item, direct, structural }, index) => ({
      reference: index + 1,
      relation: direct >= structural ? 'subject' : 'structure',
      family: item.family,
      structure: item.structures,
      composition: item.composition,
      typography: item.typography,
      imagery: item.imagery,
      palette: item.palette,
    }));
  return JSON.stringify({
    libraryImages: catalog.overview?.imageCount ?? catalog.items.length,
    visualFamilies: families,
    matchingPosters: matches.length,
    // Repeated structures are collapsed offline/index-side, not repeated text.
    structuralPatterns: structures.slice(0, 24),
    focus,
  });
}
