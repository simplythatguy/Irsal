import { ApiError, runtimeEnv } from './server';
export type CommentGrant = {
  owner: string;
  delivery: string;
  post: string;
  account: string;
  id: string;
  expires: number;
  reply: boolean;
  remove: boolean;
  hide: boolean;
  like: boolean;
  cid?: string;
  rootUri?: string;
  rootCid?: string;
  likeUri?: string;
};
async function key() {
  const secret = runtimeEnv().SOCIAL_MEDIA_SIGNING_KEY;
  if (!secret || secret.length < 32)
    throw new ApiError('Comment actions need setup.', 503);
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
export async function signCommentGrant(grant: CommentGrant) {
  const payload = btoa(
    String.fromCharCode(...new TextEncoder().encode(JSON.stringify(grant))),
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      'HMAC',
      await key(),
      new TextEncoder().encode('comment:' + payload),
    ),
  );
  return (
    payload +
    '.' +
    Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
  );
}
export async function verifyCommentGrant(token: string): Promise<CommentGrant> {
  const [payload, sig, ...extra] = token.split('.');
  if (
    !payload ||
    payload.length > 16000 ||
    !sig ||
    !/^[a-f0-9]{64}$/.test(sig) ||
    extra.length
  )
    throw new ApiError('Refresh comments before using this action.', 409);
  const valid = await crypto.subtle.verify(
    'HMAC',
    await key(),
    Uint8Array.from(sig.match(/.{2}/g)!, (b) => parseInt(b, 16)),
    new TextEncoder().encode('comment:' + payload),
  );
  if (!valid) throw new ApiError('Invalid comment action.', 403);
  let grant: CommentGrant;
  try {
    grant = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)),
      ),
    );
  } catch {
    throw new ApiError('Invalid comment action.');
  }
  if (!Number.isFinite(grant.expires) || grant.expires < Date.now())
    throw new ApiError('Refresh comments before using this action.', 409);
  return grant;
}
