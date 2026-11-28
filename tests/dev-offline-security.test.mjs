import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import { testDatabase } from './fixtures/postgres.mjs';
import { env, state } from './fixtures/security-runtime.mjs';

const fixture = new URL('./fixtures/security-runtime.mjs', import.meta.url)
  .href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers' || specifier === '@workos-inc/node')
      return { url: fixture, shortCircuit: true };
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.') && context.parentURL?.startsWith('file:')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        url.pathname.endsWith('/lib/postgres.ts') &&
        context.parentURL?.endsWith('/lib/server.ts')
      )
        return { url: fixture, shortCircuit: true };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const SECRET = 'local-test-secret-with-at-least-32-characters';
const LOCAL = { host: 'localhost:3100' };

async function workerModules(dev) {
  const bundle = await rolldown({
    input: fileURLToPath(new URL('../worker.ts', import.meta.url)),
    external: (id) => !/^[./]/.test(id) && !id.startsWith('@/'),
    resolve: {
      alias: { '@': fileURLToPath(new URL('..', import.meta.url)) },
    },
    transform: { define: { 'import.meta.env.DEV': String(dev) } },
    logLevel: 'silent',
  });
  const { output } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  return output.flatMap((chunk) => chunk.moduleIds ?? []);
}

test('production builds of the Worker contain no offline runtime', async () => {
  const offline = (ids) => ids.filter((id) => id.includes('/lib/dev-offline/'));
  assert.ok(offline(await workerModules(true)).length > 0);
  assert.deepEqual(offline(await workerModules(false)), []);
});

async function freshInstaller(name) {
  return import(`../lib/dev-offline/install.ts?${name}`);
}

function offlineEnv(overrides = {}) {
  for (const key of [
    'WORKOS_API_KEY',
    'WORKOS_CLIENT_ID',
    'WORKOS_COOKIE_PASSWORD',
  ])
    delete env[key];
  Object.assign(env, {
    IRSAL_DEV_OFFLINE: '1',
    IRSAL_DEV_SESSION_SECRET: SECRET,
    DATABASE_URL: 'postgresql://irsal:local@127.0.0.1:5999/irsal',
    ...overrides,
  });
}

async function localCookie(userId) {
  const { localSessionCookie } = await import('../lib/dev-offline/session.ts');
  return (await localSessionCookie(SECRET, userId)).split(';')[0];
}

test('without the offline runtime, missing WorkOS configuration never opens access', async () => {
  const { db } = await testDatabase();
  state.db = db;
  offlineEnv();
  state.identities.set('owner-session', {
    id: 'workos_owner',
    email: 'owner@example.test',
    emailVerified: true,
  });
  const { GET } = await import('../app/api/campaigns/route.ts');
  for (const cookie of [
    await localCookie('owner'),
    `${await localCookie('owner')}; irsal-session=owner-session`,
  ]) {
    const response = await GET(
      new Request('http://localhost:3100/api/campaigns', {
        headers: { ...LOCAL, cookie },
      }),
    );
    assert.ok([401, 503].includes(response.status), cookie);
  }
});

test('the Worker refuses the offline runtime unless every local condition holds', async () => {
  const cases = {
    flagOff: { IRSAL_DEV_OFFLINE: undefined },
    flagOther: { IRSAL_DEV_OFFLINE: 'true' },
    remoteDatabase: {
      DATABASE_URL: 'postgresql://irsal:secret@ep-example.neon.tech/irsal',
    },
    missingDatabase: { DATABASE_URL: undefined },
    shortSecret: { IRSAL_DEV_SESSION_SECRET: 'short' },
  };
  const { devOffline } = await import('../lib/server.ts');
  for (const [name, overrides] of Object.entries(cases)) {
    offlineEnv(overrides);
    const { installDevOffline } = await freshInstaller(name);
    // Off means the normal path; a broken offline request must not run at all.
    if (name.startsWith('flag')) assert.equal(installDevOffline(), false, name);
    else assert.throws(installDevOffline, /loopback database/, name);
    assert.equal(devOffline(), false, name);
  }
});

test('the offline runtime signs in only signed, enabled, loopback sessions and blocks egress', async (t) => {
  const { db, pg } = await testDatabase();
  state.db = db;
  offlineEnv();
  const network = globalThis.fetch;
  t.after(() => {
    Object.defineProperty(globalThis, 'fetch', {
      value: network,
      writable: true,
      configurable: true,
    });
  });
  const runtime = await freshInstaller('enabled');
  assert.equal(runtime.installDevOffline(), true);
  const { devOffline } = await import('../lib/server.ts');
  assert.equal(devOffline(), true);
  const { authenticateRequest } = await import('../lib/auth.ts');
  const cookie = await localCookie('owner');

  const signedIn = await authenticateRequest(new Headers({ ...LOCAL, cookie }));
  assert.equal(signedIn?.user.id, 'owner');
  for (const headers of [
    { host: 'irsal.ai', cookie },
    { host: 'localhost.example.com', cookie },
    { ...LOCAL, cookie: cookie.replace(/.$/, (c) => (c === '0' ? '1' : '0')) },
    { ...LOCAL, cookie: 'irsal-local-session=owner' },
    { ...LOCAL, cookie: 'irsal-session=stale-workos-session' },
    { ...LOCAL },
  ])
    assert.equal(await authenticateRequest(new Headers(headers)), null);
  await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  assert.equal(
    await authenticateRequest(new Headers({ ...LOCAL, cookie })),
    null,
  );

  assert.equal(
    await runtime.handleOfflineRoute(
      new Request('https://irsal.ai/api/auth/local', {
        headers: { host: 'irsal.ai' },
      }),
    ),
    undefined,
  );
  const signIn = await runtime.handleOfflineRoute(
    new Request('http://localhost:3100/api/auth/verify', {
      method: 'POST',
      headers: LOCAL,
      body: JSON.stringify({ email: 'nobody@example.test', code: '123456' }),
    }),
  );
  assert.equal(signIn.status, 403);

  await assert.rejects(fetch('https://api.stripe.com/v1/charges'), /blocked/);
  await assert.rejects(
    fetch('https://api.workos.com/user_management'),
    /blocked/,
  );

  // vinext installs its own fetch wrapper on first render; it must stay inner.
  globalThis.fetch = async () => new Response('framework');
  await assert.rejects(fetch('https://api.openai.com/v1/models'), /blocked/);
  assert.equal(
    await (await fetch('http://127.0.0.1:9/sql')).text(),
    'framework',
  );
});
