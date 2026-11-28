import { rateLimit, withAuth } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { putOwnedAsset } from '@/lib/asset-storage';
import { checkOrigin, failure, ApiError, readRequestBytes } from '@/lib/server';
import {
  imageAttachmentType,
  MAX_IMAGE_ATTACHMENT_BYTES,
} from '@/lib/image-attachments';
async function handlePOST(request: Request) {
  try {
    checkOrigin(request);
    await rateLimit(`asset-upload:${requestUser().id}`, 120, 3600);
    const bytes = await readRequestBytes(
      request,
      11000000,
      'Choose an image smaller than 10 MB.',
    );
    const form = await new Response(bytes, {
      headers: request.headers,
    }).formData();
    const file = form.get('file');
    if (
      !(file instanceof File) ||
      file.size > MAX_IMAGE_ATTACHMENT_BYTES ||
      file.size === 0
    )
      throw new ApiError('Choose an image smaller than 10 MB.');
    const imageBytes = new Uint8Array(await file.arrayBuffer());
    const type = imageAttachmentType(imageBytes);
    if (!type) throw new ApiError('Choose a PNG, JPEG, or WebP image.');
    const id = crypto.randomUUID();
    await putOwnedAsset(id, imageBytes, {
      httpMetadata: { contentType: type },
    });
    return Response.json(
      { id, url: `/api/assets/${id}`, name: file.name.slice(0, 200) },
      { status: 201 },
    );
  } catch (e) {
    return failure(e);
  }
}

export const POST = withAuth(handlePOST);
