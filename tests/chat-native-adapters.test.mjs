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
const { addCanvas, canvasesFor } = await import('../lib/canvases.ts');
const { imageDocument } = await import('../lib/image-design.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const { api } = await import('../lib/client.ts');
const { executeWorkspaceCommand } =
  await import('../lib/workspace-agent-adapter.ts');
const { executeLibraryCommand } =
  await import('../lib/library-agent-adapter.ts');
const { executePosterCommand } = await import('../lib/poster-agent-adapter.ts');
const { campaignSchema } = await import('../lib/validation.ts');
const routes = {
  '/api/workspace': await import('../app/api/workspace/route.ts'),
  '/api/campaign-groups': await import('../app/api/campaign-groups/route.ts'),
  '/api/campaign-groups/:id':
    await import('../app/api/campaign-groups/[id]/route.ts'),
  '/api/teams': await import('../app/api/teams/route.ts'),
  '/api/teams/:id': await import('../app/api/teams/[id]/route.ts'),
  '/api/saved-pins': await import('../app/api/saved-pins/route.ts'),
  '/api/saved-pins/:id': await import('../app/api/saved-pins/[id]/route.ts'),
  '/api/organization-defaults':
    await import('../app/api/organization-defaults/route.ts'),
  '/api/designs': await import('../app/api/designs/route.ts'),
  '/api/designs/:id': await import('../app/api/designs/[id]/route.ts'),
};
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const org = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const foreign = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  state.env = { SOCIAL_PROVIDER: 'zernio', ZERNIO_API_KEY: 'fixture' };
  const account = {
    id: 'zernio:222222222222222222222222',
    provider: 'zernio',
    profileId: '222222222222222222222222',
    groupId: '111111111111111111111111',
    name: 'Owned TikTok',
    connectionName: 'Owned TikTok',
    platform: 'tiktok',
    status: 'active',
    placementId: null,
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Library','2026-10-03'),($2,'team','Foreign','2026-10-03')",
    [org, foreign],
  );
  await pg.query(
    "INSERT INTO social_groups(id,owner_id,provider_id,provider) VALUES('native-test','owner',$1,'zernio')",
    [account.groupId],
  );
  await pg.query(
    "INSERT INTO social_accounts(id,owner_id,group_id,payload) VALUES($1,'owner',$2,$3)",
    [account.id, account.groupId, JSON.stringify(account)],
  );
  const calls = [];
  const controls = [];
  const nativeFetch = globalThis.fetch;
  let event;
  let active = true;
  let fetchHook;
  const library = {
    supported: true,
    tracks: [
      {
        id: '100',
        name: 'Campus night',
        artist: 'Fixture artist',
        duration: 90,
        preview: true,
        excerpt: { id: '101', duration: 15, preview: true },
      },
    ],
    favorites: ['999'],
  };
  globalThis.fetch = async (url, init = {}) => {
    assert.equal(typeof url, 'string');
    assert.ok(
      url.startsWith('/api/'),
      'Never send a provider/network request from these fixtures',
    );
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    const override = await fetchHook?.({ url, method, body });
    if (override) return override;
    const parsed = new URL(url, 'https://studio.example');
    if (parsed.pathname === '/api/accounts')
      return Response.json({
        accounts: [account],
        configured: true,
        publishing: true,
        sandbox: true,
      });
    if (parsed.pathname === '/api/social/audio') {
      if (method === 'GET') return Response.json(library);
      library.favorites = body.favorite
        ? [...new Set([...library.favorites, body.id])]
        : library.favorites.filter((id) => id !== body.id);
      return Response.json({ id: body.id, favorite: body.favorite });
    }
    const path = parsed.pathname;
    const route = routes[path] ?? routes[path.replace(/\/[^/]+$/, '/:id')];
    assert.ok(route?.[method], `Unknown native route ${method} ${path}`);
    const request = new Request(parsed, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://studio.example',
      },
    });
    return runAsUser(owner, () =>
      route[method](request, {
        params: Promise.resolve({ id: path.split('/').at(-1) }),
      }),
    );
  };
  t.after(async () => {
    globalThis.fetch = nativeFetch;
    state.db = null;
    state.env = {};
    await pg.close();
  });
  event = await api('/api/designs', {
    method: 'POST',
    body: JSON.stringify({
      ...blankCampaign('Workshop', org),
      composerDraft: 'Create a workshop',
      messages: [{ id: 'turn', role: 'user', text: 'Manage this event' }],
    }),
  });
  const history = [],
    future = [];
  const context = {
    cache: new ReadCache(),
    getCampaign: () => event,
    assertActive: () => {
      if (!active) throw Error('Authenticated session changed');
    },
    change: (fn, checkpoint = true) => {
      if (checkpoint) {
        history.push(structuredClone(event));
        future.length = 0;
      }
      event = fn(event);
    },
    save: async () => {
      event = await api('/api/designs/' + event.id, {
        method: 'PUT',
        body: JSON.stringify(event),
      });
      return event;
    },
    refreshWorkspace: () => {},
    openAccountControls: () => controls.push('opened'),
    undo: () => {
      future.push(structuredClone(event));
      event = { ...history.pop(), id: event.id, revision: event.revision };
    },
    redo: () => {
      history.push(structuredClone(event));
      event = { ...future.pop(), id: event.id, revision: event.revision };
    },
    get canUndo() {
      return history.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    busy: false,
  };
  const command = (tool, args) => ({
    tool,
    args,
    operationId: crypto.randomUUID(),
    eventId: event.id,
    revision: event.revision,
    userMessageId: 'turn',
    requiresConfirmation: true,
  });
  const execute = (
    cmd,
    confirmed = false,
    signal = new AbortController().signal,
  ) =>
    (cmd.tool.includes('workspace')
      ? executeWorkspaceCommand
      : cmd.tool.includes('library')
        ? executeLibraryCommand
        : executePosterCommand)(cmd, { confirmed, signal }, context);
  const run = async (tool, args) => {
    const cmd = command(tool, args);
    const preview = await execute(cmd);
    const result =
      preview.status === 'needs_confirmation'
        ? await execute(cmd, true)
        : preview;
    assert.equal(result.status, 'completed', result.summary);
    return result;
  };
  return {
    pg,
    account,
    library,
    calls,
    controls,
    context,
    command,
    execute,
    run,
    event: () => event,
    setEvent: (value) => (event = value),
    setActive: (value) => (active = value),
    hook: (fn) => (fetchHook = fn),
    writes: () => calls.filter((call) => call.method !== 'GET'),
  };
}

