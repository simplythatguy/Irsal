import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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
const { canvasesFor } = await import('../lib/canvases.ts');
const { imageDocument } = await import('../lib/image-design.ts');
const { reconcileEventContent } = await import('../lib/event-content.ts');
const { designTranscript } = await import('../lib/workspace.ts');
const { studioFixture } =
  await import('./fixtures/studio-generation-harness.mjs');
const events = await import('../app/api/campaigns/route.ts');
const event = await import('../app/api/campaigns/[id]/route.ts');
const conversation = await import('../app/api/designs/[id]/messages/route.ts');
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
const orgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const foreignOrg = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const context = (id) => ({ params: Promise.resolve({ id }) });
const asOwner = (action) => runAsUser(owner, action);
const asForeign = (action) => runAsUser(foreign, action);
const request = (method, body, origin = 'https://studio.example') =>
  new Request('https://studio.example/api/fixture', {
    method,
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    headers: { 'Content-Type': 'application/json', Origin: origin },
  });
const get = (id, query = '') =>
  new Request(
    'https://studio.example/api/designs/' +
      id +
      '/messages' +
      (query ? '?' + query : ''),
  );
const message = (i, extra = {}) => ({
  id: 'message-' + i,
  role: i % 2 ? 'user' : 'assistant',
  text: 'Turn ' + i,
  ...extra,
});
const messages = (start, end, extra = {}) =>
  Array.from({ length: end - start + 1 }, (_, index) =>
    message(start + index, extra),
  );
const ids = (page) => page.messages.map((entry) => entry.id);
async function json(response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
const create = (patch = {}) =>
  asOwner(async () =>
    json(
      await events.POST(
        request('POST', {
          ...blankCampaign('Event', orgId),
          composerDraft: 'An actual Event',
          messages: [message(1)],
          ...patch,
        }),
      ),
      201,
    ),
  );
const save = (campaign, patch = {}) =>
  asOwner(async () =>
    json(
      await event.PUT(
        request('PUT', { ...campaign, ...patch }),
        context(campaign.id),
      ),
    ),
  );
const page = (id, query = '') =>
  asOwner(async () =>
    json(await conversation.GET(get(id, query), context(id))),
  );
const reopen = (id) =>
  asOwner(async () => json(await event.GET(request('GET'), context(id))));
const count = async (pg, table) =>
  (await pg.query('SELECT count(*)::integer AS n FROM ' + table)).rows[0].n;
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('External requests are forbidden in this test.');
  };
  t.after(async () => {
    globalThis.fetch = fetch;
    state.db = null;
    state.files.clear();
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES ($1,'owner','Organization','2026-10-03'),($2,'team','Foreign','2026-10-03')",
    [orgId, foreignOrg],
  );
  return { pg, db };
}

async function completedPosterFixture(pg, campaign, completedJob) {
  if (!completedJob) {
    const assetKey = crypto.randomUUID();
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,state) VALUES ($1,'owner','ready')",
      [assetKey],
    );
    state.files.set(assetKey, { customMetadata: { ownerId: owner.id } });
    completedJob = {
      id: crypto.randomUUID(),
      designId: campaign.id,
      status: 'succeeded',
      source: structuredClone(campaign),
      operation: { kind: 'design', targetCanvasId: 'main' },
      format: 'portrait',
      brief: campaign.composerDraft,
      comments: [],
      assets: [],
      totalMs: 1500,
      createdAt: '2036-10-24T18:00:00.000Z',
      result: {
        document: imageDocument('/api/assets/' + assetKey, 'portrait'),
        event: campaign.event,
        message: 'Your poster is ready.',
        timings: { prompt_ms: 100, image_ms: 1200, server_total_ms: 1450 },
      },
    };
  }
  const f = studioFixture(campaign, { completeJobs: true });
  const stages = [],
    acknowledgements = [];
  f.scope.designTranscript = designTranscript;
  f.scope.reconcileEventContent = reconcileEventContent;
  f.scope.claimGenerationJob = async (id) => {
    assert.equal(id, completedJob.id);
    return { token: 'fixture-claim' };
  };
  f.scope.save = async () => {
    stages.push('saving');
    const persisted = await save(f.current());
    f.scope.change(persisted);
    stages.push('saved');
    return persisted;
  };
  f.scope.acknowledgeGenerationJob = async (id, token) => {
    stages.push('acknowledged');
    acknowledgements.push({
      id,
      token,
      campaign: await reopen(campaign.id),
      history: await page(campaign.id),
    });
  };
  f.scope.announceStudio = () => {};
  return { f, job: completedJob, stages, acknowledgements };
}

