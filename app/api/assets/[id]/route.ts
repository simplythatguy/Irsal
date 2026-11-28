import { withAuth } from '@/lib/auth';
import { assertAssetOwner, requireReadyAssets } from '@/lib/owned-assets';
import { runtimeEnv, failure, ApiError } from '@/lib/server';
import { parseByteRange } from '@/lib/social-media-format';
async function handleGET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!/^[a-f0-9-]{36}$/.test(id))
      throw new ApiError('Image not found.', 404);
    await requireReadyAssets([id]);
    const metadata = await runtimeEnv().FILES.head(id);
    if (!metadata) throw new ApiError('Image not found.', 404);
    assertAssetOwner(metadata);
    let range;
    try {
      range = parseByteRange(request.headers.get('range'), metadata.size);
    } catch {
      return new Response(null, {
        status: 416,
        headers: { 'content-range': `bytes */${metadata.size}` },
      });
    }
    const headers = new Headers({
      'content-type':
        metadata.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'private,max-age=86400',
      'x-content-type-options': 'nosniff',
      'accept-ranges': 'bytes',
      'content-length': String(range?.length ?? metadata.size),
    });
    if (range)
      headers.set(
        'content-range',
        `bytes ${range.offset}-${range.offset + range.length - 1}/${metadata.size}`,
      );
    if (request.method === 'HEAD')
      return new Response(null, { headers, status: range ? 206 : 200 });
    const file = await runtimeEnv().FILES.get(
      id,
      range ? { range } : undefined,
    );
    if (!file) throw new ApiError('Image not found.', 404);
    assertAssetOwner(file);
    return new Response(file.body, { headers, status: range ? 206 : 200 });
  } catch (e) {
    return failure(e);
  }
}
export const GET = withAuth(handleGET);
export const HEAD = withAuth(handleGET);