test('workspace adapters execute actual owned native routes and preserve revision/override semantics', async (t) => {
  const f = await setup(t);
  const read = (args) => f.execute(f.command('read_workspace', args));
  assert.deepEqual(
    (await read({ section: 'organizations' })).data.rows.map((row) => row.id),
    [org],
  );
  const created = await f.run('manage_workspace', {
    action: 'create_organization',
    name: 'New organization',
  });
  assert.ok(created.data.id);
  assert.equal(f.event().campaignId, org);
  await f.run('manage_workspace', {
    action: 'rename_organization',
    targetId: created.data.id,
    name: 'Renamed',
  });
  const team = await f.run('manage_workspace', {
    action: 'create_team',
    organizationId: org,
    name: 'Calgary',
  });
  await f.run('manage_workspace', {
    action: 'rename_team',
    targetId: team.data.id,
    name: 'Edmonton',
  });
  await f.run('manage_workspace', {
    action: 'assign_event',
    assignment: { organizationId: org, teamId: team.data.id },
  });
  assert.equal(f.event().teamId, team.data.id);
  const foreignAssignment = await f.execute(
    f.command('manage_workspace', {
      action: 'assign_event',
      assignment: { organizationId: created.data.id, teamId: team.data.id },
    }),
  );
  assert.equal(foreignAssignment.status, 'failed');
  await f.run('manage_workspace', {
    action: 'assign_event',
    assignment: { organizationId: created.data.id, teamId: null },
  });
  assert.equal(f.event().teamId, null);
  await f.run('manage_workspace', {
    action: 'organization_accounts',
    targetId: created.data.id,
    accounts: { mode: 'set', accountIds: [f.account.id] },
  });
  const defaults = await read({
    section: 'defaults',
    organizationId: created.data.id,
  });
  assert.equal(defaults.data.accountDefaults.configured, true);
  assert.deepEqual(defaults.data.accountDefaults.accountIds, [f.account.id]);
  await f.run('manage_workspace', {
    action: 'event_accounts',
    accounts: { mode: 'clear' },
  });
  assert.deepEqual(f.event().organizationOverrides.connectedAccountIds, []);
  await f.run('manage_workspace', {
    action: 'event_accounts',
    accounts: { mode: 'inherit' },
  });
  assert.equal(f.event().organizationOverrides.connectedAccountIds, undefined);
  await f.run('manage_workspace', {
    action: 'organization_branding',
    targetId: created.data.id,
    branding: {
      mode: 'set',
      brief: 'Use the exact workshop name',
      primaryColor: '#ff4500',
    },
  });
  await f.run('manage_workspace', {
    action: 'event_branding',
    branding: { mode: 'clear' },
  });
  assert.equal(f.event().organizationOverrides.brandBrief, '');
  assert.deepEqual(f.event().organizationOverrides.brandKit, {
    secondaryColors: [],
    sponsorLogos: [],
  });
  await f.run('manage_workspace', {
    action: 'event_branding',
    branding: { mode: 'inherit' },
  });
  assert.equal(f.event().organizationOverrides.brandKit, undefined);
  await f.run('manage_workspace', {
    action: 'event_branding',
    branding: { mode: 'set', sourceOrganizationId: created.data.id },
  });
  assert.equal(
    f.event().organizationOverrides.brandKit.primaryColor,
    '#FF4500',
  );
  const badAsset = await f.execute(
    f.command('manage_workspace', {
      action: 'event_branding',
      branding: { mode: 'set', logoAssetId: foreign },
    }),
  );
  assert.equal(badAsset.status, 'failed');
  await f.run('manage_workspace', { action: 'connect_account' });
  assert.deepEqual(f.controls, ['opened']);
  assert.ok(!f.calls.some((call) => /oauth/.test(call.url)));
  await f.run('manage_workspace', { action: 'archive_event' });
  assert.equal(f.event().archived, true);
  await f.run('manage_workspace', { action: 'restore_event' });
  assert.equal(f.event().archived, false);
  assert.equal(campaignSchema.safeParse(f.event()).success, true);
});