test('a blank Event saves its first completed job and reopens the implicit main poster inline before acknowledgement', async (t) => {
  const { pg } = await setup(t);
  const blank = blankCampaign('First poster', orgId);
  assert.equal(blank.canvases, undefined);
  assert.equal(blank.document.layers.length, 0);
  const campaign = await create({
    ...blank,
    composerDraft: 'Create our first poster.',
    messages: [message(1, { text: 'Create our first poster.' })],
  });
  assert.equal(campaign.canvases, undefined);
  const { f, job, stages, acknowledgements } = await completedPosterFixture(
    pg,
    campaign,
  );
  assert.equal(await f.settleGenerationJob(job), true);
  assert.deepEqual(stages, ['saving', 'saved', 'acknowledged']);
  assert.equal(acknowledgements.length, 1);
  const receipt = acknowledgements[0];
  assert.equal(receipt.id, job.id);
  assert.equal(receipt.token, 'fixture-claim');
  const reopened = receipt.campaign;
  assert.equal(reopened.revision, 2);
  assert.equal(reopened.canvases, undefined);
  assert.equal(f.current().canvases, undefined);
  assert.deepEqual(reopened.document, job.result.document);
  assert.equal(reopened.document.renderMode, 'image');
  assert.equal(reopened.generation.jobId, job.id);
  assert.deepEqual(reopened.generation.timings, {
    ...job.result.timings,
    total_ms: job.totalMs,
  });
  assert.equal(reopened.composerDraft, '');
  const inline = receipt.history.messages.at(-1);
  assert.equal(inline.role, 'assistant');
  assert.equal(inline.text, job.result.message);
  assert.deepEqual(inline.canvasIds, ['main']);
  assert.deepEqual(reopened.messages.at(-1).canvasIds, ['main']);
  assert.deepEqual(
    canvasesFor(reopened).find((canvas) => canvas.id === inline.canvasIds[0])
      .document,
    job.result.document,
  );
  assert.equal(await count(pg, 'revisions'), 2);
  assert.equal(await count(pg, 'event_conversation_messages'), 2);
});

test('a first poster saves to the same event after newer event setup and is reopened before acknowledgement', async (t) => {
  const { pg } = await setup(t);
  const campaign = await create({
    ...blankCampaign('Untitled event', orgId),
    messages: [message(1, { text: 'Set up our RC car workshop and poster.' })],
  });
  const { job } = await completedPosterFixture(pg, campaign);
  const latest = await save({
    ...campaign,
    name: 'RC Cars & Code',
    event: {
      ...campaign.event,
      title: 'RC Cars & Code',
      date: 'November 1',
      time: '4 PM to 7 PM',
      venue: 'Downtown library in Calgary',
    },
    messages: [...campaign.messages, message(2, { text: 'Your event details are saved.' })],
  });
  const { f, stages, acknowledgements } = await completedPosterFixture(pg, latest, job);
  assert.equal(await f.settleGenerationJob(job), true);
  assert.deepEqual(stages, ['saving', 'saved', 'acknowledged']);
  assert.equal(await count(pg, 'campaigns'), 1);
  const receipt = acknowledgements[0];
  assert.equal(receipt.campaign.id, campaign.id);
  assert.equal(receipt.campaign.name, 'RC Cars & Code');
  assert.deepEqual(receipt.campaign.event, latest.event);
  assert.deepEqual(receipt.campaign.document, job.result.document);
  assert.equal(receipt.campaign.generation.jobId, job.id);
  assert.deepEqual(receipt.history.messages.at(-1).canvasIds, ['main']);
  assert.equal(receipt.history.messages.at(-2).text, 'Your event details are saved.');
});

