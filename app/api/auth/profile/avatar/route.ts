import jpeg from 'jpeg-js';
import { putOwnedAsset, discardOwnedAsset } from '@/lib/asset-storage';
import { rateLimit, withAuth } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { ApiError, database, runtimeEnv } from '@/lib/server';
import { accountFailure } from '@/lib/account-security';
import { assertAssetOwner } from '@/lib/owned-assets';

async function currentAvatar() {
  const row = await database()
    .prepare('SELECT avatar_key FROM studio_users WHERE id=?')
    .bind(requestUser().id)
    .first<{ avatar_key: string | null }>();
  if (!row) throw new ApiError('Profile not found.', 404);
  return row.avatar_key;
}

async function discardPhoto(key: string) {
  // An obsolete private object must not turn a saved profile into a UI failure.
  await discardOwnedAsset(key).catch(() => {});
}

export const GET = withAuth(async () => {
  try {
    const key = await currentAvatar();
    if (!key || !key.startsWith(`profiles/${requestUser().id}/`))
      throw new ApiError('Profile photo not found.', 404);
    const file = await runtimeEnv().FILES.get(key);
    if (!file) throw new ApiError('Profile photo not found.', 404);
    assertAssetOwner(file);
    return new Response(file.body, {
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return accountFailure(error);
  }
});

export const PUT = withAuth(async (request: Request) => {
  let created: string | undefined;
  try {
    await rateLimit(`profile-photo:${requestUser().id}`, 20, 600);
    if (request.headers.get('content-type') !== 'image/jpeg')
      throw new ApiError('Choose a photo using the image picker.', 400);
    if (Number(request.headers.get('content-length') ?? 0) > 1000000)
      throw new ApiError('Choose a smaller photo.', 413);
    const reader = request.body?.getReader();
    if (!reader) throw new ApiError('Choose a photo.', 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1000000) {
        await reader.cancel();
        throw new ApiError('Choose a smaller photo.', 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    let photo: Uint8Array;
    try {
      const decoded = jpeg.decode(bytes, {
        useTArray: true,
        maxResolutionInMP: 1,
        maxMemoryUsageInMB: 24,
      });
      if (
        decoded.width !== decoded.height ||
        decoded.width < 64 ||
        decoded.width > 768
      )
        throw new Error('Invalid photo dimensions');
      // Normalize the image and discard metadata before storing it.
      const { width, height, data } = decoded;
      photo = new Uint8Array(jpeg.encode({ width, height, data }, 88).data);
    } catch {
      throw new ApiError(
        'That photo could not be read. Choose another image.',
        400,
      );
    }
    const previous = await currentAvatar();
    const key = `profiles/${requestUser().id}/${crypto.randomUUID()}.jpg`;
    await putOwnedAsset(key, photo, {
      httpMetadata: { contentType: 'image/jpeg' },
      customMetadata: { ownerId: requestUser().id },
    });
    created = key;
    const updated = await database()
      .prepare(
        'UPDATE studio_users SET avatar_key=? WHERE id=? AND enabled=1 AND avatar_key IS NOT DISTINCT FROM ? RETURNING id',
      )
      .bind(key, requestUser().id, previous)
      .first();
    if (!updated)
      throw new ApiError(
        'Your photo changed elsewhere. Reload and try again.',
        409,
      );
    created = undefined;
    if (previous?.startsWith(`profiles/${requestUser().id}/`))
      await discardPhoto(previous);
    return Response.json({
      avatarUrl: `/api/auth/profile/avatar?v=${key.split('/').at(-1)}`,
    });
  } catch (error) {
    if (created) await discardPhoto(created);
    return accountFailure(error);
  }
});

export const DELETE = withAuth(async () => {
  try {
    const previous = await currentAvatar();
    const updated = await database()
      .prepare(
        "UPDATE studio_users SET avatar_key='' WHERE id=? AND enabled=1 AND avatar_key IS NOT DISTINCT FROM ? RETURNING id",
      )
      .bind(requestUser().id, previous)
      .first();
    if (!updated)
      throw new ApiError(
        'Your photo changed elsewhere. Reload and try again.',
        409,
      );
    if (previous?.startsWith(`profiles/${requestUser().id}/`))
      await discardPhoto(previous);
    return Response.json({ avatarUrl: null });
  } catch (error) {
    return accountFailure(error);
  }
});