test('native confirmation rejects wrong owners, revisions, changed commands, account switches and duplicate/ambiguous creates', async (t) => {
  const f = await setup(t);
  const result = await f.execute(
    f.command('manage_workspace', {
      action: 'rename_organization',
      targetId: foreign,
      name: 'Attack',
    }),
  );
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /not found/i);
  const cmd = f.command('manage_workspace', { action: 'archive_event' });
  const writesBefore = f.writes().length;
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(f.writes().length, writesBefore);
  assert.equal(
    (
      await f.execute(
        { ...cmd, args: { action: 'archive_event', targetId: foreign } },
        true,
      )
    ).status,
    'failed',
  );
  await f.pg.query(
    "UPDATE campaigns SET revision=revision+1, payload=jsonb_set(payload, '{revision}', to_jsonb(revision+1)) WHERE id=$1",
    [f.event().id],
  );
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal(f.writes().length, writesBefore);
  const next = f.command('manage_workspace', { action: 'archive_event' });
  assert.equal((await f.execute(next)).status, 'needs_confirmation');
  f.setEvent({ ...f.event(), revision: f.event().revision + 1 });
  assert.equal((await f.execute(next, true)).status, 'failed');
  f.setEvent({ ...f.event(), revision: f.event().revision - 1 });
  f.context.cache.clear();
  assert.equal((await f.execute(next, true)).status, 'failed');
  f.setActive(false);
  assert.equal(
    (await f.execute(f.command('read_workspace', { section: 'organizations' })))
      .status,
    'failed',
  );
  f.setActive(true);
  const create = f.command('manage_workspace', {
    action: 'create_organization',
    name: 'Once',
  });
  const both = await Promise.all([f.execute(create), f.execute(create)]);
  assert.equal(
    both.filter((result) => result.status === 'completed').length,
    1,
  );
  assert.equal(
    f.calls.filter(
      (call) => call.method === 'POST' && call.body?.name === 'Once',
    ).length,
    1,
  );
  assert.equal((await f.execute(create, true)).status, 'completed');
  const lost = f.command('manage_workspace', {
    action: 'create_organization',
    name: 'Lost response',
  });
  f.hook(({ method, body }) => {
    if (method === 'POST' && body?.name === 'Lost response')
      throw Error('Lost response');
  });
  assert.equal((await f.execute(lost, true)).status, 'failed');
  assert.equal((await f.execute(lost, true)).status, 'failed');
  assert.equal(
    f.calls.filter((call) => call.body?.name === 'Lost response').length,
    1,
  );
});