test('a failed native completion save is not acknowledged and the same job recovers after reopening', async (t) => {
  const { pg } = await setup(t);
  const campaign = await create();
  const failed = await completedPosterFixture(pg, campaign);
  failed.f.scope.save = async () => {
    const response = await asOwner(() =>
      event.PUT(
        request('PUT', { ...failed.f.current(), revision: 0 }),
        context(campaign.id),
      ),
    );
    assert.equal(response.status, 409);
    throw Object.assign(new Error((await response.json()).error), {
      status: response.status,
    });
  };
  await assert.rejects(failed.f.settleGenerationJob(failed.job), {
    status: 409,
  });
  assert.deepEqual(failed.acknowledgements, []);
  const reopened = await reopen(campaign.id);
  assert.equal(reopened.revision, 1);
  assert.equal(reopened.document.layers.length, 0);
  assert.equal(reopened.generation, undefined);
  assert.equal((await page(campaign.id)).messages.length, 1);
  const recovered = await completedPosterFixture(pg, reopened, failed.job);
  assert.equal(await recovered.f.settleGenerationJob(failed.job), true);
  assert.deepEqual(recovered.stages, ['saving', 'saved', 'acknowledged']);
  assert.equal(recovered.acknowledgements.length, 1);
  assert.deepEqual(
    recovered.acknowledgements[0].campaign.document,
    failed.job.result.document,
  );
  assert.deepEqual(
    recovered.acknowledgements[0].history.messages.at(-1).canvasIds,
    ['main'],
  );
  assert.equal(await count(pg, 'revisions'), 2);
  assert.equal(await count(pg, 'event_conversation_messages'), 2);
});

test('legacy implicit main history survives missing or empty canvas arrays without admitting foreign references', async (t) => {
  const { pg } = await setup(t);
  const campaign = await create();
  const archived = message(2, { canvasIds: ['main', 'foreign-poster'] });
  const invalid = await asOwner(() =>
    event.PUT(
      request('PUT', { ...campaign, messages: [archived] }),
      context(campaign.id),
    ),
  );
  assert.equal(invalid.status, 400);
  assert.equal((await reopen(campaign.id)).revision, 1);
  await pg.query(
    'INSERT INTO event_conversation_messages(event_id,owner_id,message_id,message) VALUES ($1,$2,$3,$4)',
    [campaign.id, owner.id, archived.id, JSON.stringify(archived)],
  );
  for (const empty of [false, true]) {
    if (empty)
      await pg.query(
        "UPDATE campaigns SET payload=jsonb_set(payload,'{canvases}','[]'::jsonb) WHERE id=$1",
        [campaign.id],
      );
    assert.deepEqual((await page(campaign.id)).messages.at(-1).canvasIds, [
      'main',
    ]);
    assert.deepEqual(
      canvasesFor(await reopen(campaign.id)).map((canvas) => canvas.id),
      ['main'],
    );
  }
});

