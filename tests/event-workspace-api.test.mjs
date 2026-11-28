import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/event-workspace-transport.mjs';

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
          url: new URL(
            './fixtures/event-workspace-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { runAsUser } = await import('../lib/request-user.ts');
const { blankCampaign } = await import('../lib/document.ts');
const teams = await import('../app/api/teams/route.ts');
const team = await import('../app/api/teams/[id]/route.ts');
const pins = await import('../app/api/saved-pins/route.ts');
const pin = await import('../app/api/saved-pins/[id]/route.ts');
const defaults = await import('../app/api/organization-defaults/route.ts');
const events = await import('../app/api/campaigns/route.ts');
const event = await import('../app/api/campaigns/[id]/route.ts');
const workspace = await import('../app/api/workspace/route.ts');
const organizations = await import('../app/api/campaign-groups/[id]/route.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const foreign = {
  id: 'team',
  email: 'team@example.test',
  workosId: 'workos_team',
};
const orgId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const secondOrg = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const foreignOrg = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const archivedOrg = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const get = (path = '') => new Request('https://studio.example/api/' + path);
const req = (method, body, origin = 'https://studio.example') =>
  new Request('https://studio.example/api/fixture', {
    method,
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    headers: { 'Content-Type': 'application/json', Origin: origin },
  });
const context = (id) => ({ params: Promise.resolve({ id }) });
const asOwner = (action) => runAsUser(owner, action);
const asForeign = (action) => runAsUser(foreign, action);
async function json(response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  state.env = {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('No external requests are allowed in this test.');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    state.env = {};
    await pg.close();
  });
  await pg.query(
    `INSERT INTO campaign_groups(id,owner_id,name,archived,updated_at) VALUES
    ($1,'owner','First',0,'2026-10-03'),($2,'owner','Second',0,'2026-10-03'),
    ($3,'team','Private foreign',0,'2026-10-03'),($4,'owner','Archived',1,'2026-10-03')`,
    [orgId, secondOrg, foreignOrg, archivedOrg],
  );
  return { pg, db };
}
const makeTeam = (organizationId = orgId) =>
  asOwner(async () =>
    json(
      await teams.POST(req('POST', { organizationId, name: 'Calgary' })),
      201,
    ),
  );
const pinInput = (teamId = null, organizationId = orgId) => ({
  organizationId,
  teamId,
  label: 'North entrance',
  address: {
    label: 'Campus building',
    lat: 53.5232,
    lng: -113.5263,
    placeId: 'place-fixture',
  },
  lat: 53.524,
  lng: -113.526,
});
const draft = (patch = {}) => ({
  ...blankCampaign('Event', orgId),
  composerDraft: 'A real event brief',
  ...patch,
});
const makeEvent = (patch = {}) =>
  asOwner(async () => json(await events.POST(req('POST', draft(patch))), 201));

