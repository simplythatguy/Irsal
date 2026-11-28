const encoder = new TextEncoder();
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}
function bytes(value: string) {
  return Uint8Array.from(
    atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (c) => c.charCodeAt(0),
  );
}
async function signingKey(password: string) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
type OAuthState = { state: string; codeVerifier: string; expiresAt: number };

export async function sealOAuthState(value: OAuthState, password: string) {
  const payload = base64url(encoder.encode(JSON.stringify(value)));
  const signature = await crypto.subtle.sign(
    'HMAC',
    await signingKey(password),
    encoder.encode(payload),
  );
  return payload + '.' + base64url(new Uint8Array(signature));
}

export async function readOAuthState(
  value: string,
  expectedState: string,
  password: string,
): Promise<OAuthState | null> {
  try {
    if (!expectedState || value.length > 2048) return null;
    const parts = value.split('.');
    if (
      parts.length !== 2 ||
      !(await crypto.subtle.verify(
        'HMAC',
        await signingKey(password),
        bytes(parts[1]),
        encoder.encode(parts[0]),
      ))
    )
      return null;
    const state = JSON.parse(
      new TextDecoder().decode(bytes(parts[0])),
    ) as OAuthState;
    if (
      state.state !== expectedState ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(state.codeVerifier) ||
      !Number.isFinite(state.expiresAt) ||
      state.expiresAt <= Date.now()
    )
      return null;
    return state;
  } catch {
    return null;
  }
}