test('native POST/PUT atomically retain more than 100 messages with immutable chronological pagination', async (t) => {
  const { pg } = await setup(t);
  let campaign = await create({ messages: messages(1, 100) });
  campaign = await save(campaign, { messages: messages(81, 180) });
  campaign = await save(campaign, { messages: messages(161, 260) });
  assert.equal(campaign.messages.length, 100);
  assert.equal(await count(pg, 'event_conversation_messages'), 260);
  assert.equal(await count(pg, 'revisions'), 3);
  let result = await page(campaign.id);
  assert.equal(result.revision, 3);
  assert.equal(result.messages.length, 50);
  assert.deepEqual(
    ids(result),
    messages(211, 260).map((entry) => entry.id),
  );
  assert.ok(result.nextCursor && !/^\d+$/.test(result.nextCursor));
  const all = [...result.messages];
  let rounds = 1;
  while (result.nextCursor) {
    result = await page(
      campaign.id,
      new URLSearchParams({ before: result.nextCursor }).toString(),
    );
    all.unshift(...result.messages);
    assert.ok(++rounds < 10);
  }
  assert.deepEqual(
    all.map((entry) => entry.id),
    messages(1, 260).map((entry) => entry.id),
  );
  assert.equal(new Set(all.map((entry) => entry.id)).size, 260);
  assert.ok(
    all.every(
      (entry, index) =>
        !index || BigInt(entry.position) > BigInt(all[index - 1].position),
    ),
  );
  const response = await asOwner(() =>
    conversation.GET(get(campaign.id), context(campaign.id)),
  );
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('rolling 120k character context does not truncate the durable conversation', async (t) => {
  const { pg } = await setup(t);
  const turns = messages(1, 40, { text: 'x'.repeat(10000) });
  let campaign = await create({ messages: turns.slice(0, 10) });
  for (let start = 10; start < turns.length; start += 10)
    campaign = await save(campaign, {
      messages: turns
        .slice(start, start + 10)
        .reduce((all, turn) => designTranscript(all, turn), campaign.messages),
    });
  assert.equal(campaign.messages.length, 12);
  assert.equal(await count(pg, 'event_conversation_messages'), 40);
  assert.equal((await page(campaign.id)).messages.length, 40);
});

test('replayed IDs are first-write immutable and undo or omitted bounded messages cannot delete history', async (t) => {
  const { pg } = await setup(t);
  let campaign = await create({
    messages: messages(1, 3, {
      source: 'voice',
      createdAt: '2026-10-03T10:00:00Z',
    }),
  });
  const original = await page(campaign.id);
  campaign = await save(campaign);
  assert.equal(await count(pg, 'event_conversation_messages'), 3);
  campaign = await save(campaign, {
    messages: [
      message(1, { text: 'A replay cannot rewrite an old turn' }),
      message(4),
    ],
  });
  assert.equal((await page(campaign.id)).messages[0].text, 'Turn 1');
  assert.equal((await page(campaign.id)).messages[0].source, 'voice');
  campaign = await save(campaign, { messages: [] });
  assert.deepEqual(
    ids(await page(campaign.id)),
    messages(1, 4).map((entry) => entry.id),
  );
  assert.deepEqual(
    (await page(campaign.id)).messages.slice(0, 3),
    original.messages,
  );
  assert.equal(campaign.messages.length, 0);
});

test('pagination stays stable during new saves and rejects malformed or other-Event cursors', async (t) => {
  await setup(t);
  let campaign = await create({ messages: messages(1, 90) });
  const first = await page(campaign.id, 'limit=20');
  const cursor = first.nextCursor;
  const other = await create();
  campaign = await save(campaign, { messages: messages(21, 120) });
  const older = await page(
    campaign.id,
    new URLSearchParams({ before: cursor, limit: '20' }).toString(),
  );
  assert.deepEqual(
    ids(older),
    messages(51, 70).map((entry) => entry.id),
  );
  assert.equal(older.revision, campaign.revision);
  assert.deepEqual(
    ids(
      await page(
        campaign.id,
        new URLSearchParams({ before: cursor, limit: '20' }).toString(),
      ),
    ),
    ids(older),
  );
  for (const query of [
    'before=broken',
    'before=',
    'before=' +
      btoa(JSON.stringify([1, campaign.id, '9223372036854775808'])).replace(
        /=+$/,
        '',
      ),
    'limit=0',
    'limit=101',
    'limit=-1',
    'limit=NaN',
    'limit=1.5',
    'limit=',
  ])
    assert.equal(
      (
        await asOwner(() =>
          conversation.GET(get(campaign.id, query), context(campaign.id)),
        )
      ).status,
      400,
      query,
    );
  assert.equal(
    (
      await asOwner(() =>
        conversation.GET(get(other.id, 'before=' + cursor), context(other.id)),
      )
    ).status,
    400,
  );
});

test('native history and persistence reject unauthenticated, foreign, stale and cross-origin requests', async (t) => {
  const { pg } = await setup(t);
  const initial = await create();
  const current = await save(initial, { messages: messages(1, 2) });
  assert.equal(
    (await conversation.GET(get(current.id), context(current.id))).status,
    401,
  );
  assert.equal(
    (
      await asForeign(() =>
        conversation.GET(get(current.id), context(current.id)),
      )
    ).status,
    404,
  );
  assert.equal(
    (await asOwner(() => conversation.GET(get('missing'), context('missing'))))
      .status,
    404,
  );
  assert.equal(
    (
      await asForeign(() =>
        event.PUT(
          request('PUT', { ...current, messages: [message('foreign')] }),
          context(current.id),
        ),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        event.PUT(
          request('PUT', { ...initial, messages: [message('stale')] }),
          context(initial.id),
        ),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await asOwner(() =>
        event.PUT(
          request(
            'PUT',
            { ...current, messages: [message('cross-origin')] },
            'https://evil.example',
          ),
          context(current.id),
        ),
      )
    ).status,
    403,
  );
  assert.equal(await count(pg, 'event_conversation_messages'), 2);
  assert.equal(await count(pg, 'revisions'), 2);
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [orgId]);
  assert.equal(
    (
      await asOwner(() =>
        event.PUT(
          request('PUT', { ...current, messages: [message('archived')] }),
          context(current.id),
        ),
      )
    ).status,
    400,
  );
  assert.equal(await count(pg, 'event_conversation_messages'), 2);
  // Archived Events still have readable history for their owner.
  assert.equal((await page(current.id)).messages.length, 2);
});

test('history append failures roll back native creates, revisions and campaign updates together', async (t) => {
  const { pg } = await setup(t);
  const campaign = await create();
  await pg.exec(`CREATE FUNCTION fail_conversation_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.message_id='message-fail' THEN RAISE EXCEPTION 'Fixture append failed'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fixture_failure BEFORE INSERT ON event_conversation_messages FOR EACH ROW EXECUTE FUNCTION fail_conversation_fixture();`);
  const failed = await asOwner(() =>
    event.PUT(
      request('PUT', {
        ...campaign,
        name: 'Must not save',
        messages: [message('fail')],
      }),
      context(campaign.id),
    ),
  );
  assert.equal(failed.status, 500);
  const retained = (
    await pg.query('SELECT revision,name FROM campaigns WHERE id=$1', [
      campaign.id,
    ])
  ).rows[0];
  assert.deepEqual(retained, { revision: 1, name: campaign.name });
  assert.equal(await count(pg, 'revisions'), 1);
  assert.equal(await count(pg, 'event_conversation_messages'), 1);
  const failedCreate = await asOwner(() =>
    events.POST(
      request('POST', {
        ...blankCampaign('Fail', orgId),
        composerDraft: 'An actual Event',
        messages: [message('fail')],
      }),
    ),
  );
  assert.equal(failedCreate.status, 500);
  assert.equal(await count(pg, 'campaigns'), 1);
  assert.equal(await count(pg, 'revisions'), 1);
  assert.equal(await count(pg, 'event_conversation_messages'), 1);
});

test('foreign or removed posters and attachments cannot be resolved through old history', async (t) => {
  const { pg } = await setup(t);
  const fixtureCanvas = (id) => ({
    id,
    name: 'Poster',
    format: 'portrait',
    document: blankCampaign().document,
  });
  let campaign = await create({
    canvases: [fixtureCanvas('main')],
    activeCanvasId: 'main',
  });
  const canvasId = campaign.canvases[0].id;
  campaign = await save(campaign, {
    messages: [message(1), message(2, { canvasIds: [canvasId] })],
  });
  const other = await create({
    canvases: [fixtureCanvas('other-canvas')],
    activeCanvasId: 'other-canvas',
  });
  const foreignCanvasId = other.canvases[0].id;
  const invalid = await asOwner(() =>
    event.PUT(
      request('PUT', {
        ...campaign,
        messages: [message(3, { canvasIds: [foreignCanvasId] })],
      }),
      context(campaign.id),
    ),
  );
  assert.equal(invalid.status, 400);
  const ownAsset = crypto.randomUUID(),
    foreignAsset = crypto.randomUUID(),
    missingAsset = crypto.randomUUID();
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,state) VALUES ($1,'owner','ready'),($2,'team','ready')",
    [ownAsset, foreignAsset],
  );
  const archived = message(4, {
    canvasIds: [canvasId, foreignCanvasId],
    attachments: [
      { name: 'Owned', url: '/api/assets/' + ownAsset },
      { name: 'Foreign', url: '/api/assets/' + foreignAsset },
      { name: 'Removed', url: '/api/assets/' + missingAsset },
    ],
  });
  await pg.query(
    'INSERT INTO event_conversation_messages(event_id,owner_id,message_id,message) VALUES ($1,$2,$3,$4)',
    [campaign.id, 'owner', archived.id, JSON.stringify(archived)],
  );
  const found = (await page(campaign.id)).messages.find(
    (entry) => entry.id === archived.id,
  );
  assert.deepEqual(found.canvasIds, [canvasId]);
  assert.deepEqual(found.attachments, [
    { name: 'Owned', url: '/api/assets/' + ownAsset },
  ]);
  // Native removal can clear the bounded references while retaining immutable
  // archive text. No archived document or other Event's canvas is resurrected.
  campaign = await save(campaign, {
    messages: [message(1)],
    canvases: [{ ...campaign.canvases[0], id: 'replacement-canvas' }],
    activeCanvasId: 'replacement-canvas',
  });
  const after = await page(campaign.id);
  assert.deepEqual(
    after.messages.find((entry) => entry.id === 'message-2').canvasIds,
    [],
  );
  assert.deepEqual(
    after.messages.find((entry) => entry.id === archived.id).canvasIds,
    [],
  );
  const deleted = await asOwner(() =>
    event.PUT(
      request('PUT', {
        ...campaign,
        messages: [message(5, { canvasIds: ['main'] })],
      }),
      context(campaign.id),
    ),
  );
  assert.equal(deleted.status, 400);
  await pg.query('DELETE FROM stored_assets WHERE key=$1', [ownAsset]);
  assert.deepEqual(
    (await page(campaign.id)).messages.find((entry) => entry.id === archived.id)
      .attachments,
    [],
  );
});

