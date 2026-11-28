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
const { imageDocument, posterImageSource } =
  await import('../lib/image-design.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const { executeEventOperationsCommand } =
  await import('../lib/event-operations-agent-adapter.ts');
const {
  eventOperationsToolSchemas,
  eventOperationsNeedsConfirmation,
  eventOperationsCreatesRecord,
  EVENT_OPERATIONS_AGENT_INSTRUCTIONS,
} = await import('../lib/event-operations-agent-tools.ts');
const { studioResponseTools, parseStudioTool } =
  await import('../lib/studio-tools-server.ts');
const { emptyEventPlan } = await import('../lib/event-operations.ts');
const { saveEventPlan, readEventPlan } =
  await import('../lib/event-operations-store.ts');
const { readEventTicketing } = await import('../lib/event-ticketing-store.ts');
const { readEventRegistration } =
  await import('../lib/event-operations-store.ts');
const copyRoute = await import('../app/api/events/[id]/copy/route.ts');
const planRoute = await import('../app/api/events/[id]/plan/route.ts');

const currentId = 'c0000000-0000-4000-8000-000000000001';
const sourceId = 'c0000000-0000-4000-8000-000000000002';
const organizationId = 'c0000000-0000-4000-8000-000000000003';
const foreignId = 'c0000000-0000-4000-8000-000000000004';
const taskId = 'c0000000-0000-4000-8000-000000000005';
const posterAssetId = 'c0000000-0000-4000-8000-000000000006';
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const owned = (fn) => runAsUser(owner, fn);

async function setup(t, { poster = false } = {}) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = {};
  state.files.clear();
  let campaign = {
    ...blankCampaign('Current conversation', organizationId),
    id: currentId,
    revision: 1,
  };
  const source = {
    ...blankCampaign('Last gathering', organizationId),
    id: sourceId,
    revision: 1,
    settled: true,
    messages: [
      { id: 'private-history', role: 'user', text: 'Private old conversation' },
    ],
    composerDraft: 'Unsent private draft',
    ...(poster
      ? { document: imageDocument('/api/assets/' + posterAssetId, 'portrait') }
      : {}),
    event: {
      ...campaign.event,
      title: 'Last gathering',
      date: '24 October 2036',
      time: '6 PM',
    },
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [organizationId],
  );
  for (const value of [campaign, source])
    await pg.query(
      'INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,1,now())',
      [value.id, owner.id, value.name, organizationId, value],
    );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) VALUES($1,'team','Foreign',$2,1,now())",
    [foreignId, { ...source, id: foreignId }],
  );
  if (poster) {
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,bytes,state) VALUES($1,'owner',64,'ready')",
      [posterAssetId],
    );
    state.files.set(posterAssetId, { customMetadata: { ownerId: owner.id } });
  }
  await owned(() =>
    saveEventPlan(sourceId, {
      revision: 0,
      plan: {
        ...emptyEventPlan(),
        tasks: [
          {
            id: taskId,
            title: 'Prepare entrance',
            phase: 'prepare',
            status: 'done',
            done: true,
            due: '2036-10-20',
            owner: 'Host',
            notes: 'Keep this setup',
          },
        ],
        expenses: [
          {
            id: crypto.randomUUID(),
            title: 'Food',
            estimated: 9000,
            actual: 8500,
            paid: true,
          },
        ],
        reflection: 'Private completed outcomes',
      },
    }),
  );
  const calls = [];
  let hook;
  let afterResponse;
  let active = true;
  let refreshes = 0;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    assert.equal(typeof url, 'string');
    assert.ok(
      url.startsWith('/api/events/'),
      'Only native event APIs are permitted',
    );
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    const call = { url, method, body, bytes: init.body };
    calls.push(call);
    const override = await hook?.(call);
    if (override) return override;
    const parsed = new URL(url, 'https://studio.example');
    const match = /^\/api\/events\/([^/]+)\/(copy|plan)$/.exec(parsed.pathname);
    assert.ok(match, 'Unexpected native route ' + parsed.pathname);
    const route = match[2] === 'copy' ? copyRoute : planRoute;
    assert.ok(route[method], 'Unexpected native method ' + method);
    const response = await owned(() =>
      route[method](
        new Request(parsed, {
          ...init,
          headers: {
            Origin: 'https://studio.example',
            'Content-Type': 'application/json',
          },
        }),
        { params: Promise.resolve({ id: match[1] }) },
      ),
    );
    await afterResponse?.(call, response);
    return response;
  });
  t.after(async () => {
    state.db = null;
    state.env = {};
    await pg.close();
  });
  const context = {
    cache: new ReadCache(2),
    getCampaign: () => campaign,
    assertActive: () => {
      if (!active) throw Error('Authenticated session changed');
    },
    change: () =>
      assert.fail('Copy must not mutate or select the current event'),
    save: () => assert.fail('Copy must not save the current event'),
    refreshWorkspace: () => {
      refreshes++;
    },
    openEventOperationsControls: () =>
      assert.fail('Copy must not open controls or navigate'),
  };
  const command = (tool, args, patch = {}) => ({
    tool,
    args,
    operationId: crypto.randomUUID(),
    eventId: currentId,
    revision: campaign.revision,
    userMessageId: 'copy-turn',
    requiresConfirmation: eventOperationsNeedsConfirmation({ tool, args }),
    ...patch,
  });
  const action = (patch = {}, operation = {}) =>
    command(
      'manage_event_operations',
      {
        operation: {
          action: 'copy_event',
          sourceEventId: sourceId,
          name: 'Next gathering',
          includePosters: false,
          ...operation,
        },
      },
      patch,
    );
  const execute = (cmd, signal = new AbortController().signal) =>
    executeEventOperationsCommand(cmd, { confirmed: false, signal }, context);
  const read = (id = sourceId, patch = {}) =>
    execute(
      command(
        'read_event_operations',
        { section: 'event_copy', targetId: id },
        patch,
      ),
    );
  return {
    pg,
    context,
    calls,
    command,
    action,
    execute,
    read,
    writes: () => calls.filter((call) => call.method !== 'GET'),
    campaign: () => campaign,
    replaceCampaign: (value) => {
      campaign = value;
    },
    hook: (value) => {
      hook = value;
    },
    afterResponse: (value) => {
      afterResponse = value;
    },
    active: (value) => {
      active = value;
    },
    refreshes: () => refreshes,
  };
}

