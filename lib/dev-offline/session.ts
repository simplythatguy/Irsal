import type { StudioUser } from '../auth-policy.ts';
import type { PostgresDatabase } from '../postgres.ts';

export const LOCAL_SESSION_COOKIE = 'irsal-local-session';
export const LOCAL_ORGANIZER = {
  id: 'local-organizer',
  email: 'organizer@example.com',
};
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLoopbackHost(host: string | null | undefined) {
  if (!host) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

function hmacKey(secret: string) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

const sessionData = (userId: string) =>
  new TextEncoder().encode(`irsal-local-session:${userId}`);

async function signature(secret: string, userId: string) {
  const mac = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(secret),
    sessionData(userId),
  );
  return Array.from(new Uint8Array(mac), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

async function verified(secret: string, userId: string, hex: string) {
  if (!/^[0-9a-f]{64}$/.test(hex)) return false;
  const mac = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  return crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    mac,
    sessionData(userId),
  );
}

function readCookie(headers: Headers) {
  for (const entry of (headers.get('cookie') ?? '').split(';')) {
    const separator = entry.indexOf('=');
    if (entry.slice(0, separator).trim() === LOCAL_SESSION_COOKIE)
      return entry.slice(separator + 1).trim();
  }
  return '';
}

export async function localSessionCookie(
  secret: string,
  userId: string | null,
) {
  if (!userId)
    return `${LOCAL_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  return `${LOCAL_SESSION_COOKIE}=${userId}.${await signature(secret, userId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`;
}

/** Resolves a signed local cookie to an enabled account, on loopback only. */
export function localSessionResolver(
  secret: string,
  database: () => PostgresDatabase,
) {
  return async (headers: Headers): Promise<StudioUser | null> => {
    if (!isLoopbackHost(headers.get('host'))) return null;
    const value = readCookie(headers);
    const separator = value.lastIndexOf('.');
    if (separator < 1) return null;
    const userId = value.slice(0, separator);
    if (!(await verified(secret, userId, value.slice(separator + 1))))
      return null;
    const row = await database()
      .prepare(
        'SELECT id,email,workos_id FROM studio_users WHERE id=? AND enabled=1',
      )
      .bind(userId)
      .first<{ id: string; email: string; workos_id: string | null }>();
    return row
      ? { id: row.id, email: row.email, workosId: row.workos_id ?? '' }
      : null;
  };
}
