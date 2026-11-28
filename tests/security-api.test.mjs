import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const root = new URL('../app/api/', import.meta.url);
const publicRoutes = new Set([
  // Deliberately public, reviewed event capabilities; ownership, token, CSRF,
  // privacy and capacity checks are exercised in event-operations.test.mjs.
  'events/public/[slug]/route.ts',
  'events/public/[slug]/manage/route.ts',
  'events/public/[slug]/cover/route.ts',
  'events/public/[slug]/tickets/route.ts',
  'events/public/[slug]/calendar/route.ts',
  'events/public/[slug]/orders/route.ts',
  // Each module has its own bounded public contract and isolated route tests:
  // recovery hides existence; quotes hold no inventory; series excludes private
  // siblings; attendee hubs and agendas require original confirmation tokens.
  'events/public/[slug]/recover/route.ts',
  'events/public/[slug]/quote/route.ts',
  'events/public/[slug]/series/route.ts',
  'events/public/[slug]/series/calendar/route.ts',
  'events/public/[slug]/hub/route.ts',
  'events/public/[slug]/sessions/route.ts',
  // Invitation capabilities are 256-bit tokens stored only as hashes; wrong,
  // foreign and expired tokens share one refusal (event-messages.test.mjs).
  'events/public/[slug]/invitation/route.ts',
  'events/public/[slug]/invitation/accept/route.ts',
  'events/public/[slug]/invitation/decline/route.ts',
  // The referrer-restricted Maps browser key for the read-only map on public pages.
  'maps/public-config/route.ts',
  'events/discover/route.ts',
  'organizers/public/[slug]/route.ts',
  'auth/callback/route.ts',
  'auth/google/route.ts',
  'auth/mfa/route.ts',
  'auth/session/route.ts',
  'auth/sign-in/route.ts',
  'auth/sign-out/route.ts',
  'auth/verify/route.ts',
  'social/media/[id]/route.ts',
  'social/webhook/route.ts',
  // Stripe snapshot webhooks authenticate the raw body with a fresh HMAC and
  // bind every receipt to its original connected account and payment mode.
  'payments/stripe/webhook/route.ts',
]);
const makeRequest = (path, method = 'GET', cookie = '', body) =>
  new Request('https://irsal.test/api/' + path, {
    method,
    headers: {
      Cookie: cookie,
      Origin: 'https://irsal.test',
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const context = (id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa') => ({
  params: Promise.resolve({ id }),
});

test('every private API export rejects anonymous and forged sessions before services run', async (t) => {
  const routes = (await readdir(root, { recursive: true })).filter((p) =>
    p.endsWith('/route.ts'),
  );
  let checked = 0;
  for (const route of routes) {
    if (publicRoutes.has(route)) continue;
    const routeModule = await import(new URL(route, root));
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      if (typeof routeModule[method] !== 'function') continue;
      for (const cookie of ['', 'irsal-session=forged']) {
        const response = await routeModule[method](
          makeRequest(route.replace('/route.ts', ''), method, cookie),
          context(),
        );
        assert.equal(response.status, 401, `${route} ${method} ${cookie}`);
        assert.match(response.headers.get('Cache-Control'), /no-store/);
      }
      checked++;
    }
  }
  assert.ok(checked >= 45, `Only ${checked} API methods were checked`);
  assert.equal(state.calls, 0);
  t.diagnostic(
    `Checked ${checked} private API methods with anonymous and forged sessions.`,
  );
});

test('the public Maps configuration carries only the browser key and map ID, never secrets', async () => {
  const { GET } = await import(new URL('maps/public-config/route.ts', root));
  const off = await GET();
  assert.deepEqual(await off.json(), { available: false });
  assert.match(off.headers.get('Cache-Control'), /no-store/);
  env.GOOGLE_MAPS_BROWSER_KEY = ' browser-key ';
  env.GOOGLE_MAPS_MAP_ID = 'map-id';
  try {
    assert.deepEqual(await (await GET()).json(), {
      available: true,
      key: 'browser-key',
      mode: 'production',
      mapId: 'map-id',
    });
  } finally {
    delete env.GOOGLE_MAPS_BROWSER_KEY;
    delete env.GOOGLE_MAPS_MAP_ID;
  }
  assert.equal(state.calls, 0);
});

test("authenticated users cannot read or delete another owner's designs, revisions, groups or assets", async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  env.DATABASE_URL = crypto.randomUUID();
  state.identities.set('owner', {
    id: 'workos_owner',
    email: 'owner@example.test',
    emailVerified: true,
  });
  state.identities.set('team', {
    id: 'workos_team',
    email: 'team@example.test',
    emailVerified: true,
  });
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  let assetReads = 0;
  env.FILES = {
    head: async () => {
      assetReads++;
      throw new Error('Foreign assets must never be read');
    },
  };
  try {
    await pg.query(
      "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Private campaign','2026-09-20')",
      [id],
    );
    await pg.query(
      "INSERT INTO campaigns(id,owner_id,name,group_id,payload,updated_at) VALUES($1,'owner','Private design',$1,$2,'2026-09-20')",
      [id, JSON.stringify({ id, privateFact: 'owner-only-fixture' })],
    );
    await pg.query(
      "INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES($1,$1,1,$2,'2026-09-20')",
      [id, JSON.stringify({ privateFact: 'owner-only-fixture' })],
    );
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,state) VALUES($1,'owner','ready')",
      [id],
    );
    const design = await import('../app/api/designs/[id]/route.ts');
    const group = await import('../app/api/campaign-groups/[id]/route.ts');
    const revisions =
      await import('../app/api/campaigns/[id]/revisions/route.ts');
    const asset = await import('../app/api/assets/[id]/route.ts');
    assert.equal(
      (
        await design.GET(
          makeRequest('designs/' + id, 'GET', 'irsal-session=owner'),
          context(id),
        )
      ).status,
      200,
    );
    for (const { path, endpoint } of [
      { path: 'designs', endpoint: design },
      { path: 'campaign-groups', endpoint: group },
      { path: 'assets', endpoint: asset },
    ]) {
      const response = await endpoint.GET(
        makeRequest(path + '/' + id, 'GET', 'irsal-session=team'),
        context(id),
      );
      assert.equal(response.status, 404, path);
      assert.doesNotMatch(await response.text(), /owner-only-fixture/);
    }
    const history = await revisions.GET(
      makeRequest(
        'campaigns/' + id + '/revisions',
        'GET',
        'irsal-session=team',
      ),
      context(id),
    );
    assert.deepEqual(await history.json(), []);
    for (const { path, endpoint } of [
      { path: 'designs', endpoint: design },
      { path: 'campaign-groups', endpoint: group },
    ]) {
      const response = await endpoint.DELETE(
        makeRequest(path + '/' + id, 'DELETE', 'irsal-session=team', {
          revision: 1,
        }),
        context(id),
      );
      assert.ok(response.status >= 400, path);
    }
    const { readJson } = await import('../lib/server.ts');
    const { withAuth } = await import('../lib/auth.ts');
    const nested = await withAuth(async (request) =>
      Response.json(await readJson(request)),
    )(
      makeRequest('designs', 'POST', 'irsal-session=team', {
        nested: [{ logo: { url: '/api/assets/' + id } }],
      }),
    );
    assert.equal(nested.status, 404);
    assert.equal(assetReads, 0);
    assert.equal(
      (
        await pg.query(
          'SELECT COUNT(*)::int AS count FROM campaigns WHERE id=$1',
          [id],
        )
      ).rows[0].count,
      1,
    );
  } finally {
    await pg.close();
    state.db = null;
    state.identities.clear();
    delete env.FILES;
  }
});