test('precise-place tools integrate native search, 5 km validation, team moves, stale review and deletion', async (t) => {
  const f = await setup(t);
  const previousWindow = globalThis.window;
  globalThis.window = {
    setTimeout: globalThis.setTimeout,
    google: {
      maps: {
        importLibrary: async (name) => {
          assert.equal(name, 'places');
          return {
            Place: {
              searchByText: async (input) => {
                assert.equal(input.maxResultCount, 5);
                return {
                  places: [
                    {
                      id: 'real-place-fixture',
                      displayName: 'Campus',
                      formattedAddress: 'Campus building',
                      location: { lat: 53.52, lng: -113.52 },
                    },
                  ],
                };
              },
            },
          };
        },
      },
    },
  };
  t.after(() => (globalThis.window = previousWindow));
  const found = await f.execute(
    f.command('read_library', {
      section: 'search_places',
      query: 'Campus building',
    }),
  );
  assert.equal(found.status, 'completed', found.summary);
  const sourceId = found.data.places[0].sourceId;
  const place = {
    organizationId: org,
    teamId: null,
    label: 'Entrance',
    sourceId,
    point: { lat: 53.521, lng: -113.521 },
  };
  assert.equal(
    (
      await f.execute(
        f.command('manage_library', {
          action: 'save_place',
          place: { ...place, point: { lat: 30, lng: 31 } },
        }),
      )
    ).status,
    'failed',
  );
  const saved = await f.run('manage_library', { action: 'save_place', place });
  assert.equal(saved.data.address.placeId, 'real-place-fixture');
  assert.equal(saved.data.lat, 53.521);
  const reuse = await f.execute(
    f.command('manage_library', {
      action: 'reuse_place',
      targetId: saved.data.id,
    }),
  );
  assert.equal(reuse.status, 'completed');
  assert.equal(reuse.data.revision, 1);
  assert.ok(!('ownerId' in reuse.data));
  const team = await f.run('manage_workspace', {
    action: 'create_team',
    organizationId: org,
    name: 'Places team',
  });
  await f.run('manage_library', {
    action: 'update_place',
    targetId: saved.data.id,
    place: {
      organizationId: org,
      teamId: team.data.id,
      label: 'Team entrance',
    },
  });
  const list = await f.execute(
    f.command('read_library', {
      section: 'places',
      organizationId: org,
      teamId: team.data.id,
    }),
  );
  assert.equal(list.data.rows[0].teamId, team.data.id);
  assert.equal(list.data.rows[0].lat, 53.521);
  const stale = f.command('manage_library', {
    action: 'delete_place',
    targetId: saved.data.id,
  });
  await f.execute(stale);
  await f.pg.query('UPDATE saved_pins SET revision=revision+1 WHERE id=$1', [
    saved.data.id,
  ]);
  assert.equal((await f.execute(stale, true)).status, 'failed');
  await f.run('manage_library', {
    action: 'update_place',
    targetId: saved.data.id,
    place: {
      organizationId: org,
      teamId: null,
      label: 'Organization entrance',
    },
  });
  await f.run('manage_library', {
    action: 'delete_place',
    targetId: saved.data.id,
  });
  assert.equal(
    (
      await f.execute(
        f.command('manage_library', {
          action: 'reuse_place',
          targetId: saved.data.id,
        }),
      )
    ).status,
    'failed',
  );
  assert.equal(
    (
      await f.execute(
        f.command('manage_library', {
          action: 'save_place',
          place: { ...place, organizationId: foreign },
        }),
      )
    ).status,
    'failed',
  );
});