test('copy_event is advertised with a strict typed source, explicit poster choice and no financial authority', () => {
  const args = {
    operation: {
      action: 'copy_event',
      sourceEventId: sourceId,
      name: ' Next gathering ',
      includePosters: true,
    },
  };
  assert.deepEqual(
    parseStudioTool('manage_event_operations', JSON.stringify(args)).args
      .operation,
    { ...args.operation, name: 'Next gathering' },
  );
  const tools = studioResponseTools([
    'read_event_operations',
    'manage_event_operations',
  ]);
  assert.ok(JSON.stringify(tools).includes('copy_event'));
  assert.ok(JSON.stringify(tools).includes('event_copy'));
  assert.match(
    EVENT_OPERATIONS_AGENT_INSTRUCTIONS,
    /original wording and dates unchanged/,
  );
  assert.equal(
    eventOperationsNeedsConfirmation({ tool: 'manage_event_operations', args }),
    false,
  );
  assert.equal(
    eventOperationsCreatesRecord({ tool: 'manage_event_operations', args }),
    true,
  );
  for (const operation of [
    { ...args.operation, includePosters: undefined },
    { ...args.operation, sourceEventId: undefined },
    { ...args.operation, name: ' ' },
    { ...args.operation, name: 'x'.repeat(151) },
    { ...args.operation, confirmed: true },
    { ...args.operation, paymentAccountId: organizationId },
    { ...args.operation, publish: true },
    { ...args.operation, guests: true },
  ])
    assert.equal(
      eventOperationsToolSchemas.manage_event_operations.safeParse({
        operation,
      }).success,
      false,
    );
});

