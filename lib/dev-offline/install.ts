// Keyless local development. worker.ts imports this module only behind
// `import.meta.env.DEV`, so production builds contain none of it.
import { neonConfig } from '@neondatabase/serverless';
import { registerLocalSession } from '../auth';
import { ACCESS_DENIED, normalizeEmail } from '../auth-policy';
import { database, markDevOffline, runtimeEnv } from '../server';
import { handleOpenAI } from './openai';
import { handleRunware } from './runware';
import { handleZernio, type OfflineStore } from './zernio';
import {
  isLoopbackHost,
  LOCAL_ORGANIZER,
  localSessionCookie,
  localSessionResolver,
} from './session';

let installed: boolean | undefined;

function isLoopbackUrl(value: string | undefined) {
  try {
    return !!value && isLoopbackHost(new URL(value).host);
  } catch {
    return false;
  }
}

const store: OfflineStore = {
  async read(key) {
    const object = await runtimeEnv().FILES.get(`dev-offline/${key}`);
    return object ? await object.json() : undefined;
  },
  async write(key, value) {
    await runtimeEnv().FILES.put(`dev-offline/${key}`, JSON.stringify(value));
  },
};

function offlineFetch(network: typeof fetch): typeof fetch {
  return async (resource, init) => {
    const url = new URL(resource instanceof Request ? resource.url : resource);
    if (isLoopbackHost(url.host)) return network(resource, init);
    const request = new Request(resource, init);
    if (
      url.origin === 'https://api.openai.com' &&
      url.pathname === '/v1/responses'
    )
      return handleOpenAI(request);
    if (url.origin === 'https://api.runware.ai') return handleRunware(request);
    if (
      url.origin === 'https://zernio.com' &&
      url.pathname.startsWith('/api/v1/')
    )
      return handleZernio(request, store);
    // Fail closed: offline development never reaches a real provider.
    throw new TypeError(
      `Offline development blocked a request to ${url.host}.`,
    );
  };
}

const INTERCEPTED = Symbol.for('irsal.devOffline.fetch');

// vinext replaces globalThis.fetch on its first render with a caching wrapper
// around the native fetch it captured at load. Wrapping every later assignment
// keeps this interceptor outermost, so no request can bypass it.
function interceptFetch() {
  const global = globalThis as typeof globalThis & { [INTERCEPTED]?: true };
  if (global[INTERCEPTED]) return;
  global[INTERCEPTED] = true;
  let current = offlineFetch(globalThis.fetch.bind(globalThis));
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    get: () => current,
    set: (next: typeof fetch) => {
      current = offlineFetch(next);
    },
  });
}

/** Enables the local doubles once, only with the launcher's loopback database
 * and session secret. Returns whether this Worker runs offline. A requested
 * offline run that is missing either throws, so it can never quietly use the
 * real services a stray .dev.vars or configuration provides. */
export function installDevOffline() {
  if (installed !== undefined) return installed;
  const env = runtimeEnv();
  if (env.IRSAL_DEV_OFFLINE !== '1') return (installed = false);
  if (
    !isLoopbackUrl(env.DATABASE_URL) ||
    (env.IRSAL_DEV_SESSION_SECRET?.length ?? 0) < 32
  )
    throw new Error(
      'Offline development needs the loopback database and session secret that `npm run dev:offline` provides.',
    );
  installed = true;
  markDevOffline();
  neonConfig.fetchEndpoint = (host, port) => `http://${host}:${port}/sql`;
  registerLocalSession(
    localSessionResolver(env.IRSAL_DEV_SESSION_SECRET!, database),
  );
  interceptFetch();
  return true;
}

async function signIn(email: string, request: Request) {
  const row = await database()
    .prepare(
      'SELECT id,email,workos_id FROM studio_users WHERE email=? AND enabled=1',
    )
    .bind(normalizeEmail(email))
    .first<{ id: string; email: string; workos_id: string | null }>();
  if (!row) return Response.json({ error: ACCESS_DENIED }, { status: 403 });
  const cookie = await localSessionCookie(
    runtimeEnv().IRSAL_DEV_SESSION_SECRET!,
    row.id,
  );
  const user = { id: row.id, email: row.email, workosId: row.workos_id ?? '' };
  return request.method === 'GET'
    ? new Response(null, {
        status: 303,
        headers: { Location: '/#studio', 'Set-Cookie': cookie },
      })
    : Response.json({ user }, { headers: { 'Set-Cookie': cookie } });
}

/** Local stand-ins for the WorkOS sign-in routes, so the existing sign-in
 * screen works without credentials. Every account still needs an enabled
 * studio_users row. */
export async function handleOfflineRoute(request: Request) {
  const url = new URL(request.url);
  if (
    !url.pathname.startsWith('/api/auth/') ||
    !isLoopbackHost(request.headers.get('host'))
  )
    return undefined;
  const route = `${request.method} ${url.pathname}`;
  const noStore = (response: Response) => {
    response.headers.set('Cache-Control', 'no-store');
    return response;
  };
  if (route === 'GET /api/auth/google' || route === 'GET /api/auth/local')
    return noStore(await signIn(LOCAL_ORGANIZER.email, request));
  if (route === 'POST /api/auth/sign-in')
    return noStore(Response.json({ sent: true }));
  if (route === 'POST /api/auth/verify') {
    const input = (await request.json().catch(() => ({}))) as {
      email?: unknown;
      code?: unknown;
    };
    if (typeof input.email !== 'string' || !/^\d{6}$/.test(String(input.code)))
      return noStore(
        Response.json({ error: 'Enter the 6-digit code.' }, { status: 400 }),
      );
    return noStore(await signIn(input.email, request));
  }
  if (route === 'POST /api/auth/sign-out') {
    const response = Response.json({ signedOut: true });
    response.headers.append(
      'Set-Cookie',
      await localSessionCookie(runtimeEnv().IRSAL_DEV_SESSION_SECRET!, null),
    );
    response.headers.append(
      'Set-Cookie',
      'irsal-session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    );
    return noStore(response);
  }
  if (route === 'GET /api/auth/profile') {
    const resolve = localSessionResolver(
      runtimeEnv().IRSAL_DEV_SESSION_SECRET!,
      database,
    );
    const user = await resolve(request.headers);
    return noStore(
      user
        ? Response.json({
            firstName: 'Local',
            email: user.email,
            mfaEnabled: false,
            avatarUrl: null,
          })
        : Response.json({ error: 'Please sign in to Irsal.' }, { status: 401 }),
    );
  }
  return undefined;
}
