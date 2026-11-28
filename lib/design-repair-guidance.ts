export const REPAIR_GUIDANCE = `Make the actual requested correction while preserving the successful foundation. Return at most one patch for each layer ID within a format; combine its changed properties. Never repeat identical patches or claim a change that is absent from the patch data.
When text spans both light and dark parts of an image, changing from white to black merely moves the illegible letters. Give the ENTIRE phrase a coherent quiet field: reframe the artwork so matching canvas background provides the text area, or use an existing solid background element. Keep the image's subject and visual character. Do not solve this with outlines, shadows or repeated ineffective focal-coordinate changes. Reuse existing artwork for layout and typography corrections.
Allocate practical information at a comfortable reading size before allocating the rest to imagery. If the copy is substantial, reduce or reposition the image and regroup facts. Do not squeeze a long programme beneath an oversized image. Preserve any details the user explicitly requested. A compact date or location icon is useful only when it helps scanning; never add decorative code brackets, cursors or other symbols merely to signify a technology event.
Before returning, check the actual requested result: all title letters contrast, descriptions have natural sentence case and proportional text fonts, content is preserved, and neighbouring information and registration blocks have a clear visible gap. A passing schema is not evidence of a good design.`;

/** Duplicate targets made real edits silently degenerate into dozens of no-ops. */
export function duplicatePatchTargets(
  patches: { id: string; format?: string }[],
) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const patch of patches) {
    const key = `${patch.format ?? 'portrait'}:${patch.id}`;
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates];
}

export function assertUniquePatchTargets(
  patches: { id: string; format?: string }[],
) {
  const duplicates = duplicatePatchTargets(patches);
  if (duplicates.length)
    throw new Error(
      `Combine changes into one patch per layer and format. Repeated targets: ${duplicates.join(', ')}.`,
    );
}

/** One bounded repair call; never apply duplicate targets or restart image work. */
export async function generateWithUniquePatches<T>(
  generate: (requiredCorrections: string[]) => Promise<T>,
  patches: (result: T) => { id: string; format?: string }[],
): Promise<T> {
  let corrections: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await generate(corrections);
    const duplicates = duplicatePatchTargets(patches(result));
    if (!duplicates.length) return result;
    corrections = [
      `Combine all changes into exactly ONE patch per target. Repeated layer/format targets: ${duplicates.join(', ')}. Do not repeat earlier identical patches.`,
    ];
  }
  throw new Error(
    'The design correction repeated the same layer changes. Your current design is unchanged.',
  );
}
