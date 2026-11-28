import { ApiError, database, runtimeEnv } from './server';
import { requestUser } from './request-user';
import { assertAssetOwner, requireReadyAssets } from './owned-assets';
import { socialMediaSchema, type SocialMedia } from './social-contract';
import { parseByteRange } from './social-media-format';

export async function sha256(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
async function signature(value: string) {
  const secret = runtimeEnv().SOCIAL_MEDIA_SIGNING_KEY;
  if (!secret || secret.length < 32)
    throw new ApiError('Publishing media access is not configured.', 503);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return Array.from(
    new Uint8Array(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function signedMediaUrl(
  origin: string,
  deliveryId: string,
  mediaId: string,
  expires: number,
) {
  const token = await signature(`${deliveryId}:${mediaId}:${expires}`);
  return `${origin}/api/social/media/${mediaId}?delivery=${deliveryId}&expires=${expires}&token=${token}`;
}
export async function signedInboxMediaUrl(
  origin: string,
  requestId: string,
  mediaId: string,
  expires: number,
) {
  const owner = requestUser().id;
  const token = await signature(
    `operation:${owner}:${requestId}:${mediaId}:${expires}`,
  );
  return `${origin}/api/social/media/${mediaId}?${new URLSearchParams({ operation: requestId, owner, expires: String(expires), token })}`;
}
export async function verifiedSocialMedia(media: SocialMedia) {
  await requireReadyAssets([media.id]);
  const object = await runtimeEnv().FILES.head(media.id);
  if (!object)
    throw new ApiError(
      'A selected upload is no longer available. Upload it again.',
      409,
    );
  assertAssetOwner(object);
  let saved: SocialMedia;
  try {
    saved = socialMediaSchema.parse(
      JSON.parse(object.customMetadata?.socialMedia ?? '{}'),
    );
  } catch {
    throw new ApiError('Prepare this poster for sharing again.', 409);
  }
  if (
    JSON.stringify(saved) !== JSON.stringify(socialMediaSchema.parse(media)) ||
    object.size !== saved.bytes
  )
    throw new ApiError('An upload changed. Prepare your media again.', 409);
  return saved;
}
export async function serveSocialMedia(request: Request, mediaId: string) {
  const url = new URL(request.url),
    deliveryId =
      url.searchParams.get('delivery') ??
      url.searchParams.get('operation') ??
      '';
  const operation = url.searchParams.has('operation'),
    owner = url.searchParams.get('owner') ?? '';
  const expires = Number(url.searchParams.get('expires')),
    token = url.searchParams.get('token') ?? '';
  const invalid = () => new ApiError('Media not found.', 404);
  if (
    !/^[a-f0-9-]{36}$/.test(mediaId) ||
    !/^[a-f0-9-]{36}$/.test(deliveryId) ||
    !/^\d{10}$/.test(String(expires)) ||
    expires < Date.now() / 1000 ||
    expires > Date.now() / 1000 + 184 * 86400 ||
    !/^[a-f0-9]{64}$/.test(token)
  )
    throw invalid();
  if (
    operation &&
    (!owner ||
      owner.length > 150 ||
      url.searchParams.has('delivery') ||
      expires > Date.now() / 1000 + 2 * 86400)
  )
    throw invalid();
  const expected = await signature(
    operation
      ? `operation:${owner}:${deliveryId}:${mediaId}:${expires}`
      : `${deliveryId}:${mediaId}:${expires}`,
  );
  let difference = 0;
  for (let i = 0; i < 64; i++)
    difference |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  if (difference) throw invalid();
  const row = operation
    ? await database()
        .prepare(`SELECT o.owner_id FROM social_operations o
    JOIN studio_users u ON u.id=o.owner_id AND u.enabled=1
    JOIN stored_assets a ON a.key=? AND a.owner_id=o.owner_id AND a.state='ready'
    WHERE o.owner_id=? AND o.request_id=? AND o.kind='inbox.message'
    AND o.status IN ('sending','accepted','unconfirmed') AND o.request_payload#>>'{media,id}'=?`)
        .bind(mediaId, owner, deliveryId, mediaId)
        .first<{ owner_id: string }>()
    : await database()
        .prepare(`SELECT d.owner_id FROM social_deliveries d
    JOIN studio_users u ON u.id=d.owner_id AND u.enabled=1
    JOIN stored_assets a ON a.key=? AND a.owner_id=d.owner_id AND a.state='ready'
    WHERE d.id=? AND d.status NOT IN ('cancelled','deleted','failed')
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(d.payload->'media') m WHERE m->>'id'=?)`)
        .bind(mediaId, deliveryId, mediaId)
        .first<{ owner_id: string }>();
  if (!row) throw invalid();
  const object = await runtimeEnv().FILES.head(mediaId);
  if (!object || object.customMetadata?.ownerId !== row.owner_id)
    throw invalid();
  let range;
  try {
    range = parseByteRange(request.headers.get('range'), object.size);
  } catch {
    return new Response(null, {
      status: 416,
      headers: { 'content-range': `bytes */${object.size}` },
    });
  }
  const headers = new Headers({
    'content-type':
      object.httpMetadata?.contentType ?? 'application/octet-stream',
    'cache-control': 'private,no-store',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
    'content-length': String(range?.length ?? object.size),
  });
  if (range)
    headers.set(
      'content-range',
      `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`,
    );
  if (request.method === 'HEAD')
    return new Response(null, { status: range ? 206 : 200, headers });
  const file = await runtimeEnv().FILES.get(
    mediaId,
    range ? { range } : undefined,
  );
  if (!file) throw invalid();
  return new Response(file.body, { status: range ? 206 : 200, headers });
}

export async function socialMediaOwnerExists(id: string) {
  return !!(await database()
    .prepare(
      "SELECT key FROM stored_assets WHERE key=? AND owner_id=? AND state='ready'",
    )
    .bind(id, requestUser().id)
    .first());
}