test('history cascades with native Event and Organization deletion and account cleanup', async (t) => {
  const { pg } = await setup(t);
  const campaign = await create();
  await json(
    await asOwner(() =>
      event.DELETE(
        request('DELETE', { revision: campaign.revision }),
        context(campaign.id),
      ),
    ),
  );
  assert.equal(await count(pg, 'event_conversation_messages'), 0);
  assert.equal(
    (
      await asOwner(() =>
        conversation.GET(get(campaign.id), context(campaign.id)),
      )
    ).status,
    404,
  );
  await create();
  await json(
    await asOwner(() =>
      organizations.DELETE(request('DELETE', { revision: 1 }), context(orgId)),
    ),
  );
  assert.equal(await count(pg, 'event_conversation_messages'), 0);
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES ($1,'owner','Again','2026-10-03')",
    [orgId],
  );
  await create();
  await pg.query("DELETE FROM studio_users WHERE id='owner'");
  assert.equal(await count(pg, 'event_conversation_messages'), 0);
});

test('migration backfills all retained revisions in order, deduplicates IDs, then adds current-only messages', async (t) => {
  const { pg } = await setup(t);
  await pg.exec(
    'DROP TABLE event_conversation_messages; DROP INDEX campaigns_event_conversation_owner;',
  );
  const eventId = crypto.randomUUID();
  const current = {
    ...blankCampaign('Legacy', orgId),
    id: eventId,
    revision: 4,
    updatedAt: '2026-10-03',
    messages: messages(201, 300),
  };
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES ($1,'owner','Legacy',$2,$3,4,'2026-10-03')",
    [eventId, orgId, JSON.stringify(current)],
  );
  for (const [revision, first, last] of [
    [1, 1, 100],
    [2, 71, 170],
    [3, 151, 250],
  ]) {
    const transcript = messages(first, last);
    if (revision > 1) transcript.push({ id: 'invalid', role: 'bogus' });
    await pg.query(
      "INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES ($1,$2,$3,$4,'2026-10-03')",
      [
        crypto.randomUUID(),
        eventId,
        revision,
        JSON.stringify({ ...current, messages: transcript }),
      ],
    );
  }
  const sql = await readFile(
    new URL('../db/postgres/0010_event_conversation.sql', import.meta.url),
    'utf8',
  );
  await pg.exec(sql);
  assert.equal(await count(pg, 'event_conversation_messages'), 300);
  const rows = (
    await pg.query(
      'SELECT message_id FROM event_conversation_messages WHERE event_id=$1 ORDER BY position',
      [eventId],
    )
  ).rows;
  assert.deepEqual(
    rows.map((entry) => entry.message_id),
    messages(1, 300).map((entry) => entry.id),
  );
  assert.deepEqual(
    ids(await page(eventId, 'limit=100')),
    messages(201, 300).map((entry) => entry.id),
  );
});

