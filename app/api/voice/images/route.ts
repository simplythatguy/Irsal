import { withAuth, rateLimit } from '@/lib/auth';
import { assertAssetOwner, requireReadyAssets } from '@/lib/owned-assets';
import { ownedStudioAgentEvent } from '@/lib/studio-agent-server';
import { requestUser } from '@/lib/request-user';
import { ApiError, failure, readJson, runtimeEnv } from '@/lib/server';
import {
  describeStudioVoiceImages,
  studioVoiceImagesSchema,
} from '@/lib/studio-voice-images';

export const POST = withAuth(async (request: Request) => {
  try {
    const input = studioVoiceImagesSchema.parse(await readJson(request));
    await ownedStudioAgentEvent(input.eventId);
    await requireReadyAssets(
      input.attachments.map((attachment) =>
        attachment.url.slice('/api/assets/'.length),
      ),
    );
    await rateLimit(`studio-voice-images:${requestUser().id}`, 40, 3600);
    const env = runtimeEnv();
    const assets = [];
    let totalBytes = 0;
    for (const attachment of input.attachments) {
      const key = attachment.url.slice('/api/assets/'.length);
      const asset = await env.FILES.get(key);
      if (!asset) throw new ApiError('Image not found.', 404);
      assertAssetOwner(asset);
      if (asset.size > 10_000_000)
        throw new ApiError('Choose images smaller than 10 MB.');
      totalBytes += asset.size;
      if (totalBytes > 20_000_000)
        throw new ApiError(
          'Send fewer images at once. The total limit is 20 MB.',
        );
      assets.push({ name: attachment.name, asset });
    }
    const images = [];
    for (const { name, asset } of assets)
      images.push({ name, bytes: new Uint8Array(await asset.arrayBuffer()) });
    const facts = await describeStudioVoiceImages({
      images,
      apiKey: env.OPENAI_API_KEY ?? '',
      signal: request.signal,
    });
    return Response.json({ eventId: input.eventId, facts });
  } catch (error) {
    return failure(
      error instanceof Error &&
        !(error instanceof ApiError) &&
        error.name !== 'ZodError'
        ? new ApiError(error.message, 502)
        : error,
    );
  }
});
