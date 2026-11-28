import { WorkOS, type User } from '@workos-inc/node';
import { ApiError, checkOrigin, database, failure, runtimeEnv } from './server';
import { ACCESS_DENIED, normalizeEmail, type StudioUser } from './auth-policy';
import { runAsUser } from './request-user';
import { measureStage } from './performance-trace.ts';

export const SESSION_COOKIE = 'irsal-session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;

// Reuse the SDK's JWKS cache, never a user's session or request context.
let client: WorkOS | undefined;
let configuredKey: string | undefined;
let configuredClient: string | undefined;

export function workos() {
  const { WORKOS_API_KEY, WORKOS_CLIENT_ID, WORKOS_COOKIE_PASSWORD } =
    runtimeEnv();
  if (
    !WORKOS_API_KEY ||
    !WORKOS_CLIENT_ID ||
    !WORKOS_COOKIE_PASSWORD ||
    WORKOS_COOKIE_PASSWORD.length < 32
  )
    throw new ApiError(
      'Sign-in is temporarily unavailable. Please try again later.',
      503,
    );
  if (
    !client ||
    configuredKey !== WORKOS_API_KEY ||
    configuredClient !== WORKOS_CLIENT_ID
  ) {
    client = new WorkOS(WORKOS_API_KEY, { clientId: WORKOS_CLIENT_ID });
    configuredKey = WORKOS_API_KEY;
    configuredClient = WORKOS_CLIENT_ID;
  }
  return client;
}

export function sessionOptions() {
  workos();
  return {
    sealSession: true as const,
    cookiePassword: runtimeEnv().WORKOS_COOKIE_PASSWORD!,
  };
}

export function cookieValue(headers: Headers, name = SESSION_COOKIE) {
  const entries = (headers.get('cookie') ?? '').split(';');
  for (const entry of entries) {
    const separator = entry.indexOf('=');
    if (entry.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(entry.slice(separator + 1));
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function sessionCookie(value: string, request: Request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? SESSION_SECONDS : 0}${secure}`;
}

export async function resolveUser(
  user: Pick<User, 'id' | 'email' | 'emailVerified'>,
): Promise<StudioUser> {
  if (!user.emailVerified) throw new ApiError(ACCESS_DENIED, 403);
  const email = normalizeEmail(user.email);
  const row = await database()
    .prepare(
      'SELECT id,email,workos_id,enabled FROM studio_users WHERE email=?',
    )
    .bind(email)
    .first<{
      id: string;
      email: string;
      workos_id: string | null;
      enabled: number;
    }>();
  if (!row || !row.enabled || (row.workos_id && row.workos_id !== user.id))
    throw new ApiError(ACCESS_DENIED, 403);
  if (!row.workos_id) {
    const linked = await database()
      .prepare(
        'UPDATE studio_users SET workos_id=? WHERE id=? AND enabled=1 AND (workos_id IS NULL OR workos_id=?) RETURNING id',
      )
      .bind(user.id, row.id, user.id)
      .first();
    if (!linked) throw new ApiError(ACCESS_DENIED, 403);
  }
  return { id: row.id, email, workosId: user.id };
}

export async function isApprovedEmail(email: string) {
  return Boolean(
    await database()
      .prepare('SELECT id FROM studio_users WHERE email=? AND enabled=1')
      .bind(normalizeEmail(email))
      .first(),
  );
}

type LocalSession = (headers: Headers) => Promise<StudioUser | null>;
let localSession: LocalSession | undefined;

/** Only worker.ts registers this, from the keyless runtime that development
 * builds alone include. Production never has a local session. */
export function registerLocalSession(resolve: LocalSession) {
  localSession = resolve;
}

export async function authenticateRequest(headers: Headers, refresh = true) {
  if (localSession) {
    const user = await localSession(headers);
    return user
      ? { user, sessionId: '', sealedSession: undefined as string | undefined }
      : null;
  }
  const value = cookieValue(headers);
  if (!value) return null;
  const session = workos().userManagement.loadSealedSession({
    sessionData: value,
    cookiePassword: runtimeEnv().WORKOS_COOKIE_PASSWORD!,
  });
  let result;
  try {
    result = await session.authenticate();
  } catch {
    throw new ApiError('Please sign in again.', 401);
  }
  if (result.authenticated) {
    return {
      user: await resolveUser(result.user),
      sessionId: result.sessionId,
      sealedSession: undefined as string | undefined,
    };
  }
  if (!refresh || result.reason !== 'invalid_jwt') return null;
  const renewed = await session.refresh();
  if (!renewed.authenticated) {
    if (renewed.retryable)
      throw new ApiError(
        'Sign-in is temporarily unavailable. Please try again.',
        503,
      );
    return null;
  }
  if (!renewed.session || !renewed.sealedSession)
    throw new ApiError(
      'Sign-in could not be renewed. Please sign in again.',
      401,
    );
  return {
    user: await resolveUser(renewed.session.user),
    sessionId: renewed.sessionId,
    sealedSession: renewed.sealedSession,
  };
}

export function withAuth<Args extends unknown[]>(
  handler: (request: Request, ...args: Args) => Promise<Response>,
) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    try {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method))
        checkOrigin(request);
      const auth = await measureStage('auth', () =>
        authenticateRequest(request.headers),
      );
      if (!auth) throw new ApiError('Please sign in to Irsal.', 401);
      if (
        request.method === 'POST' &&
        /^\/api\/(generate(?:\/|$)|captions$)/.test(
          new URL(request.url).pathname,
        )
      )
        await rateLimit(`generation:${auth.user.id}`, 120, 3600);
      const response = await runAsUser(auth.user, () =>
        handler(request, ...args),
      );
      response.headers.set('Cache-Control', 'private, no-store');
      response.headers.append('Vary', 'Cookie');
      // A security action may replace or clear the session itself. Never let
      // automatic refresh overwrite that explicit cookie.
      if (
        auth.sealedSession &&
        !response.headers
          .getSetCookie()
          .some((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
      )
        response.headers.append(
          'Set-Cookie',
          sessionCookie(auth.sealedSession, request),
        );
      return response;
    } catch (error) {
      const response = failure(error);
      response.headers.set('Cache-Control', 'no-store');
      if (error instanceof ApiError && [401, 403].includes(error.status))
        response.headers.append('Set-Cookie', sessionCookie('', request));
      return response;
    }
  };
}

/** Atomic, persistent limits shared by every Worker instance. */
export async function rateLimit(key: string, maximum: number, seconds: number) {
  const now = Math.floor(Date.now() / 1000);
  const window = Math.floor(now / seconds) * seconds;
  const hashed = Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  const row = await database()
    .prepare(
      'INSERT INTO auth_rate_limits(key,"window",count,expires_at) VALUES(?,?,1,?) ON CONFLICT(key) DO UPDATE SET "window"=excluded."window",count=CASE WHEN auth_rate_limits."window"=excluded."window" THEN auth_rate_limits.count+1 ELSE 1 END,expires_at=excluded.expires_at RETURNING count',
    )
    .bind(hashed, window, window + seconds)
    .first<{ count: number }>();
  if (!row || row.count > maximum)
    throw new ApiError(
      'Too many attempts. Please try again in a few minutes.',
      429,
    );
}