test('teams CRUD is scoped to the authenticated owner and protected against stale revisions and cross-origin writes', async (t) => {
  const { pg } = await setup(t);
  assert.equal(
    (await teams.GET(get(`teams?organizationId=${orgId}`))).status,
    401,
  );
  const created = await makeTeam();
  assert.equal(created.name, 'Calgary');
  assert.equal(created.organizationId, orgId);
  assert.equal(created.revision, 1);
  assert.deepEqual(
    (
      await json(
        await asOwner(() => teams.GET(get(`teams?organizationId=${orgId}`))),
      )
    ).teams,
    [created],
  );
  assert.equal(
    (await asForeign(() => team.GET(get(), context(created.id)))).status,
    404,
  );
  assert.equal(
    (await asForeign(() => teams.GET(get(`teams?organizationId=${orgId}`))))
      .status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        teams.POST(req('POST', { organizationId: foreignOrg, name: 'Leak' })),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        teams.POST(
          req('POST', { organizationId: archivedOrg, name: 'Hidden' }),
        ),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await asOwner(() =>
        teams.POST(req('POST', { organizationId: orgId, name: ' ' })),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await asOwner(() =>
        team.PUT(
          req('PUT', { name: 'Attack', revision: 1 }, 'https://evil.example'),
          context(created.id),
        ),
      )
    ).status,
    403,
  );
  const updated = await json(
    await asOwner(() =>
      team.PUT(
        req('PUT', { name: 'Edmonton', revision: 1 }),
        context(created.id),
      ),
    ),
  );
  assert.equal(updated.revision, 2);
  assert.equal(
    (
      await asOwner(() =>
        team.PUT(
          req('PUT', { name: 'Stale', revision: 1 }),
          context(created.id),
        ),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await asForeign(() =>
        team.DELETE(req('DELETE', { revision: 2 }), context(created.id)),
      )
    ).status,
    409,
  );
  assert.equal(
    (await asOwner(() => team.DELETE(req('DELETE', {}), context(created.id))))
      .status,
    400,
  );
  assert.equal(
    (
      await asOwner(() =>
        team.DELETE(req('DELETE', { revision: 1 }), context(created.id)),
      )
    ).status,
    409,
  );
  await json(
    await asOwner(() =>
      team.DELETE(req('DELETE', { revision: 2 }), context(created.id)),
    ),
  );
  assert.equal(
    (await asOwner(() => team.GET(get(), context(created.id)))).status,
    404,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_teams')).rows[0]
      .n,
    0,
  );
});

test('saved pins validate coordinates, team associations, owner scoping, filters, revisions and explicit moves', async (t) => {
  await setup(t);
  const ownTeam = await makeTeam(),
    otherTeam = await makeTeam(secondOrg);
  const orgPin = await json(
    await asOwner(() =>
      pins.POST(req('POST', { ...pinInput(), ownerId: 'team' })),
    ),
    201,
  );
  const teamPin = await json(
    await asOwner(() => pins.POST(req('POST', pinInput(ownTeam.id)))),
    201,
  );
  assert.equal(orgPin.ownerId, 'owner');
  assert.equal(orgPin.teamId, null);
  assert.deepEqual(teamPin.address, pinInput().address);
  assert.equal(
    (
      await json(
        await asOwner(() =>
          pins.GET(get(`saved-pins?organizationId=${orgId}`)),
        ),
      )
    ).pins.length,
    2,
  );
  assert.deepEqual(
    (
      await json(
        await asOwner(() =>
          pins.GET(get(`saved-pins?organizationId=${orgId}&teamId=`)),
        ),
      )
    ).pins,
    [orgPin],
  );
  assert.deepEqual(
    (
      await json(
        await asOwner(() =>
          pins.GET(
            get(`saved-pins?organizationId=${orgId}&teamId=${ownTeam.id}`),
          ),
        ),
      )
    ).pins,
    [teamPin],
  );
  for (const invalid of [pinInput(otherTeam.id), pinInput(null, foreignOrg)])
    assert.equal(
      (await asOwner(() => pins.POST(req('POST', invalid)))).status,
      404,
    );
  assert.equal(
    (
      await asOwner(() =>
        pins.GET(
          get(`saved-pins?organizationId=${orgId}&teamId=${otherTeam.id}`),
        ),
      )
    ).status,
    404,
  );
  assert.equal(
    (await asForeign(() => pin.GET(get(), context(teamPin.id)))).status,
    404,
  );
  assert.equal(
    (await asForeign(() => pins.GET(get(`saved-pins?organizationId=${orgId}`))))
      .status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        pins.POST(req('POST', { ...pinInput(), lat: 30, lng: 31 })),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await asOwner(() =>
        pin.PUT(req('PUT', { ...pinInput(), revision: 0 }), context(orgPin.id)),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await asOwner(() =>
        team.DELETE(req('DELETE', { revision: 1 }), context(ownTeam.id)),
      )
    ).status,
    409,
  );
  const moved = await json(
    await asOwner(() =>
      pin.PUT(
        req('PUT', { ...pinInput(otherTeam.id, secondOrg), revision: 1 }),
        context(teamPin.id),
      ),
    ),
  );
  assert.equal(moved.organizationId, secondOrg);
  assert.equal(moved.teamId, otherTeam.id);
  assert.equal(moved.revision, 2);
  assert.equal(
    (
      await asOwner(() =>
        pin.PUT(
          req('PUT', { ...pinInput(), revision: 1 }),
          context(teamPin.id),
        ),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await asForeign(() =>
        pin.DELETE(req('DELETE', { revision: 2 }), context(teamPin.id)),
      )
    ).status,
    409,
  );
  await json(
    await asOwner(() =>
      pin.DELETE(req('DELETE', { revision: 2 }), context(teamPin.id)),
    ),
  );
  await json(
    await asOwner(() =>
      team.DELETE(req('DELETE', { revision: 1 }), context(ownTeam.id)),
    ),
  );
});

test('all GETs stay read-only and default reads never seed rows or call providers', async (t) => {
  const { pg, db } = await setup(t);
  const ownTeam = await makeTeam();
  const ownPin = await json(
    await asOwner(() => pins.POST(req('POST', pinInput(ownTeam.id)))),
    201,
  );
  const ownEvent = await makeEvent({ teamId: ownTeam.id });
  const queries = [];
  const originalQuery = db.transport.query.bind(db.transport),
    originalTransaction = db.transport.transaction.bind(db.transport);
  db.transport.query = async (query) => {
    queries.push(query.text);
    return originalQuery(query);
  };
  db.transport.transaction = async (batch) => {
    queries.push(...batch.map((q) => q.text));
    return originalTransaction(batch);
  };
  for (const read of [
    () => teams.GET(get(`teams?organizationId=${orgId}`)),
    () => team.GET(get(), context(ownTeam.id)),
    () => pins.GET(get(`saved-pins?organizationId=${orgId}`)),
    () => pin.GET(get(), context(ownPin.id)),
    () => defaults.GET(get(`organization-defaults?organizationId=${orgId}`)),
    () => workspace.GET(get()),
    () => event.GET(get(), context(ownEvent.id)),
  ]) {
    const response = await asOwner(read);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.ok(queries.length > 0);
  assert.ok(
    queries.every((sql) => /^SELECT\b/i.test(sql.trim())),
    queries.join('\n'),
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM organization_defaults'))
      .rows[0].n,
    0,
  );
  const empty = await json(
    await asOwner(() =>
      defaults.GET(get(`organization-defaults?organizationId=${orgId}`)),
    ),
  );
  assert.deepEqual(empty, {
    organizationId: orgId,
    connectedAccountIds: [],
    revision: 0,
    updatedAt: '',
  });
  assert.equal(
    (
      await asForeign(() =>
        defaults.GET(get(`organization-defaults?organizationId=${orgId}`)),
      )
    ).status,
    404,
  );
});

async function socialFixture(pg, provider) {
  const profileId = '111111111111111111111111';
  const groupId =
    provider === 'zernio' ? `zernio:${profileId}` : 'postproxy-group';
  const id =
    provider === 'zernio'
      ? 'zernio:222222222222222222222222'
      : 'postproxy-account';
  state.env =
    provider === 'zernio'
      ? { SOCIAL_PROVIDER: provider, ZERNIO_API_KEY: 'fixture' }
      : {
          SOCIAL_PROVIDER: provider,
          POSTPROXY_API_KEY: 't_fixture',
          POSTPROXY_ENVIRONMENT: 'sandbox',
        };
  await pg.query(
    'INSERT INTO social_groups(id,owner_id,provider_id,provider) VALUES($1,$2,$3,$4)',
    [`group-${provider}`, 'owner', groupId, provider],
  );
  const account = {
    id,
    provider,
    profileId: '222222222222222222222222',
    groupId,
    platform: 'instagram',
    name: 'Owned account',
    connectionName: 'Owned account',
    status: 'active',
    placementId: null,
  };
  await pg.query(
    'INSERT INTO social_accounts(id,owner_id,group_id,payload) VALUES($1,$2,$3,$4)',
    [id, 'owner', groupId, JSON.stringify(account)],
  );
  return id;
}

for (const provider of ['zernio', 'postproxy'])
  test(`organization and event account defaults use the existing ${provider} ownership resolver`, async (t) => {
    const { pg } = await setup(t);
    const accountId = await socialFixture(pg, provider);
    const save = (revision, ids = [accountId]) =>
      asOwner(() =>
        defaults.PUT(
          req('PUT', {
            organizationId: orgId,
            connectedAccountIds: ids,
            revision,
          }),
        ),
      );
    const first = await json(await save(0));
    assert.equal(first.revision, 1);
    assert.deepEqual(first.connectedAccountIds, [accountId]);
    assert.equal((await save(0)).status, 409);
    assert.equal((await save(1, ['foreign-account'])).status, 404);
    assert.equal((await save(1, [accountId, accountId])).status, 400);
    assert.equal(
      (
        await asForeign(() =>
          defaults.PUT(
            req('PUT', {
              organizationId: foreignOrg,
              connectedAccountIds: [accountId],
              revision: 0,
            }),
          ),
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await asOwner(() =>
          events.POST(
            req(
              'POST',
              draft({
                organizationOverrides: {
                  connectedAccountIds: ['foreign-account'],
                },
              }),
            ),
          ),
        )
      ).status,
      404,
    );
    const saved = await makeEvent({
      organizationOverrides: { connectedAccountIds: [accountId] },
    });
    assert.deepEqual(saved.organizationOverrides.connectedAccountIds, [
      accountId,
    ]);
    // Routine image/result saves must not wait on a newly stale account cache.
    await pg.exec(
      "UPDATE social_accounts SET refreshed_at=now()-interval '2 hours'",
    );
    const resaved = await json(
      await asOwner(() =>
        event.PUT(
          req('PUT', { ...saved, name: 'Saved result' }),
          context(saved.id),
        ),
      ),
    );
    assert.equal(resaved.revision, 2);
    const cleared = await json(await save(1, []));
    assert.equal(cleared.revision, 2);
    assert.deepEqual(cleared.connectedAccountIds, []);
  });

test('event saves preserve revision history, additive metadata, chat links and manual lifecycle overrides', async (t) => {
  const { pg } = await setup(t);
  const ownTeam = await makeTeam();
  const otherTeam = await makeTeam(secondOrg);
  for (const invalid of [
    blankCampaign('Blank', orgId),
    draft({ composerDraft: '  ', revision: 100 }),
    draft({ campaignId: null }),
  ])
    assert.equal(
      (await asOwner(() => events.POST(req('POST', invalid)))).status,
      400,
    );
  assert.equal(
    (
      await asOwner(() =>
        events.POST(req('POST', draft({ teamId: otherTeam.id }))),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        events.POST(req('POST', draft({ campaignId: archivedOrg }))),
      )
    ).status,
    400,
  );
  const lifecycle = {
    endsAt: '2020-01-01T00:00:00Z',
    timeZone: 'America/Edmonton',
    settlement: 'auto',
  };
  const document = draft().document;
  const saved = await makeEvent({
    teamId: ownTeam.id,
    lifecycle,
    canvases: ['a', 'b'].map((id) => ({
      id,
      name: id,
      format: 'portrait',
      document,
    })),
    carouselGroups: [
      { id: 'carousel', name: 'Saved order', canvasIds: ['b', 'a'] },
    ],
    messages: [
      {
        id: 'result',
        role: 'assistant',
        text: 'Ready',
        canvasIds: ['a'],
        createdAt: '2026-10-03T18:00:00Z',
        source: 'text',
      },
    ],
    organizationOverrides: {
      brandBrief: 'Event branding',
      connectedAccountIds: [],
    },
  });
  const snapshot = (
    await pg.query(
      'SELECT payload::text FROM revisions WHERE campaign_id=$1 AND revision=1',
      [saved.id],
    )
  ).rows[0].payload;
  const index = await json(await asOwner(() => workspace.GET(get())));
  assert.equal(index.designs[0].settled, 1);
  assert.deepEqual(index.designs[0].lifecycle, lifecycle);
  assert.equal(index.designs[0].teamId, ownTeam.id);
  assert.equal(index.teams.length, 2);
  const foreignIndex = await json(await asForeign(() => workspace.GET(get())));
  assert.equal(foreignIndex.designs.length, 0);
  assert.equal(foreignIndex.teams.length, 0);
  assert.equal(
    (
      await asOwner(() =>
        team.DELETE(req('DELETE', { revision: 1 }), context(ownTeam.id)),
      )
    ).status,
    409,
  );
  const oldClient = { ...saved };
  delete oldClient.teamId;
  delete oldClient.lifecycle;
  delete oldClient.carouselGroups;
  delete oldClient.organizationOverrides;
  const updated = await json(
    await asOwner(() =>
      event.PUT(
        req('PUT', { ...oldClient, name: 'Renamed' }),
        context(saved.id),
      ),
    ),
  );
  assert.equal(updated.revision, 2);
  assert.equal(updated.teamId, ownTeam.id);
  assert.deepEqual(updated.lifecycle, lifecycle);
  assert.deepEqual(updated.carouselGroups, saved.carouselGroups);
  assert.deepEqual(updated.organizationOverrides, saved.organizationOverrides);
  assert.deepEqual(updated.messages, saved.messages);
  assert.equal(
    (await asOwner(() => event.PUT(req('PUT', saved), context(saved.id))))
      .status,
    409,
  );
  assert.equal(
    (await asForeign(() => event.PUT(req('PUT', updated), context(saved.id))))
      .status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        event.PUT(
          req('PUT', { ...updated, campaignId: foreignOrg }),
          context(saved.id),
        ),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        event.PUT(
          req('PUT', { ...updated, campaignId: null }),
          context(saved.id),
        ),
      )
    ).status,
    400,
  );
  const active = await json(
    await asOwner(() =>
      event.PUT(
        req('PUT', {
          ...updated,
          lifecycle: { ...lifecycle, settlement: 'active' },
          archived: true,
        }),
        context(saved.id),
      ),
    ),
  );
  const activeIndex = await json(await asOwner(() => workspace.GET(get())));
  assert.equal(activeIndex.designs[0].settled, 0);
  assert.equal(activeIndex.designs[0].archived, 1);
  const moved = await json(
    await asOwner(() =>
      event.PUT(
        req('PUT', { ...active, campaignId: secondOrg, teamId: null }),
        context(saved.id),
      ),
    ),
  );
  assert.equal(moved.teamId, null);
  assert.equal(
    (
      await pg.query(
        'SELECT payload::text FROM revisions WHERE campaign_id=$1 AND revision=1',
        [saved.id],
      )
    ).rows[0].payload,
    snapshot,
  );
  assert.equal(
    (
      await pg.query(
        'SELECT count(*)::integer AS n FROM revisions WHERE campaign_id=$1',
        [saved.id],
      )
    ).rows[0].n,
    4,
  );
});

test('event brand overrides cannot reference foreign private assets', async (t) => {
  const { pg } = await setup(t);
  const key = 'eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee';
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,state) VALUES($1,'team','ready')",
    [key],
  );
  state.files.set(key, { customMetadata: { ownerId: 'team' } });
  const invalid = draft({
    organizationOverrides: {
      brandKit: {
        secondaryColors: [],
        sponsorLogos: [],
        logo: { name: 'Foreign', url: '/api/assets/' + key },
      },
    },
  });
  assert.equal(
    (await asOwner(() => events.POST(req('POST', invalid)))).status,
    404,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM campaigns')).rows[0].n,
    0,
  );
});

