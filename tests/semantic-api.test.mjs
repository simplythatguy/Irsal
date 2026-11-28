import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/semantic-api-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        ['server', 'auth'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL('./fixtures/semantic-api-transport.mjs', import.meta.url)
            .href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { runAsUser } = await import('../lib/request-user.ts');
const { POST: createGroup } =
  await import('../app/api/campaign-groups/route.ts');
const { PUT: updateGroup, GET: readGroup } =
  await import('../app/api/campaign-groups/[id]/route.ts');
const owner = {
    id: 'owner',
    email: 'owner@example.test',
    workosId: 'workos_owner',
  },
  team = { id: 'team', email: 'team@example.test', workosId: 'workos_team' };
const request = (data, method = 'POST') =>
  new Request('http://localhost/api/fixture', {
    method,
    ...(method !== 'GET'
      ? {
          body: JSON.stringify(data),
          headers: { 'Content-Type': 'application/json' },
        }
      : {}),
  });

test('campaign brand API roundtrips, preserves omitted kits, rejects stale saves and blocks foreign nested assets', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
    iconId = 'cccccccc-cccc-4ccc-accc-cccccccccccc',
    other = 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
  try {
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,state) VALUES($1,'owner','ready'),($2,'owner','ready'),($3,'team','ready')",
      [id, iconId, other],
    );
    state.files.set(id, { customMetadata: { ownerId: 'owner' } });
    state.files.set(iconId, { customMetadata: { ownerId: 'owner' } });
    state.files.set(other, { customMetadata: { ownerId: 'team' } });
    const kit = {
      primaryColor: '#aabbcc',
      secondaryColors: ['#000000'],
      icon: { url: '/api/assets/' + iconId, name: 'Icon' },
      logo: { url: '/api/assets/' + id, name: 'Logo' },
      sponsorLogos: [],
    };
    const response = await runAsUser(owner, () =>
      createGroup(
        request({ name: 'Brand', brandBrief: 'Friendly.', brandKit: kit }),
      ),
    );
    assert.equal(response.status, 201);
    const group = await response.json();
    assert.equal(group.brandKit.primaryColor, '#AABBCC');
    const context = { params: Promise.resolve({ id: group.id }) };
    assert.equal(
      (await runAsUser(team, () => readGroup(request({}, 'GET'), context)))
        .status,
      404,
    );
    const preserved = await runAsUser(owner, () =>
      updateGroup(
        request(
          {
            name: 'Renamed',
            brandBrief: 'Friendly.',
            pinned: true,
            revision: 1,
          },
          'PUT',
        ),
        context,
      ),
    );
    assert.equal(preserved.status, 200);
    assert.deepEqual((await preserved.json()).brandKit, {
      ...kit,
      primaryColor: '#AABBCC',
    });
    assert.equal(
      (
        await runAsUser(owner, () =>
          updateGroup(request({ ...group, name: 'Stale' }, 'PUT'), context),
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await runAsUser(owner, () =>
          updateGroup(
            request(
              {
                ...group,
                revision: 2,
                brandKit: {
                  ...kit,
                  icon: { url: '/api/assets/' + other, name: 'Foreign icon' },
                },
              },
              'PUT',
            ),
            context,
          ),
        )
      ).status,
      404,
    );
    const removed = await runAsUser(owner, () =>
      updateGroup(
        request(
          {
            ...group,
            revision: 2,
            brandKit: { secondaryColors: [], sponsorLogos: [] },
          },
          'PUT',
        ),
        context,
      ),
    );
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).brandKit.logo, undefined);
    assert.ok(
      state.files.has(id),
      'Removing a reference does not delete a reusable image',
    );
    assert.equal(
      (await createGroup(request({ name: 'Unauthenticated' }))).status,
      401,
    );
  } finally {
    state.db = null;
    state.files.clear();
    await pg.close();
  }
});
