const encoder = new TextEncoder();
function encode(bytes: Uint8Array) {
  return btoa(Array.from(bytes, (value) => String.fromCharCode(value)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
function decode(value: string) {
  return Uint8Array.from(
    atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (char) => char.charCodeAt(0),
  );
}
async function key(secret: string) {
  if (secret.length < 32)
    throw new Error('Assistant session signing is not configured.');
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(`irsal-studio-agent-v1:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
export async function sealStudioContinuation(value: unknown, secret: string) {
  const body = encode(encoder.encode(JSON.stringify(value)));
  if (body.length > 340000)
    throw new Error('This assistant turn is too long. Start a new message.');
  const signature = await crypto.subtle.sign(
    'HMAC',
    await key(secret),
    encoder.encode(body),
  );
  return `${body}.${encode(new Uint8Array(signature))}`;
}
export async function openStudioContinuation(
  token: string,
  secret: string,
): Promise<unknown> {
  if (token.length > 350000) throw new Error('Invalid assistant continuation.');
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra)
    throw new Error('Invalid assistant continuation.');
  try {
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        await key(secret),
        decode(signature),
        encoder.encode(body),
      ))
    )
      throw new Error();
    return JSON.parse(new TextDecoder().decode(decode(body)));
  } catch {
    throw new Error(
      'This assistant turn expired or is invalid. Send your message again.',
    );
  }
}
export async function studioOperationId(
  owner: string,
  event: string,
  message: string,
  slot: string,
) {
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(
        JSON.stringify(['studio-agent-v1', owner, event, message, slot]),
      ),
    ),
  );
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const h = Array.from(digest.slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