test('organization deletion retains generation guards and atomically cascades its new private records', async (t) => {
  const { pg } = await setup(t);
  const ownTeam = await makeTeam();
  await json(
    await asOwner(() => pins.POST(req('POST', pinInput(ownTeam.id)))),
    201,
  );
  await json(
    await asOwner(() =>
      defaults.PUT(
        req('PUT', {
          organizationId: orgId,
          connectedAccountIds: [],
          revision: 0,
        }),
      ),
    ),
  );
  const saved = await makeEvent({ teamId: ownTeam.id });
  assert.equal(
    (
      await asOwner(() =>
        organizations.PUT(
          req('PUT', { name: 'First', archived: true, revision: 1 }),
          context(orgId),
        ),
      )
    ).status,
    409,
  );
  await pg.query(
    `INSERT INTO generation_jobs(id,request_id,owner_id,design_id,origin,request_payload,source_payload)
    VALUES('job','request','owner',$1,'https://studio.example','{}','{}')`,
    [saved.id],
  );
  assert.equal(
    (
      await asOwner(() =>
        organizations.DELETE(req('DELETE', { revision: 1 }), context(orgId)),
      )
    ).status,
    409,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_teams')).rows[0]
      .n,
    1,
  );
  await pg.exec("UPDATE generation_jobs SET consumed_at=now() WHERE id='job'");
  await json(
    await asOwner(() =>
      organizations.DELETE(req('DELETE', { revision: 1 }), context(orgId)),
    ),
  );
  for (const table of [
    'event_teams',
    'saved_pins',
    'organization_defaults',
    'campaigns',
    'revisions',
  ])
    assert.equal(
      (await pg.query(`SELECT count(*)::integer AS n FROM ${table}`)).rows[0].n,
      0,
      table,
    );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM campaign_groups'))
      .rows[0].n,
    3,
  );
});
