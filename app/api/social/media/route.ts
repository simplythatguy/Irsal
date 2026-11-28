import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { ApiError, checkOrigin, failure, readRequestBytes } from '@/lib/server';
import { putOwnedAsset } from '@/lib/asset-storage';
import { inspectSocialMedia } from '@/lib/social-media-format';
import { socialMediaSchema } from '@/lib/social-contract';

export const POST = withAuth(async (request: Request) => {
  try {
    checkOrigin(request);
    await rateLimit(`social-media:${requestUser().id}`, 90, 3600);
    const length = Number(request.headers.get('content-length'));
    if (!Number.isSafeInteger(length) || length < 1)
      throw new ApiError(
        'The upload length is missing. Choose the file again.',
        411,
      );
    if (length > 50_000_000)
      throw new ApiError('Choose a file smaller than 50 MB.', 413);
    if (
      !['image/jpeg', 'video/mp4'].includes(
        request.headers.get('content-type') ?? '',
      )
    )
      throw new ApiError('Choose a JPEG image or MP4 video.');
    // A raw Blob avoids multiple 50 MB multipart copies inside the Worker.
    const bytes = await readRequestBytes(
      request,
      50_000_000,
      'Choose a file smaller than 50 MB.',
    );
    if (bytes.length !== length)
      throw new ApiError('The upload was interrupted. Choose the file again.');
    let metadata;
    try {
      metadata = inspectSocialMedia(bytes);
    } catch (error) {
      throw new ApiError(
        error instanceof Error ? error.message : 'This file cannot be read.',
      );
    }
    if (metadata.contentType !== request.headers.get('content-type'))
      throw new ApiError(
        'This file does not match the selected media type. Choose the original JPEG or MP4.',
      );
    const q = new URL(request.url).searchParams;
    const media = socialMediaSchema.parse({
      id: crypto.randomUUID(),
      name: (q.get('name') || 'Upload').slice(0, 200),
      bytes: bytes.length,
      ...metadata,
      ...(q.get('canvasId')
        ? {
            canvasId: q.get('canvasId'),
            sourceFingerprint: q.get('sourceFingerprint'),
            ...(q.get('presentation')
              ? { presentation: q.get('presentation') }
              : {}),
          }
        : {}),
    });
    await putOwnedAsset(media.id, bytes, {
      httpMetadata: { contentType: media.contentType },
      customMetadata: { socialMedia: JSON.stringify(media) },
    });
    return Response.json({ media }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
});
