import { api } from './client';
import { canvasesFor } from './canvases';
import { blankCampaign, type DesignCanvas } from './document';
import type {
  GenerationJobDetail,
  GenerationJobSummary,
} from './generation-jobs';

export class GenerationStatusUnknownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GenerationStatusUnknownError';
  }
}

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryableConnection(error: unknown) {
  const status = (error as { status?: number }).status;
  return status === undefined || status >= 500;
}

function lostConnection(error: unknown) {
  return (error as { status?: number }).status === undefined;
}

async function connectionPause() {
  if (typeof window === 'undefined') return pause(1500);
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      resolve();
    };
    const timer = window.setTimeout(done, navigator.onLine ? 2000 : 10000);
    window.addEventListener('online', done, { once: true });
  });
}

export async function generationJobs() {
  return (
    await api<{ jobs: GenerationJobSummary[] }>('/api/generate', {
      method: 'GET',
      signal: AbortSignal.timeout(15000),
    })
  ).jobs;
}

/** Restore the transient poster from the accepted job without editing its saved source. */
export function generationJobCanvas(
  job: Pick<GenerationJobDetail, 'source' | 'operation'>,
): DesignCanvas | null {
  const target = canvasesFor(job.source).find(
    (canvas) => canvas.id === job.operation.targetCanvasId,
  );
  if (!target) return null;
  const resultId = job.operation.resultCanvasId;
  return {
    ...target,
    id: resultId ?? target.id,
    name: resultId ? target.name + ' · In progress' : target.name,
    document: {
      ...blankCampaign().document,
      customSize: target.document.customSize,
    },
  };
}

export async function waitForGenerationJob(
  id: string,
  progress: (message: string) => void,
  onUpdate?: (job: GenerationJobDetail) => void,
) {
  let restored = false;
  let unavailableSince: number | undefined;
  while (true) {
    try {
      const job = await api<GenerationJobDetail | GenerationJobSummary>(
        '/api/generate/' +
          encodeURIComponent(id) +
          (restored ? '?view=progress' : ''),
        { signal: AbortSignal.timeout(15000) },
      );
      unavailableSince = undefined;
      progress(job.progress);
      if ('source' in job) {
        restored = true;
        onUpdate?.(job);
        if (job.status === 'succeeded' || job.status === 'failed') return job;
      }
      await pause(1500);
    } catch (error) {
      if (!retryableConnection(error)) throw error;
      unavailableSince ??= Date.now();
      if (Date.now() - unavailableSince >= 60000)
        throw new GenerationStatusUnknownError(
          'Irsal cannot confirm this poster’s status right now. Your request is saved; it will be checked again automatically.',
        );
      progress('Connection lost — checking your saved poster request…');
      await connectionPause();
    }
  }
}

export async function claimGenerationJob(id: string) {
  return api<{ token: string }>('/api/generate/' + encodeURIComponent(id), {
    method: 'PATCH',
  });
}

export async function acknowledgeGenerationJob(id: string, token: string) {
  await api('/api/generate/' + encodeURIComponent(id), {
    method: 'DELETE',
    body: JSON.stringify({ token }),
  });
}

export async function submitGeneration<T>(
  body: Record<string, unknown>,
  progress: (message: string) => void,
): Promise<GenerationJobSummary | T> {
  while (true) {
    try {
      return await api<GenerationJobSummary | T>('/api/generate', {
        method: 'POST',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      // Retrying a response-less submission is safe because requestId is a
      // database idempotency key. A real HTTP failure is returned as-is.
      if (!lostConnection(error)) throw error;
      progress('Connection lost — checking your saved poster request…');
      await connectionPause();
    }
  }
}