test('real session middleware enforces enabled users, verified email and bound identity on each request', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  env.DATABASE_URL = crypto.randomUUID();
  const { GET } = await import('../app/api/workspace/route.ts');
  const approved = {
    id: 'workos_owner',
    email: 'owner@example.test',
    emailVerified: true,
  };
  try {
    state.identities.set('approved', approved);
    assert.equal(
      (await GET(makeRequest('workspace', 'GET', 'irsal-session=approved')))
        .status,
      200,
    );
    for (const identity of [
      { ...approved, emailVerified: false },
      { ...approved, id: 'wrong-workos-identity' },
      { ...approved, email: 'owner+alias@example.test' },
      { ...approved, email: 'outsider@example.test' },
    ]) {
      state.identities.set('denied', identity);
      assert.equal(
        (await GET(makeRequest('workspace', 'GET', 'irsal-session=denied')))
          .status,
        403,
      );
    }
    await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
    assert.equal(
      (await GET(makeRequest('workspace', 'GET', 'irsal-session=approved')))
        .status,
      403,
    );
    const key = env.WORKOS_COOKIE_PASSWORD;
    delete env.WORKOS_COOKIE_PASSWORD;
    try {
      assert.equal(
        (await GET(makeRequest('workspace', 'GET', 'irsal-session=approved')))
          .status,
        503,
      );
    } finally {
      env.WORKOS_COOKIE_PASSWORD = key;
    }
  } finally {
    await pg.close();
    state.db = null;
    state.identities.clear();
  }
});