test('copy requires an explicit source read and leaves the current event and conversation selected', async (t) => {
  const f = await setup(t);
  assert.match(
    (await f.execute(f.action())).summary,
    /Read this exact owned source/,
  );
  assert.equal(f.calls.length, 0);
  const preview = await f.read();
  assert.equal(preview.status, 'completed', preview.summary);
  assert.equal(preview.data.source.id, sourceId);
  assert.equal(preview.data.counts.tasks, 1);
  const current = structuredClone(f.campaign());
  const cmd = f.action();
  const result = await f.execute(cmd);
  assert.equal(result.status, 'completed', result.summary);
  assert.match(result.summary, /draft\/unlisted/);
  assert.deepEqual(f.campaign(), current);
  assert.equal(f.refreshes(), 1);
  assert.equal(f.writes().length, 1);
  assert.deepEqual(f.writes()[0].body, {
    requestId: cmd.operationId,
    name: 'Next gathering',
    includePosters: false,
    revisions: preview.data.revisions,
  });
  const saved = (
    await f.pg.query('SELECT payload FROM campaigns WHERE id=$1', [
      result.data.eventId,
    ])
  ).rows[0].payload;
  assert.equal(saved.campaignId, organizationId);
  assert.deepEqual(saved.messages, []);
  assert.notEqual(saved.composerDraft, 'Unsent private draft');
  assert.equal(saved.event.date, '');
  const plan = await owned(() => readEventPlan(saved.id));
  assert.equal(plan.plan.tasks[0].status, 'todo');
  assert.equal(plan.plan.tasks[0].due, null);
  assert.equal(plan.plan.expenses[0].actual, null);
  assert.equal(plan.plan.expenses[0].paid, false);
  assert.equal(
    (await owned(() => readEventRegistration(saved.id))).state,
    'draft',
  );
  assert.equal(
    (await owned(() => readEventTicketing(saved.id))).settings.listing,
    'unlisted',
  );
  assert.deepEqual(await f.execute(cmd), result);
  assert.equal(
    f.writes().length,
    1,
    'Successful exact operation replay never creates twice',
  );
  const changed = {
    ...cmd,
    args: { operation: { ...cmd.args.operation, name: 'Different request' } },
  };
  assert.match((await f.execute(changed)).summary, /different reviewed action/);
  assert.equal(f.writes().length, 1);
});

test('optional posters use the copy API without generation and report unchanged original wording', async (t) => {
  const f = await setup(t, { poster: true });
  await f.read();
  const result = await f.execute(f.action({}, { includePosters: true }));
  assert.equal(result.status, 'completed', result.summary);
  assert.match(result.summary, /original wording and dates unchanged/);
  assert.equal(f.writes()[0].body.includePosters, true);
  assert.ok(f.calls.every((call) => call.url.endsWith('/copy')));
  assert.equal(result.data.copiedPosters, 1);
  const saved = (
    await f.pg.query('SELECT payload FROM campaigns WHERE id=$1', [
      result.data.eventId,
    ])
  ).rows[0].payload;
  assert.equal(
    posterImageSource(saved.document, 'portrait'),
    '/api/assets/' + posterAssetId,
  );
});

test('including posters from an empty source reports that no posters were copied', async (t) => {
  const f = await setup(t);
  await f.read();
  const result = await f.execute(f.action({}, { includePosters: true }));
  assert.equal(result.status, 'completed', result.summary);
  assert.equal(result.data.copiedPosters, 0);
  assert.match(result.summary, /No posters were copied/);
});

test('exact server replay retains later destination edits and reports recovery without claiming fresh state', async (t) => {
  const f = await setup(t);
  await f.read();
  const cmd = f.action();
  const original = await f.execute(cmd);
  assert.equal(original.status, 'completed', original.summary);
  await f.pg.query(
    "UPDATE campaigns SET name='Later copied event',payload=jsonb_set(payload,'{name}','\"Later copied event\"'::jsonb),revision=revision+1 WHERE id=$1",
    [original.data.eventId],
  );
  f.context.cache.clear();
  await f.read();
  const recovered = await f.execute(cmd);
  assert.equal(recovered.status, 'completed', recovered.summary);
  assert.equal(recovered.data.replayed, true);
  assert.equal(recovered.data.eventId, original.data.eventId);
  assert.equal(recovered.data.name, 'Later copied event');
  assert.match(recovered.summary, /recovered.*later changes were retained/);
  assert.doesNotMatch(recovered.summary, /draft\/unlisted/);
  assert.equal(f.writes()[0].bytes, f.writes()[1].bytes);
  assert.equal(
    (
      await f.pg.query(
        "SELECT count(*)::int AS n FROM campaigns WHERE owner_id='owner'",
      )
    ).rows[0].n,
    3,
  );
});

test('foreign or archived sources and archived current events are unavailable without writes', async (t) => {
  const f = await setup(t);
  assert.equal((await f.read(foreignId)).status, 'failed');
  assert.match(
    (await f.execute(f.action({}, { sourceEventId: foreignId }))).summary,
    /Read this exact owned source/,
  );
  await f.pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true'::jsonb) WHERE id=$1",
    [sourceId],
  );
  assert.equal((await f.read()).status, 'failed');
  assert.equal(f.writes().length, 0);
  f.replaceCampaign({ ...f.campaign(), archived: true });
  assert.match(
    (await f.read(currentId)).summary,
    /Restore this archived event/,
  );
});

