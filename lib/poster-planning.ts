import type { z } from 'zod';
import type { posterCopySchema, directionPlanSchema } from './design-copy.ts';

type PlanningStage = 'copy' | 'direction';

export class PosterPlanningError extends Error {
  stage: PlanningStage;
  cause: unknown;
  constructor(stage: PlanningStage, cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Poster planning failed.');
    this.name = 'PosterPlanningError';
    this.stage = stage;
    this.cause = cause;
  }
}

/** Both read the source brief; actual studies wait for approved words and concepts. */
export async function preparePosterPlan(tasks: {
  copy: () => Promise<z.infer<typeof posterCopySchema>>;
  direction: () => Promise<z.infer<typeof directionPlanSchema>>;
  onTiming: (stage: PlanningStage, elapsedMs: number) => void;
}) {
  async function measured<T>(stage: PlanningStage, run: () => Promise<T>) {
    const started = performance.now();
    try {
      return await run();
    } catch (cause) {
      throw new PosterPlanningError(stage, cause);
    } finally {
      tasks.onTiming(stage, Math.round(performance.now() - started));
    }
  }
  // Fail promptly; a slow independent concept request must not delay a failed
  // copy request or its own bounded correction loop. Promise.all handles both
  // rejection paths even when the other request is still finishing.
  const [copy, direction] = await Promise.all([
    measured('copy', tasks.copy),
    measured('direction', tasks.direction),
  ]);
  return { copy, direction };
}