test('unapproved email probes are rate limited without sending codes or creating accounts', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  env.DATABASE_URL = crypto.randomUUID();
  try {
    const { POST } = await import('../app/api/auth/sign-in/route.ts');
    for (let i = 0; i < 10; i++) {
      const response = await POST(
        makeRequest('auth/sign-in', 'POST', '', {
          email: `outsider${i}@example.test`,
        }),
      );
      assert.equal(response.status, 403);
    }
    const blocked = await POST(
      makeRequest('auth/sign-in', 'POST', '', {
        email: 'another@example.test',
      }),
    );
    assert.equal(blocked.status, 429);
    assert.equal(state.calls, 0);
  } finally {
    await pg.close();
    state.db = null;
  }
});

test('signed media and webhooks fail closed without valid signatures', async () => {
  const { GET } = await import('../app/api/social/media/[id]/route.ts');
  assert.equal(
    (
      await GET(
        makeRequest('social/media/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'),
        context(),
      )
    ).status,
    404,
  );
  const { POST } = await import('../app/api/social/webhook/route.ts');
  env.POSTPROXY_WEBHOOK_SECRET = 'test-only-webhook-secret';
  try {
    assert.equal(
      (
        await POST(
          makeRequest('social/webhook', 'POST', '', { type: 'post.published' }),
        )
      ).status,
      401,
    );
  } finally {
    delete env.POSTPROXY_WEBHOOK_SECRET;
  }
});

test('bounded multipart uploads preserve image bytes and register only the authenticated owner', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  env.DATABASE_URL = crypto.randomUUID();
  state.identities.set('owner', {
    id: 'workos_owner',
    email: 'owner@example.test',
    emailVerified: true,
  });
  const objects = new Map();
  env.FILES = {
    put: async (key, bytes, options) => objects.set(key, { bytes, options }),
    delete: async (key) => objects.delete(key),
  };
  try {
    const { POST } = await import('../app/api/assets/route.ts');
    const bytes = await readFile(
      new URL('../public/assets/long-table.jpg', import.meta.url),
    );
    const form = new FormData();
    form.set('file', new File([bytes], 'poster.jpg', { type: 'image/jpeg' }));
    const response = await POST(
      new Request('https://irsal.test/api/assets', {
        method: 'POST',
        headers: {
          Origin: 'https://irsal.test',
          Cookie: 'irsal-session=owner',
        },
        body: form,
      }),
    );
    assert.equal(response.status, 201);
    const saved = await response.json();
    assert.deepEqual(Buffer.from(objects.get(saved.id).bytes), bytes);
    assert.equal(objects.get(saved.id).options.customMetadata.ownerId, 'owner');
    const row = (
      await pg.query('SELECT owner_id,state FROM stored_assets WHERE key=$1', [
        saved.id,
      ])
    ).rows[0];
    assert.deepEqual(row, { owner_id: 'owner', state: 'ready' });
    const rejected = await POST(
      new Request('https://irsal.test/api/assets', {
        method: 'POST',
        headers: {
          Origin: 'https://irsal.test',
          Cookie: 'irsal-session=owner',
          'Content-Length': '11000001',
        },
        body: 'small',
      }),
    );
    assert.equal(rejected.status, 413);
    assert.equal(objects.size, 1);
  } finally {
    await pg.close();
    state.db = null;
    state.identities.clear();
    delete env.FILES;
  }
});