test('both runtime roles can append/read history but cannot update/delete it, even with broad default privileges', async (t) => {
  const { pg } = await setup(t);
  await pg.exec(`DROP TABLE event_conversation_messages;
    DROP INDEX campaigns_event_conversation_owner;
    CREATE ROLE irsal_runtime NOLOGIN;
    CREATE ROLE irsal_local_runtime NOLOGIN;
    GRANT USAGE ON SCHEMA public TO irsal_runtime,irsal_local_runtime;
    GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO irsal_runtime,irsal_local_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO irsal_runtime,irsal_local_runtime,PUBLIC;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO irsal_runtime,irsal_local_runtime,PUBLIC;`);
  const sql = await readFile(
    new URL('../db/postgres/0010_event_conversation.sql', import.meta.url),
    'utf8',
  );
  await pg.exec(sql);
  for (const role of ['irsal_runtime', 'irsal_local_runtime']) {
    for (const privilege of [
      'SELECT',
      'INSERT',
      'UPDATE',
      'DELETE',
      'TRUNCATE',
      'REFERENCES',
      'TRIGGER',
    ]) {
      const allowed = (
        await pg.query(
          "SELECT has_table_privilege($1,'public.event_conversation_messages',$2) AS allowed",
          [role, privilege],
        )
      ).rows[0].allowed;
      assert.equal(
        allowed,
        ['SELECT', 'INSERT'].includes(privilege),
        role + ' ' + privilege,
      );
    }
    for (const privilege of ['USAGE', 'SELECT', 'UPDATE']) {
      const allowed = (
        await pg.query(
          "SELECT has_sequence_privilege($1,'public.event_conversation_messages_position_seq',$2) AS allowed",
          [role, privilege],
        )
      ).rows[0].allowed;
      assert.equal(
        allowed,
        privilege === 'USAGE',
        role + ' sequence ' + privilege,
      );
    }
    await pg.exec('SET ROLE ' + role);
    try {
      let campaign = await create();
      campaign = await save(campaign, { messages: messages(1, 3) });
      assert.deepEqual(
        ids(await page(campaign.id)),
        ids({ messages: messages(1, 3) }),
      );
      await assert.rejects(
        pg.query(
          "UPDATE event_conversation_messages SET message=jsonb_set(message,'{text}','\"Edited\"'::jsonb) WHERE event_id=$1",
          [campaign.id],
        ),
        { code: '42501' },
      );
      await assert.rejects(
        pg.query('DELETE FROM event_conversation_messages WHERE event_id=$1', [
          campaign.id,
        ]),
        { code: '42501' },
      );
      await assert.rejects(pg.exec('TRUNCATE event_conversation_messages'), {
        code: '42501',
      });
      assert.equal((await page(campaign.id)).messages[0].text, 'Turn 1');
      await json(
        await asOwner(() =>
          event.DELETE(
            request('DELETE', { revision: campaign.revision }),
            context(campaign.id),
          ),
        ),
      );
      assert.equal(
        await count(pg, 'event_conversation_messages'),
        0,
        'parent deletion must cascade without child DELETE permission',
      );
    } finally {
      await pg.exec('RESET ROLE');
    }
  }
});
