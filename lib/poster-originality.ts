import type { PosterTasteMatch } from './poster-taste.ts';

export const POSTER_ORIGINALITY_VERSION = 'poster-originality-v1';

/** Questions about meaning, not aesthetic presets. The commission must apply
 * them only to choices left open by the user, authentic branding and sources. */
const questions = [
  'Which meaningful relationship in the subject could become the central visual idea?',
  'What action or transformation of the subject could communicate its purpose?',
  'How could the supplied wording and relevant subject form one meaningful visual relationship?',
  'What specific scene, material or process could make this idea recognizable?',
] as const;

export type PosterOriginalityPlan = {
  version: typeof POSTER_ORIGINALITY_VERSION;
  /** One of four feasible concepts proposed inside the existing commission. */
  candidate: 1 | 2 | 3 | 4;
  emphasisIndex: 0 | 1 | 2 | 3;
};

function variationKey(value: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200)
    throw new Error('A bounded generation variation key is required.');
  return value.trim();
}

/** A deterministic sampling hash, not a security or ownership primitive. */
function sampleHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++)
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** The caller supplies the accepted request ID, or creates one fallback once
 * for a direct local request. Reuse this plan during a commission correction.
 * No account state, prior requests, random source, or raw nonce is returned. */
export function posterOriginalityPlan(
  variation: string,
  /** One poster of a set the organizer will choose between: the set's posters take different
   * candidate slots and questions, so their concepts differ instead of colliding by chance. */
  choice?: { set: string; index: number },
): PosterOriginalityPlan {
  const key = variationKey(choice ? choice.set : variation);
  const offset = choice?.index ?? 0;
  return {
    version: POSTER_ORIGINALITY_VERSION,
    candidate: (1 +
      ((sampleHash(`${POSTER_ORIGINALITY_VERSION}:candidate:${key}`) + offset) %
        4)) as PosterOriginalityPlan['candidate'],
    emphasisIndex: ((sampleHash(
      `${POSTER_ORIGINALITY_VERSION}:emphasis:${key}`,
    ) +
      offset) %
      questions.length) as PosterOriginalityPlan['emphasisIndex'],
  };
}

/** Keep diagnostics limited to the version and indices; resolve the question
 * only when constructing the private text commission. It is never poster copy. */
export function posterOriginalityQuestion(plan: PosterOriginalityPlan) {
  if (
    plan.version !== POSTER_ORIGINALITY_VERSION ||
    !Number.isInteger(plan.candidate) ||
    plan.candidate < 1 ||
    plan.candidate > 4 ||
    !Number.isInteger(plan.emphasisIndex) ||
    plan.emphasisIndex < 0 ||
    plan.emphasisIndex >= questions.length
  )
    throw new Error('The generation exploration plan is invalid.');
  return questions[plan.emphasisIndex];
}

const REFERENCE_SCORE_WINDOW = 2.5;
const REFERENCE_POOL_LIMIT = 8;

/** Sample a small pool already ranked and approved by retrieval. This helper
 * is not a relevance classifier: local fallback scores are not evidence that
 * an image depicts the requested subject. A caller attaching raw pixels must
 * first gate candidates on reviewed substantive subject relevance; structural
 * analogies may supply abstract craft guidance only. Sampling never introduces
 * a candidate, relaxes exclusions, or favors a medium. Sparse pools stay sparse. */
export function selectDiversePosterMatches<T extends PosterTasteMatch>(
  ranked: readonly T[],
  variation: string,
  count = 3,
): T[] {
  const key = variationKey(variation);
  if (!Number.isInteger(count) || count < 0 || count > 3)
    throw new Error('Select between zero and three poster references.');
  const eligible = ranked.filter(
    (entry) =>
      !entry.excluded &&
      entry.item.detailEligible !== false &&
      Number.isFinite(entry.score) &&
      (entry.direct > 0 || entry.structural > 0),
  );
  if (!count || !eligible.length) return [];
  const floor =
    Math.max(...eligible.map((entry) => entry.score)) - REFERENCE_SCORE_WINDOW;
  const seen = new Set<string>();
  return eligible
    .filter((entry) => {
      if (entry.score < floor || seen.has(entry.item.id)) return false;
      seen.add(entry.item.id);
      return true;
    })
    .slice(0, REFERENCE_POOL_LIMIT)
    .map((entry) => ({
      entry,
      order: sampleHash(
        `${POSTER_ORIGINALITY_VERSION}:reference:${key}:${entry.item.id}`,
      ),
    }))
    .sort(
      (a, b) =>
        a.order - b.order || a.entry.item.id.localeCompare(b.entry.item.id),
    )
    .slice(0, count)
    .map(({ entry }) => entry);
}