test('audio discovery and options use current eligible native IDs and keep unavailable favorites removable', async (t) => {
  const f = await setup(t);
  const read = await f.execute(
    f.command('read_library', {
      section: 'audio',
      accountId: f.account.id,
      favoritesOnly: true,
    }),
  );
  assert.equal(read.data.rows[0].id, '999');
  assert.equal(read.data.rows[0].available, false);
  await f.run('manage_library', {
    action: 'favorite_audio',
    audio: { accountId: f.account.id, soundId: '999', favorite: false },
  });
  await f.run('manage_library', {
    action: 'favorite_audio',
    audio: { accountId: f.account.id, soundId: '101', favorite: true },
  });
  assert.ok(f.library.favorites.includes('101'));
  assert.equal(
    (
      await f.execute(
        f.command('manage_library', {
          action: 'favorite_audio',
          audio: { accountId: f.account.id, soundId: '555', favorite: true },
        }),
      )
    ).status,
    'failed',
  );
  assert.equal(
    (
      await f.execute(
        f.command('read_library', { section: 'audio', accountId: 'foreign' }),
      )
    ).status,
    'failed',
  );
  f.setEvent({
    ...f.event(),
    destinations: [
      {
        id: 'photo-destination',
        accountId: f.account.id,
        platform: 'tiktok',
        placement: 'post',
        format: 'portrait',
        name: 'TikTok',
        caption: 'Workshop',
        canvasIds: ['main'],
        options: {
          postType: 'post',
          commercialContentType: 'none',
          contentPreviewConfirmed: true,
          expressConsentGiven: true,
        },
      },
    ],
  });
  const selection = {
    action: 'set_audio',
    audio: {
      accountId: f.account.id,
      destinationId: 'photo-destination',
      mode: 'sound',
      soundId: '100',
    },
  };
  await f.run('manage_library', selection);
  assert.equal(f.event().destinations[0].options.musicSoundId, '100');
  assert.equal(
    f.event().destinations[0].options.contentPreviewConfirmed,
    false,
  );
  assert.equal(f.event().destinations[0].options.expressConsentGiven, false);
  await f.run('manage_library', {
    action: 'set_audio',
    audio: {
      accountId: f.account.id,
      destinationId: 'photo-destination',
      mode: 'automatic',
    },
  });
  assert.equal(f.event().destinations[0].options.autoAddMusic, true);
  assert.equal(f.event().destinations[0].options.musicSoundId, undefined);
  let audioReads = 0;
  f.hook(({ url, method }) => {
    if (
      method === 'GET' &&
      url.startsWith('/api/social/audio?') &&
      ++audioReads === 2
    )
      f.library.tracks = [];
  });
  const stale = f.command('manage_library', selection);
  assert.equal((await f.execute(stale)).status, 'failed');
  assert.ok(
    !f.calls.some((call) => /publish|generate|captions/.test(call.url)),
  );
});

