import { canvasesFor } from './canvases';
import { canvasId } from './canvas-workspace';
import { prepareImageContext } from './image-context';
import { previewImage } from './export';
import {
  dimensions,
  type Campaign,
  type EventDetails,
  type PosterDocument,
  type Format,
} from './document';
import type { ImageComment } from './image-comments';
import type { GenerationPreview } from './generation-stream';
import type {
  GenerationJobDetail,
  GenerationJobSummary,
} from './generation-jobs';
import {
  submitGeneration,
  waitForGenerationJob,
} from './generation-job-client';

export type DesignResult = {
  event: EventDetails;
  document: PosterDocument;
  message: string;
  reflow: boolean;
  reviewed?: Format[];
  candidates?: PosterDocument[];
  selection?: string;
  selectionIssues?: string[];
  timings?: Record<string, number>;
  diagnostics?: Record<string, unknown>;
  job?: GenerationJobDetail;
};

export type GenerationJobStart = {
  source: Campaign;
  kind: 'design' | 'format';
  inputCanvasId: string;
  targetCanvasId: string;
  resultCanvasId?: string;
  requestId?: string;
  userMessageId?: string;
  signal?: AbortSignal;
  assertActive?: () => void;
  onAccepted?: (job: GenerationJobSummary) => void;
};

/** Legacy callers can still obtain a read-only poster preview; no layout reconstruction runs. */
export async function designPreview(
  document: PosterDocument,
  format: Format,
  width = 512,
) {
  return {
    format,
    ...dimensions(document, format),
    image: await previewImage(document, format, width),
    issues: [],
    critical: [],
    contrastIssues: [],
    artwork: [],
  };
}
export async function generateDesign(
  campaign: Campaign,
  brief: string,
  isNew: boolean,
  progress: (text: string) => void,
  onMaster?: (result: DesignResult) => void,
  _retry?: { issues: string; rejectedConcept: string },
  options?: {
    formats?: Format[];
    onPreview?: (value: GenerationPreview) => void;
    comments?: ImageComment[];
    newIdea?: boolean;
    customSize?: { width: number; height: number };
    job?: GenerationJobStart;
    resultCanvasId?: string;
    requestId?: string;
    userMessageId?: string;
    signal?: AbortSignal;
    assertActive?: () => void;
    onAccepted?: (job: GenerationJobSummary) => void;
    /** This poster's place in a set the organizer will choose between. */
    choice?: number;
  },
): Promise<DesignResult> {
  const started = performance.now();
  const signal = options?.signal ?? options?.job?.signal;
  const assertActive = () => {
    signal?.throwIfAborted();
    (options?.assertActive ?? options?.job?.assertActive)?.();
  };
  assertActive();
  const hasImage =
    !isNew && campaign.id !== 'example' && campaign.document.layers.length > 0;
  const canvas = canvasesFor(campaign).find(
    (canvas) => canvas.id === canvasId(campaign),
  )!;
  progress(hasImage ? 'Preparing your changes…' : 'Creating your design…');
  const context = options?.newIdea
    ? { comments: options.comments ?? [] }
    : hasImage
      ? await prepareImageContext(canvas, options?.comments ?? [], signal)
      : {};
  assertActive();
  const jobSource = options?.job?.source ?? campaign;
  const job = options?.job ?? {
    source: campaign,
    kind: 'design' as const,
    inputCanvasId: canvas.id,
    targetCanvasId: canvasId(campaign),
    resultCanvasId: options?.resultCanvasId,
  };
  const requestId = options?.requestId ?? job.requestId ?? crypto.randomUUID();
  // Cancellation owns preparation only. Once the first POST starts, an
  // uncertain response must reconcile this same request ID, even after Stop.
  assertActive();
  const submitted = await submitGeneration<DesignResult>(
    {
      brief,
      savedEvent: campaign.event,
      campaignId: campaign.campaignId ?? null,
      brandSelection: campaign.brandSelection,
      format: options?.formats?.[0] ?? campaign.canvasFormat ?? 'portrait',
      customSize: options?.customSize ?? campaign.document.customSize,
      current: hasImage
        ? { ...campaign, activeCanvasId: canvas.id }
        : undefined,
      assets: campaign.attachments?.map((asset) => asset.url) ?? [],
      newIdea: options?.newIdea,
      ...context,
      job: {
        requestId,
        userMessageId: options?.userMessageId ?? job.userMessageId,
        designId: jobSource.id,
        sourceRevision: jobSource.revision,
        inputCanvasId: job.inputCanvasId,
        targetCanvasId: job.targetCanvasId,
        kind: job.kind,
        resultCanvasId: job.resultCanvasId,
        choice: options?.choice,
      },
    },
    progress,
  );
  let result: DesignResult;
  if ('document' in submitted) result = submitted;
  else {
    // Acceptance is the durable queue receipt, not a completed image. An
    // assistant turn can finish while the existing recovery pipeline runs.
    (options?.onAccepted ?? job.onAccepted)?.(submitted);
    const completed = await waitForGenerationJob(submitted.id, progress);
    if (completed.status === 'failed' || !completed.result) {
      const failure = completed.failure;
      throw Object.assign(
        new Error(
          failure?.error ??
            'Irsal couldn’t finish that request. Please try again.',
        ),
        {
          status: failure?.status ?? 500,
          timings: {
            ...failure?.timings,
            ...(completed.totalMs === undefined
              ? {}
              : { total_ms: completed.totalMs }),
          },
          failedStage: failure?.failedStage,
          diagnostic: failure?.diagnostic,
          generationJob: completed,
        },
      );
    }
    result = { ...completed.result, job: completed };
  }
  result.timings = {
    ...result.timings,
    total_ms: Math.round(performance.now() - started),
  };
  onMaster?.(result);
  return result;
}
export async function adaptDesign(
  campaign: Campaign,
  format: Format,
  progress: (text: string) => void,
  onPreview?: (result: DesignResult) => void,
  customSize?: { width: number; height: number },
  job?: GenerationJobStart,
): Promise<DesignResult> {
  const result = await generateDesign(
    campaign,
    `Adapt this complete poster to the requested ${format} canvas proportions. Retain every word, event fact, visual identity and subject. Recompose only as necessary to fit the new dimensions; do not simply stretch the artwork or cut off information.`,
    false,
    progress,
    onPreview,
    undefined,
    { formats: [format], customSize, job, newIdea: false },
  );
  result.message = 'Your new format is ready.';
  return result;
}
export async function resizeDesign(
  campaign: Campaign,
  width: number,
  height: number,
  progress: (text: string) => void,
) {
  return (
    await adaptDesign(campaign, 'custom', progress, undefined, {
      width,
      height,
    })
  ).document;
}