test('source Plan and ticketing draft or recovery state blocks before reads and before dispatch', async (t) => {
  const f = await setup(t);
  for (const key of [
    'event-plan-draft:',
    'event-plan-operation:',
    'event-ticketing-draft:',
    'event-ticketing-operation:',
  ]) {
    f.context.cache.rememberState(key + sourceId, { retained: true });
    const before = f.calls.length;
    assert.equal((await f.read()).status, 'failed');
    assert.equal(f.calls.length, before);
    f.context.cache.rememberState(key + sourceId, null);
    assert.equal((await f.read()).status, 'completed');
    f.context.cache.rememberState(key + sourceId, { retained: true });
    assert.equal((await f.execute(f.action())).status, 'failed');
    assert.equal(f.writes().length, 0);
    f.context.cache.rememberState(key + sourceId, null);
  }
  await f.read();
  f.hook(({ method }) => {
    if (method === 'GET')
      f.context.cache.rememberState('event-plan-draft:' + sourceId, {
        retained: true,
      });
  });
  assert.equal((await f.execute(f.action())).status, 'failed');
  assert.equal(
    f.writes().length,
    0,
    'Draft opened during fresh check prevents POST',
  );
});

test('stale independent source revisions reject the copy before POST', async (t) => {
  const f = await setup(t);
  await f.read();
  await f.pg.query(
    'UPDATE event_plans SET revision=revision+1 WHERE event_id=$1',
    [sourceId],
  );
  assert.match(
    (await f.execute(f.action())).summary,
    /reviewed target or its revision changed/,
  );
  assert.equal(f.writes().length, 0);
  await f.read();
  await f.pg.query('UPDATE campaigns SET revision=revision+1 WHERE id=$1', [
    sourceId,
  ]);
  assert.equal((await f.execute(f.action())).status, 'failed');
  assert.equal(f.writes().length, 0);
});

test('event, revision, cancellation and authenticated-session guards reject stale copy commands', async (t) => {
  const f = await setup(t);
  await f.read();
  for (const patch of [{ eventId: sourceId }, { revision: 9 }])
    assert.equal((await f.execute(f.action(patch))).status, 'failed');
  const controller = new AbortController();
  controller.abort();
  assert.equal(
    (await f.execute(f.action(), controller.signal)).status,
    'cancelled',
  );
  f.active(false);
  assert.equal((await f.execute(f.action())).status, 'failed');
  f.active(true);
  f.hook(({ method }) => {
    if (method === 'GET') f.replaceCampaign({ ...f.campaign(), revision: 2 });
  });
  assert.equal((await f.execute(f.action())).status, 'failed');
  assert.equal(f.writes().length, 0);
});

test('ambiguous committed copies retain the exact request and fence changed or other creations', async (t) => {
  const f = await setup(t);
  await f.read();
  f.afterResponse(({ method }) => {
    if (method === 'POST')
      throw Error('Lost acknowledgement after committed copy');
  });
  const cmd = f.action();
  const first = await f.execute(cmd);
  assert.equal(first.status, 'failed');
  assert.match(first.summary, /no further creations/);
  assert.deepEqual(await f.execute(cmd), first);
  assert.equal(
    (await f.execute(f.action({}, { name: 'Changed copy' }))).status,
    'unavailable',
  );
  const task = f.command('manage_event_operations', {
    operation: { action: 'upsert_task', fields: { title: 'Another creation' } },
  });
  assert.equal((await f.execute(task)).status, 'unavailable');
  assert.equal(f.writes().length, 1);
  assert.equal(f.writes()[0].body.requestId, cmd.operationId);
  assert.equal(
    (
      await f.pg.query(
        "SELECT count(*)::int AS n FROM campaigns WHERE owner_id='owner'",
      )
    ).rows[0].n,
    3,
    'One actual copy committed despite lost acknowledgement',
  );
});

test('an ambiguous task creation fences event copy through the same native turn guard', async (t) => {
  const f = await setup(t);
  await f.read();
  f.afterResponse(({ method }) => {
    if (method === 'PUT') throw Error('Lost task save acknowledgement');
  });
  const task = f.command('manage_event_operations', {
    operation: {
      action: 'upsert_task',
      fields: { title: 'Prepare current event' },
    },
  });
  assert.equal((await f.execute(task)).status, 'failed');
  assert.equal((await f.execute(f.action())).status, 'unavailable');
  assert.equal(
    f.writes().filter((call) => call.url.endsWith('/copy')).length,
    0,
  );
});