test('poster native operations preserve the conversation, precise IDs and existing history boundaries', async (t) => {
  const f = await setup(t);
  const before = {
    ...f.event(),
    document: imageDocument('data:image/png;base64,aGVsbG8=', 'portrait'),
  };
  f.setEvent(addCanvas(before, 'main', 'square', true, 'second'));
  const posters = (action, canvasIds = [], extra = {}) => ({
    action,
    canvasIds,
    name: null,
    groupId: null,
    ...extra,
  });
  await f.run('manage_posters', posters('select', ['main']));
  assert.equal(f.event().activeCanvasId, 'main');
  await f.run(
    'manage_posters',
    posters('group', ['second', 'main'], { name: 'Exact order' }),
  );
  await f.run('manage_posters', posters('delete', ['main']));
  assert.deepEqual(
    canvasesFor(f.event()).map((p) => p.id),
    ['second'],
  );
  assert.deepEqual(f.event().carouselGroups, []);
  await f.run('manage_posters', posters('undo'));
  assert.equal(canvasesFor(f.event()).length, 2);
  assert.equal(f.event().messages.at(-1).id, 'turn');
  await f.run('manage_posters', posters('redo'));
  assert.equal(canvasesFor(f.event()).length, 1);
  assert.equal(f.event().messages.at(-1).id, 'turn');
  assert.equal(
    (
      await f.execute(
        f.command('manage_posters', posters('delete', ['second'])),
      )
    ).status,
    'failed',
  );
  assert.equal(
    (
      await f.execute(
        f.command('manage_posters', posters('select', ['foreign'])),
      )
    ).status,
    'failed',
  );
  assert.equal(
    (
      await f.execute(
        f.command(
          'manage_posters',
          posters('select', ['second'], { downloadFormat: 'svg' }),
        ),
      )
    ).status,
    'failed',
  );
});

