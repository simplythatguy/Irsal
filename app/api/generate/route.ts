import { withAuth } from '@/lib/auth';
import { generationResponse } from '@/lib/generation-stream';
import {
  enqueueGeneration,
  listGenerationJobs,
  queueGenerationAvailable,
} from '@/lib/generation-jobs';
import {
  executePosterGeneration,
  posterGenerationRequestSchema,
} from '@/lib/poster-generation';
import { imageProviderReady } from '@/lib/image-provider';
import { ApiError, failure, readJson, runtimeEnv } from '@/lib/server';
import { requireActiveGroup } from '@/lib/owned-assets';

async function handleGET() {
  try {
    return Response.json({ jobs: await listGenerationJobs() });
  } catch (error) {
    return failure(error);
  }
}

async function handlePOST(request: Request) {
  // Tests and deliberately unbound local runtimes retain the synchronous
  // transport. Every deployed environment binds GENERATION_QUEUE.
  if (!queueGenerationAvailable())
    return generationResponse(request, async (progress) => {
      try {
        const input = posterGenerationRequestSchema.parse(
          await readJson(request),
        );
        await requireActiveGroup(input.campaignId);
        return executePosterGeneration(
          input,
          new URL(request.url).origin,
          progress,
        );
      } catch (error) {
        return failure(error);
      }
    });
  try {
    const value = await readJson(request);
    // Keep the parsed value explicit so the queued payload cannot retain
    // unknown request fields even if validation changes later.
    const input = posterGenerationRequestSchema.parse(value);
    if (!imageProviderReady(runtimeEnv()))
      throw new ApiError('AI artwork is not connected.', 503);
    return Response.json(
      await enqueueGeneration(input, new URL(request.url).origin),
      { status: 202 },
    );
  } catch (error) {
    return failure(error);
  }
}

export const GET = withAuth(handleGET);
export const POST = withAuth(handlePOST);