test('downloads invoke actual native SVG/PNG/YouTube JPEG helpers once and report only browser-started downloads', async (t) => {
  const f = await setup(t);
  f.setEvent({
    ...f.event(),
    document: imageDocument('data:image/png;base64,aGVsbG8=', 'portrait'),
  });
  const previous = { document: globalThis.document, Image: globalThis.Image };
  const anchors = [],
    surfaces = [],
    blobs = new Map();
  const create = URL.createObjectURL.bind(URL);
  t.mock.method(URL, 'createObjectURL', (blob) => {
    const url = create(blob);
    blobs.set(url, blob);
    return url;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.Image = class {
    complete = true;
    naturalWidth = 1080;
    naturalHeight = 1350;
    set src(value) {
      this.value = value;
      queueMicrotask(() => this.onload?.());
    }
  };
  const fakeDocument = {
    createElement(tag) {
      if (tag === 'a') {
        const anchor = {
          click() {
            anchors.push({ href: this.href, name: this.download });
          },
        };
        return anchor;
      }
      assert.equal(tag, 'canvas');
      const surface = {
        width: 0,
        height: 0,
        draws: [],
        getContext() {
          return {
            fillRect() {},
            drawImage(...args) {
              surface.draws.push(args);
            },
            measureText() {
              return {
                width: 1,
                actualBoundingBoxLeft: 0,
                actualBoundingBoxRight: 1,
                actualBoundingBoxAscent: 1,
                actualBoundingBoxDescent: 0,
              };
            },
          };
        },
        toBlob(done, type) {
          done(
            new Blob(
              [JSON.stringify({ width: this.width, height: this.height })],
              { type },
            ),
          );
        },
      };
      surfaces.push(surface);
      return surface;
    },
  };
  globalThis.document = fakeDocument;
  t.after(() => Object.assign(globalThis, previous));
  const writes = f.writes().length;
  for (const format of ['svg', 'png', 'youtube_jpeg']) {
    const cmd = f.command('manage_posters', {
      action: 'download',
      canvasIds: ['main'],
      name: null,
      groupId: null,
      downloadFormat: format,
    });
    const output = await f.execute(cmd);
    assert.equal(output.status, 'completed', output.summary);
    assert.match(output.summary, /download started/);
    assert.match(output.summary, /not verified/);
    const count = anchors.length;
    assert.equal((await f.execute(cmd)).status, 'completed');
    assert.equal(anchors.length, count);
  }
  assert.deepEqual(
    anchors.map((anchor) => anchor.name.split('.').at(-1)),
    ['svg', 'png', 'jpg'],
  );
  const svg = await blobs.get(anchors[0].href).text();
  assert.match(svg, /<svg/);
  assert.match(svg, /data:image\/png;base64,aGVsbG8=/);
  assert.equal(blobs.get(anchors[1].href).type, 'image/png');
  assert.equal(blobs.get(anchors[2].href).type, 'image/jpeg');
  assert.ok(
    surfaces.some(
      (surface) => surface.width === 1280 && surface.height === 720,
    ),
  );
  assert.equal(f.writes().length, writes);
});

test('audio preview uses the owned native proxy, starts honestly and stops on cancellation', async (t) => {
  const f = await setup(t);
  const previous = globalThis.Audio;
  const sounds = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.Audio = class {
    constructor(src) {
      this.src = src;
      sounds.push(this);
    }
    addEventListener() {}
    removeAttribute() {
      this.removed = true;
    }
    pause() {
      this.paused = true;
    }
    async play() {
      this.played = true;
    }
  };
  t.after(() => (globalThis.Audio = previous));
  const controller = new AbortController();
  const output = await f.execute(
    f.command('manage_library', {
      action: 'preview_audio',
      audio: { accountId: f.account.id, soundId: '100' },
    }),
    false,
    controller.signal,
  );
  assert.equal(output.status, 'completed', output.summary);
  assert.match(output.summary, /playback started/);
  assert.match(
    sounds[0].src,
    /^\/api\/social\/audio\?account=zernio%3A222222222222222222222222&preview=100$/,
  );
  assert.equal(sounds[0].played, true);
  controller.abort();
  assert.equal(sounds[0].paused, true);
  assert.equal(sounds[0].removed, true);
});

test('workspace read pagination keeps large branding/default sets bounded without exposing asset URLs or losing IDs', async (t) => {
  const f = await setup(t);
  const kit = {
    secondaryColors: Array.from({ length: 30 }, () => '#FF4500'),
    sponsorLogos: Array.from({ length: 40 }, (_, i) => ({
      url: '/api/assets/' + crypto.randomUUID(),
      name: String(i) + 'x'.repeat(198),
    })),
    logoVariants: Array.from({ length: 12 }, (_, i) => ({
      url: '/api/assets/' + crypto.randomUUID(),
      name: 'Variant ' + i,
      usage: 'u'.repeat(300),
    })),
  };
  await f.pg.query(
    'UPDATE campaign_groups SET brand_kit=$1,brand_brief=$2 WHERE id=$3',
    [JSON.stringify(kit), 'b'.repeat(3000), org],
  );
  f.setEvent({
    ...f.event(),
    organizationOverrides: { brandKit: kit, brandBrief: 'e'.repeat(3000) },
  });
  const first = await f.execute(
    f.command('read_workspace', { section: 'branding', organizationId: org }),
  );
  assert.equal(first.status, 'completed', first.summary);
  assert.ok(JSON.stringify(first).length <= 16000);
  assert.doesNotMatch(JSON.stringify(first), /\/api\/assets\//);
  assert.equal(first.data.organization.branding.kit.assets.nextOffset, 5);
  const next = await f.execute(
    f.command('read_workspace', {
      section: 'branding',
      organizationId: org,
      offset: 5,
    }),
  );
  assert.equal(
    next.data.organization.branding.kit.assets.rows[0].id,
    kit.logoVariants[5].url.split('/').at(-1),
  );
  const ids = Array.from({ length: 50 }, (_, i) => String(i) + 'a'.repeat(297));
  await f.pg.query(
    "INSERT INTO organization_defaults(organization_id,owner_id,connected_account_ids,updated_at) VALUES($1,'owner',$2,'2026-10-03')",
    [org, JSON.stringify(ids)],
  );
  f.context.cache.invalidatePrefix('/api/organization-defaults');
  f.setEvent({
    ...f.event(),
    organizationOverrides: {
      ...f.event().organizationOverrides,
      connectedAccountIds: ids,
    },
  });
  const accounts = await f.execute(
    f.command('read_workspace', {
      section: 'defaults',
      organizationId: org,
      offset: 10,
    }),
  );
  assert.equal(accounts.status, 'completed', accounts.summary);
  assert.deepEqual(accounts.data.accountDefaults.accountIds, ids.slice(10, 20));
  assert.equal(accounts.data.accountDefaults.nextOffset, 20);
  assert.ok(JSON.stringify(accounts).length <= 16000);
});
