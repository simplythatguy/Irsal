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
const { ReadCache } = await import('../lib/read-cache.ts');
const { eventOperationsToolSchemas, eventOperationsNeedsConfirmation } =
  await import('../lib/event-operations-agent-tools.ts');
const { executeEventOperationsCommand, eventOperationsRecordId } =
  await import('../lib/event-operations-agent-adapter.ts');
const { studioResponseTools, parseStudioTool } =
  await import('../lib/studio-tools-server.ts');
const { api } = await import('../lib/client.ts');
const { z } = await import('zod');
const { readEventPlan, readEventGuests, readEventRegistration } =
  await import('../lib/event-operations-store.ts');
const { readEventTicketing, saveEventTicketing } =
  await import('../lib/event-ticketing-store.ts');
const { emptyTicketing } = await import('../lib/event-ticketing.ts');
const { readPublicEvent } = await import('../lib/event-registration-store.ts');
const { registerEventOrder } = await import('../lib/event-order-store.ts');
const routes = [
  [
    /^\/api\/events\/([^/]+)\/plan$/,
    await import('../app/api/events/[id]/plan/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/registration$/,
    await import('../app/api/events/[id]/registration/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/ticketing$/,
    await import('../app/api/events/[id]/ticketing/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/guests$/,
    await import('../app/api/events/[id]/guests/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/guests\/import$/,
    await import('../app/api/events/[id]/guests/import/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/guests\/([^/]+)$/,
    await import('../app/api/events/[id]/guests/[guestId]/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/check-in$/,
    await import('../app/api/events/[id]/check-in/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/link$/,
    await import('../app/api/events/[id]/link/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/reports$/,
    await import('../app/api/events/[id]/reports/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/finance$/,
    await import('../app/api/events/[id]/finance/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/orders$/,
    await import('../app/api/events/[id]/orders/route.ts'),
  ],
  [
    /^\/api\/events\/([^/]+)\/orders\/([^/]+)$/,
    await import('../app/api/events/[id]/orders/[orderId]/route.ts'),
  ],
  [
    /^\/api\/organizers\/([^/]+)$/,
    await import('../app/api/organizers/[id]/route.ts'),
  ],
  [
    /^\/api\/organizers\/([^/]+)\/payments$/,
    await import('../app/api/organizers/[id]/payments/route.ts'),
  ],
  [
    /^\/api\/designs\/([^/]+)$/,
    await import('../app/api/designs/[id]/route.ts'),
  ],
];
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const eventId = 'a0000000-0000-4000-8000-000000000001';
const groupId = 'a0000000-0000-4000-8000-000000000002';
const foreignEventId = 'a0000000-0000-4000-8000-000000000003';
const owned = (fn) => runAsUser(owner, fn);
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = {};
  state.files.clear();
  let campaign = {
    ...blankCampaign('Neighbour gathering', groupId),
    id: eventId,
    revision: 1,
    event: {
      title: 'The Long Table',
      organizer: 'Northstar',
      description: 'Dinner with neighbours.',
      date: '24 October 2036',
      time: '6 PM',
      venue: 'Garden Hall',
      website: '',
    },
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,1,now()),($5,'team','Foreign',NULL,$4,1,now())",
    [eventId, campaign.name, groupId, campaign, foreignEventId],
  );
  const previousFetch = globalThis.fetch;
  const calls = [];
  const offered = [];
  let hook;
  let active = true;
  globalThis.fetch = async (url, init = {}) => {
    assert.equal(typeof url, 'string');
    assert.ok(url.startsWith('/api/'), 'No provider or external calls');
    const parsed = new URL(url, 'https://studio.example');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    const override = await hook?.({ url, method, body });
    if (override) return override;
    const item = routes.find(([pattern]) => pattern.test(parsed.pathname));
    assert.ok(
      item?.[1][method],
      'Unknown native route ' + method + ' ' + parsed.pathname,
    );
    const match = item[0].exec(parsed.pathname);
    return owned(() =>
      item[1][method](
        new Request(parsed, {
          ...init,
          headers: {
            Origin: 'https://studio.example',
            'Content-Type': 'application/json',
          },
        }),
        {
          params: Promise.resolve({
            id: match[1],
            guestId: match[2],
            orderId: match[2],
          }),
        },
      ),
    );
  };
  t.after(async () => {
    globalThis.fetch = previousFetch;
    state.db = null;
    state.env = {};
    await pg.close();
  });
  const context = {
    cache: new ReadCache(),
    getCampaign: () => campaign,
    assertActive: () => {
      if (!active) throw Error('Authenticated session changed');
    },
    change: (fn) => {
      campaign = fn(campaign);
    },
    save: async () => {
      campaign = await api('/api/designs/' + campaign.id, {
        method: 'PUT',
        body: JSON.stringify(campaign),
      });
      return campaign;
    },
    refreshWorkspace: () => {},
    openEventOperationsControls: (control, targetId) =>
      offered.push({ control, targetId }),
  };
  const command = (tool, args, patch = {}) => ({
    tool,
    args,
    operationId: crypto.randomUUID(),
    eventId,
    revision: campaign.revision,
    userMessageId: 'turn',
    requiresConfirmation: eventOperationsNeedsConfirmation({ tool, args }),
    ...patch,
  });
  const execute = (
    cmd,
    confirmed = false,
    signal = new AbortController().signal,
  ) => executeEventOperationsCommand(cmd, { confirmed, signal }, context);
  const action = (operation, patch) =>
    command('manage_event_operations', { operation }, patch);
  const run = async (operation) => {
    const cmd = action(operation);
    let result = await execute(cmd);
    if (result.status === 'needs_confirmation')
      result = await execute(cmd, true);
    assert.equal(result.status, 'completed', result.summary);
    return result;
  };
  const read = async (section, fields = {}) => {
    const result = await execute(
      command('read_event_operations', { section, ...fields }),
    );
    assert.equal(result.status, 'completed', result.summary);
    return result.data;
  };
  return {
    pg,
    context,
    calls,
    offered,
    command,
    action,
    execute,
    run,
    read,
    campaign: () => campaign,
    hook: (value) => {
      hook = value;
    },
    active: (value) => {
      active = value;
    },
    writes: () => calls.filter((call) => call.method !== 'GET'),
  };
}

test('a schema-valid strict plan read reaches the native plan instead of failing on unrelated operation fields', async (t) => {
  const f = await setup(t);
  const tool = studioResponseTools(['read_event_operations']).find(
    (item) => item.name === 'read_event_operations',
  );
  // Responses requires every advertised property. Valid enum defaults must not
  // turn a plan read into a request containing fields from other sections.
  function planArguments(schema) {
    if (schema.anyOf) {
      const plan = schema.anyOf.find(
        (branch) => branch.properties?.section?.const === 'plan',
      );
      if (plan) return planArguments(plan);
      return null;
    }
    if (schema.type !== 'object') return null;
    return Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [
        key,
        key === 'request'
          ? planArguments(value)
          : ({
              section: 'plan',
              offset: 0,
              scope: 'event',
              status: 'all',
              mode: 'live',
              page: 1,
            }[key] ?? null),
      ]),
    );
  }
  const parsed = parseStudioTool(
    tool.name,
    JSON.stringify(planArguments(tool.parameters)),
  );
  const result = await f.execute(f.command(parsed.tool, parsed.args));
  assert.equal(result.status, 'completed', result.summary);
  assert.ok(result.data.tasks);
  assert.equal(f.calls.at(-1).url, `/api/events/${eventId}/plan`);
  assert.deepEqual(f.writes(), []);
});

test('event tools use strict typed transports, explicit clear flags and no model consent or payment authority', () => {
  for (const schema of Object.values(eventOperationsToolSchemas))
    assert.doesNotThrow(() => z.toJSONSchema(schema));
  assert.equal(
    studioResponseTools(['read_event_operations', 'manage_event_operations'])
      .length,
    3,
  );
  const parsed = parseStudioTool(
    'manage_event_operations',
    JSON.stringify({
      operation: {
        action: 'upsert_task',
        targetId: null,
        fields: { title: null, due: null, clearDue: true },
      },
    }),
  );
  assert.deepEqual(parsed.args, {
    operation: { action: 'upsert_task', fields: { clearDue: true } },
  });
  for (const operation of [
    { action: 'refund', amount: 100 },
    { action: 'upsert_guest', fields: { name: 'Alex' }, confirmed: true },
    { action: 'update_ticketing', fields: { apiKey: 'secret' } },
  ])
    assert.equal(
      eventOperationsToolSchemas.manage_event_operations.safeParse({
        operation,
      }).success,
      false,
    );
});

test('Plan changes use actual owned revision routes, retain unspecified fields and normalize Kanban status', async (t) => {
  const f = await setup(t);
  const created = await f.run({
    action: 'upsert_task',
    fields: {
      title: 'Test the sound',
      phase: 'host',
      notes: 'Keep the second microphone',
      due: '2036-10-24',
    },
  });
  assert.equal(created.data.revision, 1);
  let record = await owned(() => readEventPlan(eventId));
  const id = record.plan.tasks[0].id;
  await f.run({
    action: 'upsert_task',
    targetId: id,
    fields: { status: 'done' },
  });
  record = await owned(() => readEventPlan(eventId));
  assert.equal(record.plan.tasks[0].done, true);
  assert.equal(record.plan.tasks[0].notes, 'Keep the second microphone');
  await f.run({
    action: 'upsert_task',
    targetId: id,
    fields: { status: 'in_progress', clearDue: true },
  });
  record = await owned(() => readEventPlan(eventId));
  assert.equal(record.plan.tasks[0].done, false);
  assert.equal(record.plan.tasks[0].due, null);
  await f.run({
    action: 'upsert_agenda',
    fields: {
      title: 'Welcome',
      time: '23:30',
      duration: 60,
      dayOffset: 1,
      notes: 'After midnight',
    },
  });
  await f.run({
    action: 'upsert_expense',
    fields: { title: 'Sound', estimated: 12000, actual: 11000, paid: true },
  });
  await f.run({
    action: 'update_plan',
    fields: {
      goal: 'Meet neighbours',
      target: 60,
      reflection: 'Ask for feedback',
    },
  });
  await f.run({
    action: 'apply_plan_template',
    kind: 'gathering',
    mode: 'append',
  });
  record = await owned(() => readEventPlan(eventId));
  assert.equal(record.plan.goal, 'Meet neighbours');
  assert.equal(record.plan.agenda[0].dayOffset, 1);
  assert.equal(record.plan.expenses[0].actual, 11000);
  assert.equal(record.plan.tasks[0].id, id);
  // Spoken reordering ("put it at the top") is reversible and immediate.
  await f.run({ action: 'move_task', targetId: id, placement: 'bottom' });
  record = await owned(() => readEventPlan(eventId));
  assert.equal(record.plan.tasks.at(-1).id, id);
  const second = record.plan.tasks[1].id;
  await f.run({ action: 'move_task', targetId: id, placement: 'before', beforeId: second });
  record = await owned(() => readEventPlan(eventId));
  assert.equal(record.plan.tasks[1].id, id);
  await f.run({ action: 'move_task', targetId: id, placement: 'top' });
  record = await owned(() => readEventPlan(eventId));
  assert.equal(record.plan.tasks[0].id, id);
  const cmd = f.action({ action: 'delete_task', targetId: id });
  const before = f.writes().length;
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.match((await f.execute(cmd)).summary, /Test the sound/);
  assert.match((await f.execute(cmd)).summary, /Keep the second microphone/);
  assert.equal(f.writes().length, before);
  assert.equal((await f.execute(cmd, true)).status, 'completed');
  assert.equal((await f.execute(cmd, true)).status, 'completed');
  assert.equal(f.writes().length, before + 1);
  assert.ok((await f.read('plan')).tasks.nextOffset !== null);
});

test('a complete event checklist, run of show and budget append atomically in one native Plan save', async (t) => {
  const f = await setup(t);
  await f.run({ action: 'upsert_task', fields: { title: 'Keep the venue booking', notes: 'Already arranged' } });
  const existing = await owned(() => readEventPlan(eventId));
  const operation = {
    action: 'add_plan_items',
    tasks: Array.from({ length: 16 }, (_, index) => ({
      title: `Prepare workshop station ${index + 1}`,
      notes: 'Check equipment and confirm the assigned helper. '.repeat(6),
      phase: 'prepare',
    })),
    agenda: [
      { title: 'Welcome and safety', time: '16:00', duration: 15 },
      { title: 'Coding and driving challenges', time: '16:15', duration: 135 },
      { title: 'Showcase and cleanup', time: '18:30', duration: 30 },
    ],
    expenses: [
      { title: 'RC cars, provisional estimate', quantity: 13, unitCost: 3000 },
      { title: 'Pizza', quantity: 13, unitCost: 2000 },
      { title: 'Drinks, plates and cups', quantity: 1, unitCost: 5000 },
    ],
  };
  const command = f.action(operation);
  const before = f.writes().length;
  assert.equal(command.requiresConfirmation, false);
  const result = await f.execute(command);
  assert.equal(result.status, 'completed', result.summary);
  const saved = await owned(() => readEventPlan(eventId));
  assert.equal(saved.revision, existing.revision + 1);
  assert.equal(saved.plan.tasks.length, 17);
  assert.deepEqual(saved.plan.tasks[0], existing.plan.tasks[0]);
  assert.equal(saved.plan.tasks[1].notes, operation.tasks[0].notes.trim());
  assert.deepEqual(saved.plan.agenda.map(({ title, time, duration }) => ({ title, time, duration })), operation.agenda);
  assert.deepEqual(saved.plan.expenses.map(({ title, estimated }) => ({ title, estimated })), [
    { title: 'RC cars, provisional estimate', estimated: 39000 },
    { title: 'Pizza', estimated: 26000 },
    { title: 'Drinks, plates and cups', estimated: 5000 },
  ]);
  assert.equal(f.writes().length, before + 1);
  assert.equal((await f.execute(command)).status, 'completed');
  assert.equal(f.writes().length, before + 1, 'replayed operation cannot duplicate items');
});

test('batched planning validates every item before writing and respects unfinished native drafts', async (t) => {
  const f = await setup(t);
  const invalid = {
    operation: { action: 'add_plan_items', tasks: [{ title: 'Book room' }], agenda: [{ title: 'Welcome', time: '25:00', duration: 10 }], expenses: [] },
  };
  assert.equal(eventOperationsToolSchemas.manage_event_operations.safeParse(invalid).success, false);
  const empty = { operation: { action: 'add_plan_items', tasks: [], agenda: [], expenses: [] } };
  assert.equal(eventOperationsToolSchemas.manage_event_operations.safeParse(empty).success, false);
  f.context.cache.rememberState('event-plan-draft:' + eventId, { revision: 0, plan: {} });
  const result = await f.execute(f.action({ action: 'add_plan_items', tasks: [{ title: 'Book room' }], agenda: [], expenses: [] }));
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /unfinished native plan draft/);
  assert.equal(f.writes().length, 0);
  assert.equal((await owned(() => readEventPlan(eventId))).plan.tasks.length, 0);
});

test('quantity-based budget estimates multiply exact minor units in native code and return the saved total', async (t) => {
  const f = await setup(t);
  const result = await f.run({
    action: 'add_plan_items', tasks: [], agenda: [],
    expenses: [
      { title: '13 RC cars at CAD 50 each', quantity: 13, unitCost: 5000 },
      { title: '15 pizzas at CAD 20 each', quantity: 15, unitCost: 2000 },
      { title: 'Drinks, plates, cups and napkins', quantity: 1, unitCost: 10000 },
    ],
  });
  const saved = await owned(() => readEventPlan(eventId));
  assert.deepEqual(saved.plan.expenses.map(({ estimated }) => estimated), [65000, 30000, 10000]);
  assert.ok(saved.plan.expenses.every(({ actual, paid }) => actual === null && paid === false));
  assert.equal(result.data.estimatedTotal, 105000);
  assert.equal(result.data.currency, 'CAD');
  assert.equal(f.writes().length, 1);
  for (const expense of [
    { title: 'Partial unit price', quantity: 13 },
    { title: 'Conflicting total', quantity: 13, unitCost: 5000, estimated: 6500 },
    { title: 'Fraction of a cent', quantity: 13, unitCost: 0.5 },
  ]) {
    assert.equal(eventOperationsToolSchemas.manage_event_operations.safeParse({
      operation: { action: 'add_plan_items', tasks: [], agenda: [], expenses: [expense] },
    }).success, false);
  }
  const before = f.writes().length;
  const overflow = await f.execute(f.action({
    action: 'add_plan_items', tasks: [{ title: 'This must not be partially added' }], agenda: [],
    expenses: [{ title: 'Over the budget bound', quantity: 100000, unitCost: 100000000 }],
  }));
  assert.equal(overflow.status, 'failed');
  assert.equal(f.writes().length, before);
  assert.equal((await owned(() => readEventPlan(eventId))).plan.tasks.length, 0);
});

test('the original main poster can be reviewed and published as an RSVP cover', async (t) => {
  const f = await setup(t);
  const assetId = 'c0000000-0000-4000-8000-000000000021';
  state.files.set(assetId, { customMetadata: { ownerId: owner.id }, httpMetadata: { contentType: 'image/png' } });
  await f.pg.query("INSERT INTO stored_assets(key,owner_id,bytes,state) VALUES($1,'owner',42,'ready')", [assetId]);
  const document = {
    version: 1, renderMode: 'image', background: '#ffffff', overrides: {},
    layers: [{ id: 'poster-image', type: 'image', name: 'Poster', role: 'artwork', src: '/api/assets/' + assetId, color: '#ffffff', x: 0, y: 0, width: 1, height: 1, fit: 'cover' }],
  };
  f.context.change((campaign) => ({ ...campaign, document, activeCanvasId: 'main', canvasFormat: 'portrait', canvases: [{ id: 'main', name: 'Workshop poster', format: 'portrait', document }] }));
  await f.context.save();
  const command = f.action({ action: 'update_registration', state: 'open', capacity: 50, canvasId: 'main' });
  const before = f.writes().length;
  assert.equal((await f.execute(command)).status, 'needs_confirmation');
  assert.equal(f.writes().length, before, 'publication requires native review');
  const result = await f.execute(command, true);
  assert.equal(result.status, 'completed', result.summary);
  const saved = await owned(() => readEventRegistration(eventId));
  assert.equal(saved.state, 'open');
  assert.equal(saved.capacity, 50);
  assert.equal(saved.snapshot.coverAssetId, assetId);
  const publicEvent = await readPublicEvent(saved.slug);
  assert.equal(publicEvent.title, 'The Long Table');
  assert.ok(publicEvent.cover);
});

test('native drafts, recovery, stale records, foreign events and unconfirmed creations fail closed', async (t) => {
  const f = await setup(t);
  f.context.cache.rememberState('event-plan-draft:' + eventId, {
    revision: 0,
    plan: {},
  });
  assert.match(
    (
      await f.execute(
        f.action({ action: 'update_plan', fields: { goal: 'Overwrite' } }),
      )
    ).summary,
    /unfinished native plan draft/,
  );
  f.context.cache.rememberState('event-plan-draft:' + eventId, null);
  await f.run({ action: 'upsert_task', fields: { title: 'First' } });
  const plan = await owned(() => readEventPlan(eventId));
  const cmd = f.action({
    action: 'delete_task',
    targetId: plan.plan.tasks[0].id,
  });
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  await f.pg.query(
    'UPDATE event_plans SET revision=revision+1 WHERE event_id=$1',
    [eventId],
  );
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal(
    (await owned(() => readEventPlan(eventId))).plan.tasks.length,
    1,
  );
  assert.equal(
    (
      await f.execute(
        f.command(
          'read_event_operations',
          { section: 'plan' },
          { eventId: foreignEventId },
        ),
      )
    ).status,
    'failed',
  );
  f.hook(({ method, url }) => {
    if (method === 'POST' && url.endsWith('/guests'))
      throw Error('Lost acknowledgement');
  });
  const lost = await f.execute(
    f.action(
      { action: 'upsert_guest', fields: { name: 'Alex' } },
      { userMessageId: 'lost-turn' },
    ),
  );
  assert.equal(lost.status, 'failed');
  const blocked = await f.execute(
    f.action(
      { action: 'upsert_guest', fields: { name: 'Alex', partySize: 2 } },
      { userMessageId: 'lost-turn' },
    ),
  );
  assert.match(blocked.summary, /creation from this message/);
  assert.equal(
    f.calls.filter(
      (call) => call.method === 'POST' && call.url.endsWith('/guests'),
    ).length,
    1,
  );
});

test('private guest updates, exact batch imports, waitlist promotion and host admission preserve native guards', async (t) => {
  const f = await setup(t);
  const result = await f.run({
    action: 'upsert_guest',
    fields: {
      name: 'Alex',
      email: 'alex@example.test',
      partySize: 2,
      notes: 'Use the ramp',
    },
  });
  const id = result.data.id;
  await f.run({
    action: 'upsert_guest',
    targetId: id,
    fields: { notes: 'Front entrance' },
  });
  let guest = (await owned(() => readEventGuests(eventId))).guests[0];
  assert.equal(guest.email, 'alex@example.test');
  assert.equal(guest.partySize, 2);
  const view = await f.read('guests', { targetId: id });
  assert.equal('checkInCode' in view.guest, false);
  assert.equal('answers' in view.guest, false);
  await f.run({ action: 'check_in_guest', targetId: id, undo: false });
  guest = (await owned(() => readEventGuests(eventId))).guests[0];
  assert.ok(guest.checkedInAt);
  await f.run({ action: 'check_in_guest', targetId: id, undo: true });
  const cmd = f.action({
    action: 'import_guests',
    guests: [{ name: 'Taylor', status: 'waitlist' }, { name: 'Sam' }],
  });
  const before = f.writes().length;
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(f.writes().length, before);
  assert.equal((await f.execute(cmd, true)).status, 'completed');
  const rows = (await owned(() => readEventGuests(eventId))).guests;
  const waiting = rows.find((row) => row.name === 'Taylor');
  await f.run({
    action: 'upsert_guest',
    targetId: waiting.id,
    fields: { status: 'going' },
  });
  assert.equal((await owned(() => readEventGuests(eventId))).summary.going, 4);
  const deletion = f.action({ action: 'delete_guest', targetId: id });
  assert.equal((await f.execute(deletion, true)).status, 'failed');
  assert.equal((await f.execute(deletion)).status, 'needs_confirmation');
  assert.equal((await f.execute(deletion, true)).status, 'completed');
});

test('ticket and question changes preserve independent settings, exact public review and changed-revision rejection', async (t) => {
  const f = await setup(t);
  const cmd = f.action({
    action: 'upsert_ticket',
    fields: { name: 'Admission', price: 0, capacity: 20 },
  });
  const before = f.writes().length;
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(f.writes().length, before);
  assert.equal((await f.execute(cmd, true)).status, 'completed');
  let saved = await owned(() => readEventTicketing(eventId));
  const ticketId = saved.settings.tickets[0].id;
  await f.run({
    action: 'upsert_question',
    fields: {
      label: 'Dietary needs',
      type: 'text',
      required: false,
      ticketIds: [ticketId],
    },
  });
  await f.run({
    action: 'update_ticketing',
    fields: {
      contactEmail: 'host@example.test',
      confirmationMessage: 'Keep your ticket',
      waitlistLimit: 10,
    },
  });
  await f.run({
    action: 'upsert_ticket',
    targetId: ticketId,
    fields: { description: 'Whole evening', clearCapacity: true },
  });
  saved = await owned(() => readEventTicketing(eventId));
  assert.equal(saved.settings.tickets[0].capacity, null);
  assert.equal(saved.settings.tickets[0].name, 'Admission');
  assert.equal(saved.settings.confirmationMessage, 'Keep your ticket');
  const question = saved.settings.questions[0];
  const review = f.action({
    action: 'upsert_question',
    targetId: question.id,
    fields: { label: 'Dietary requirements' },
  });
  assert.equal((await f.execute(review)).status, 'needs_confirmation');
  await owned(() =>
    saveEventTicketing(eventId, {
      revision: saved.revision,
      settings: { ...saved.settings, showRemaining: true },
    }),
  );
  assert.equal((await f.execute(review, true)).status, 'failed');
  assert.equal(
    (await owned(() => readEventTicketing(eventId))).settings.questions[0]
      .label,
    'Dietary needs',
  );
  assert.equal(
    (await f.read('ticketing')).settings.tickets.rows[0].hasAccessCode,
    false,
  );
});

test('public page review binds event and ticket revisions, and closing preserves the reviewed snapshot', async (t) => {
  const f = await setup(t);
  const cmd = f.action({
    action: 'update_registration',
    state: 'open',
    capacity: 30,
  });
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(
    (await owned(() => readEventRegistration(eventId))).state,
    'draft',
  );
  assert.equal((await f.execute(cmd, true)).status, 'completed');
  let page = await owned(() => readEventRegistration(eventId));
  assert.equal(
    (await owned(() => readPublicEvent(page.slug))).title,
    'The Long Table',
  );
  f.context.change((event) => ({
    ...event,
    event: { ...event.event, title: 'Private title' },
  }));
  await f.context.save();
  await f.run({
    action: 'update_registration',
    state: 'closed',
    capacity: 999,
  });
  page = await owned(() => readEventRegistration(eventId));
  assert.equal(page.snapshot.title, 'The Long Table');
  assert.equal(page.capacity, 30);
  const reopen = f.action({ action: 'update_registration', state: 'open' });
  assert.equal((await f.execute(reopen)).status, 'needs_confirmation');
  const ticketing = await owned(() => readEventTicketing(eventId));
  await owned(() =>
    saveEventTicketing(eventId, {
      revision: ticketing.revision,
      settings: {
        ...ticketing.settings,
        confirmationMessage: 'Changed after review',
      },
    }),
  );
  assert.equal((await f.execute(reopen, true)).status, 'failed');
  assert.equal(
    (await owned(() => readEventRegistration(eventId))).state,
    'closed',
  );
});

test('saved reports and financial readiness never call providers, and sensitive operations offer human controls only', async (t) => {
  const f = await setup(t);
  await f.run({ action: 'upsert_guest', fields: { name: 'Attendee' } });
  const report = await f.read('reports');
  assert.equal(report.events.rows[0].people, 1);
  assert.equal(report.tickets.rows[0].people, 1);
  const finance = await f.read('finance', { mode: 'test' });
  assert.equal(finance.total, 0);
  const connection = await f.read('payment_connection');
  assert.equal(connection.checkoutEnabled, false);
  assert.equal('accountId' in connection, false);
  const before = f.writes().length;
  await f.run({
    action: 'open_native_controls',
    control: 'organizer_payments',
  });
  assert.deepEqual(f.offered, [
    { control: 'organizer_payments', targetId: groupId },
  ]);
  assert.equal(f.writes().length, before);
  assert.equal(
    (
      await f.execute(
        f.action({
          action: 'open_native_controls',
          control: 'security',
          targetId: eventId,
        }),
      )
    ).status,
    'failed',
  );
  assert.equal(f.writes().length, before);
});

test('organizer publication is exact, collection ownership is retained and large reviews offer native controls without writes', async (t) => {
  const f = await setup(t);
  await f.run({
    action: 'update_organizer_profile',
    fields: {
      name: 'Northstar events',
      bio: 'Community gatherings',
      published: true,
    },
  });
  const profile = await f.read('organizer_profile');
  assert.equal(profile.profile.published, true);
  const invalid = await f.execute(
    f.action({
      action: 'upsert_collection',
      fields: { name: 'Foreign events', eventSlugs: [foreignEventId] },
    }),
  );
  assert.equal(invalid.status, 'failed');
  const ticketing = await owned(() => readEventTicketing(eventId));
  await owned(() =>
    saveEventTicketing(eventId, {
      revision: ticketing.revision,
      settings: {
        ...emptyTicketing(),
        confirmationMessage: 'x'.repeat(3000),
        closedMessage: 'y'.repeat(1000),
      },
    }),
  );
  const before = f.writes().length;
  const oversized = await f.execute(
    f.action({ action: 'update_registration', state: 'open' }),
  );
  assert.equal(oversized.status, 'unavailable');
  assert.match(oversized.summary, /Nothing was changed/);
  assert.equal(f.writes().length, before);
  assert.equal(f.offered.at(-1).control, 'registration');
});

test('new native record identities are stable per operation and distinct by record position', async () => {
  const operationId = 'a0000000-0000-4000-8000-000000000001';
  assert.equal(
    await eventOperationsRecordId(operationId, 'guest:0'),
    await eventOperationsRecordId(operationId, 'guest:0'),
  );
  assert.notEqual(
    await eventOperationsRecordId(operationId, 'guest:0'),
    await eventOperationsRecordId(operationId, 'guest:1'),
  );
});

test('exact schedule edits save through native campaign history and keep the reviewed public schedule private', async (t) => {
  const f = await setup(t);
  await f.run({
    action: 'update_schedule',
    startsAt: '2036-10-24T18:00:00-06:00',
    endsAt: '2036-10-24T20:00:00-06:00',
    timeZone: 'America/Edmonton',
  });
  assert.equal(f.campaign().revision, 2);
  assert.equal(f.campaign().lifecycle.startsAt, '2036-10-24T18:00:00-06:00');
  await f.run({ action: 'update_registration', state: 'open' });
  const publicBefore = await owned(() => readEventRegistration(eventId));
  await f.run({
    action: 'update_schedule',
    startsAt: '2036-10-25T18:00:00-06:00',
    endsAt: null,
    timeZone: 'America/Edmonton',
  });
  const publicAfter = await owned(() => readEventRegistration(eventId));
  assert.deepEqual(publicAfter.snapshot, publicBefore.snapshot);
  assert.equal(f.campaign().lifecycle.endsAt, undefined);
  assert.equal(f.campaign().lifecycle.timeZone, 'America/Edmonton');
  const invalid = await f.execute(
    f.action({
      action: 'update_schedule',
      startsAt: '2036-10-25T18:00:00-02:00',
      endsAt: null,
      timeZone: 'America/Edmonton',
    }),
  );
  assert.equal(invalid.status, 'failed');
  assert.equal(f.campaign().lifecycle.startsAt, '2036-10-25T18:00:00-06:00');
});

test('a Create schedule saves its stated end beside its start, both as clock times in the event zone', async (t) => {
  const f = await setup(t);
  await f.run({
    action: 'update_schedule',
    startsAt: '2036-11-10T18:00:00+04:00',
    endsAt: '2036-11-10T18:00:00Z',
    timeZone: 'Asia/Dubai',
  });
  assert.deepEqual(f.campaign().lifecycle, {
    settlement: 'auto',
    startsAt: '2036-11-10T18:00:00+04:00',
    endsAt: '2036-11-10T22:00:00+04:00',
    timeZone: 'Asia/Dubai',
  });
  assert.equal(f.campaign().event.time, '6:00 PM');
});

test('whole free orders retain exact native promotion/cancellation and individual admissions use opaque read targets', async (t) => {
  const f = await setup(t);
  await f.run({
    action: 'upsert_ticket',
    fields: { name: 'Free admission', price: 0, capacity: 2 },
  });
  await f.run({ action: 'update_registration', state: 'open', capacity: 2 });
  const page = await owned(() => readEventRegistration(eventId));
  const ticket = (await owned(() => readEventTicketing(eventId))).settings
    .tickets[0];
  const input = {
    requestId: crypto.randomUUID(),
    manageToken: 'a'.repeat(64),
    name: 'Buyer',
    email: 'buyer@example.test',
    items: [{ ticketId: ticket.id, quantity: 2, answers: {}, attendees: [] }],
  };
  const order = await owned(() => registerEventOrder(page.slug, input));
  const list = await f.read('orders');
  assert.equal(list.orders[0].id, order.id);
  const receipt = await f.read('order', { targetId: order.id });
  assert.equal('onlineUrl' in receipt, false);
  assert.equal('manageToken' in receipt, false);
  const guest = (await owned(() => readEventGuests(eventId))).guests[0];
  assert.equal(
    (
      await f.execute(
        f.action({
          action: 'upsert_guest',
          targetId: guest.id,
          fields: { status: 'cancelled' },
        }),
      )
    ).status,
    'failed',
  );
  const guestData = await f.read('guests', { targetId: guest.id });
  const handle = guestData.guest.admissions[0].targetId;
  assert.notEqual(handle, guest.admissions[0].id);
  await f.run({
    action: 'check_in_guest',
    targetId: guest.id,
    admissionId: handle,
    undo: false,
  });
  assert.equal(
    (await owned(() => readEventGuests(eventId))).guests[0].checkedInCount,
    1,
  );
  const stale = await f.execute(
    f.action({
      action: 'check_in_guest',
      targetId: guest.id,
      admissionId: handle,
      undo: true,
    }),
  );
  assert.equal(stale.status, 'failed');
  const refreshed = await f.read('guests', { targetId: guest.id });
  await f.run({
    action: 'check_in_guest',
    targetId: guest.id,
    admissionId: refreshed.guest.admissions[0].targetId,
    undo: true,
  });
  await f.run({
    action: 'change_order_status',
    targetId: order.id,
    status: 'cancelled',
  });
  assert.equal(
    (await f.read('order', { targetId: order.id })).status,
    'cancelled',
  );
  f.hook(({ method, url }) =>
    method === 'GET' && url.endsWith('/orders/' + order.id)
      ? Response.json({ ...order, payment: { state: 'paid', amount: 1200 } })
      : null,
  );
  const paid = await f.execute(
    f.action({
      action: 'change_order_status',
      targetId: order.id,
      status: 'going',
    }),
  );
  assert.equal(paid.status, 'failed');
  assert.match(paid.summary, /Paid orders require/);
});

test('form copying maps owned ticket questions, creates receiver identities and preserves unrelated settings', async (t) => {
  const f = await setup(t);
  const sourceId = 'a0000000-0000-4000-8000-000000000004';
  await f.pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner','Source',$2,$3,1,now())",
    [sourceId, groupId, { ...f.campaign(), id: sourceId }],
  );
  const sourceTicket = {
    id: crypto.randomUUID(),
    name: 'Source admission',
    description: '',
    price: 0,
    capacity: 20,
    minPerOrder: 1,
    maxPerOrder: 10,
    opensAt: null,
    closesAt: null,
    hidden: false,
    accessCode: '',
    checkInOpensAt: null,
    checkInClosesAt: null,
  };
  const parentId = crypto.randomUUID();
  const childId = crypto.randomUUID();
  await owned(() =>
    saveEventTicketing(sourceId, {
      revision: 0,
      settings: {
        ...emptyTicketing(),
        tickets: [sourceTicket],
        questions: [
          {
            id: parentId,
            label: 'Need lunch?',
            type: 'single',
            required: true,
            options: ['Yes', 'No'],
            ticketIds: [sourceTicket.id],
            condition: null,
          },
          {
            id: childId,
            label: 'Dietary needs',
            type: 'text',
            required: false,
            options: [],
            ticketIds: [],
            condition: { questionId: parentId, equals: 'Yes' },
          },
        ],
      },
    }),
  );
  await f.run({
    action: 'update_ticketing',
    fields: {
      contactEmail: 'target@example.test',
      confirmationMessage: 'Target message',
    },
  });
  await f.run({
    action: 'copy_registration_form',
    sourceEventId: sourceId,
    mode: 'append',
    ticketMapping: [{ sourceTicketId: sourceTicket.id, targetTicketId: null }],
  });
  const saved = await owned(() => readEventTicketing(eventId));
  assert.equal(saved.settings.confirmationMessage, 'Target message');
  assert.equal(saved.settings.questions.length, 2);
  assert.notEqual(saved.settings.questions[0].id, parentId);
  assert.equal(
    saved.settings.questions[1].condition.questionId,
    saved.settings.questions[0].id,
  );
  assert.deepEqual(saved.settings.questions[0].ticketIds, []);
  const forbidden = await f.execute(
    f.action({
      action: 'copy_registration_form',
      sourceEventId: foreignEventId,
      mode: 'replace',
      ticketMapping: [],
    }),
  );
  assert.equal(forbidden.status, 'failed');
});

test('destructive item reviews name saved contents and retained task/profile drafts block preparation and late Confirm', async (t) => {
  const f = await setup(t);
  await f.run({
    action: 'upsert_task',
    fields: {
      title: 'Check the accessibility ramp',
      notes: 'North entrance only',
    },
  });
  const task = (await owned(() => readEventPlan(eventId))).plan.tasks[0];
  const draftKey = 'event-task-editor:' + eventId + ':' + task.id;
  f.context.cache.rememberState(draftKey, { notes: 'User is still editing' });
  assert.match(
    (await f.execute(f.action({ action: 'delete_task', targetId: task.id })))
      .summary,
    /unfinished native editor draft/,
  );
  assert.match(
    (
      await f.execute(
        f.action({
          action: 'apply_plan_template',
          kind: 'workshop',
          mode: 'replace',
        }),
      )
    ).summary,
    /unfinished native editor draft/,
  );
  f.context.cache.rememberState(draftKey, null);
  const deletion = f.action({ action: 'delete_task', targetId: task.id });
  const preview = await f.execute(deletion);
  assert.equal(preview.status, 'needs_confirmation');
  assert.match(preview.summary, /Check the accessibility ramp/);
  assert.match(preview.summary, /North entrance only/);
  f.context.cache.rememberState(draftKey, { notes: 'New late draft' });
  assert.equal((await f.execute(deletion, true)).status, 'failed');
  assert.equal(
    (await owned(() => readEventPlan(eventId))).plan.tasks.length,
    1,
  );
  f.context.cache.rememberState(draftKey, null);
  await f.run({
    action: 'upsert_agenda',
    fields: {
      title: 'Dinner',
      time: '19:00',
      duration: 45,
      notes: 'Serve guests at their seats',
    },
  });
  await f.run({
    action: 'upsert_expense',
    fields: { title: 'Accessible transport', estimated: 5000, actual: 4500 },
  });
  const plan = await owned(() => readEventPlan(eventId));
  const agendaReview = await f.execute(
    f.action({ action: 'delete_agenda', targetId: plan.plan.agenda[0].id }),
  );
  assert.match(agendaReview.summary, /Dinner/);
  assert.match(agendaReview.summary, /Serve guests at their seats/);
  const costReview = await f.execute(
    f.action({ action: 'delete_expense', targetId: plan.plan.expenses[0].id }),
  );
  assert.match(costReview.summary, /Accessible transport/);
  assert.match(costReview.summary, /CAD/);
  assert.match(costReview.summary, /45\.00/);
  f.context.cache.rememberState('organizer-draft:' + groupId, {
    profile: { name: 'Unsaved public name' },
  });
  assert.match(
    (
      await f.execute(
        f.action({
          action: 'update_organizer_profile',
          fields: { published: true },
        }),
      )
    ).summary,
    /unfinished native organizer profile draft/,
  );
  f.context.cache.rememberState('organizer-draft:' + groupId, null);
  const profileReview = f.action({
    action: 'update_organizer_profile',
    fields: { published: true },
  });
  assert.equal((await f.execute(profileReview)).status, 'needs_confirmation');
  f.context.cache.rememberState('organizer-write:' + groupId, {
    promise: Promise.resolve(),
  });
  assert.equal((await f.execute(profileReview, true)).status, 'failed');
  const before = f.writes().length;
  await f.run({
    action: 'update_plan',
    fields: { reflection: 'Retained notes '.repeat(200) },
  });
  const replace = await f.execute(
    f.action({
      action: 'apply_plan_template',
      kind: 'workshop',
      mode: 'replace',
    }),
  );
  assert.equal(replace.status, 'unavailable');
  assert.equal(f.offered.at(-1).control, 'plan');
  assert.equal(f.writes().length, before + 1);
});

test('registration never clears an unresolved saved cover through omission and rejects late native publication drafts', async (t) => {
  const f = await setup(t);
  await f.run({ action: 'update_registration', state: 'open' });
  const oldCover = 'c0000000-0000-4000-8000-000000000001';
  await f.pg.query(
    "UPDATE event_registrations SET snapshot=jsonb_set(snapshot,'{coverAssetId}',to_jsonb($2::text)) WHERE event_id=$1",
    [eventId, oldCover],
  );
  const before = f.writes().length;
  const omission = await f.execute(
    f.action({ action: 'update_registration', state: 'open' }),
  );
  assert.equal(omission.status, 'failed');
  assert.match(omission.summary, /explicit saved replacement|explicitly clear/);
  assert.equal(f.writes().length, before);
  assert.equal(
    (await owned(() => readEventRegistration(eventId))).snapshot.coverAssetId,
    oldCover,
  );
  const explicit = f.action({
    action: 'update_registration',
    state: 'open',
    clearCover: true,
  });
  assert.equal((await f.execute(explicit)).status, 'needs_confirmation');
  f.context.cache.rememberState('event-registration-editor:' + eventId, {
    capacity: '40',
    canvasId: '',
  });
  assert.equal((await f.execute(explicit, true)).status, 'failed');
  assert.equal(
    (await owned(() => readEventRegistration(eventId))).snapshot.coverAssetId,
    oldCover,
  );
  f.context.cache.rememberState('event-registration-editor:' + eventId, null);
  await f.run({
    action: 'update_registration',
    state: 'open',
    clearCover: true,
  });
  assert.equal(
    (await owned(() => readEventRegistration(eventId))).snapshot.coverAssetId,
    null,
  );
});

test('native exports produce actual formula-safe files and report only browser-started downloads', async (t) => {
  const f = await setup(t);
  await f.run({
    action: 'upsert_guest',
    fields: {
      name: '=SUM(A1)',
      email: 'person@example.test',
      notes: 'Private guest notes',
    },
  });
  await f.run({
    action: 'upsert_agenda',
    fields: { title: '@Welcome', time: '09:00', duration: 30, dayOffset: 1 },
  });
  const oldDocument = globalThis.document;
  const blobs = new Map();
  const anchors = [];
  const create = URL.createObjectURL.bind(URL);
  t.mock.method(URL, 'createObjectURL', (blob) => {
    const url = create(blob);
    blobs.set(url, blob);
    return url;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const exportDocument = {
    createElement: (_tag) => ({
      click() {
        anchors.push({ href: this.href, name: this.download });
      },
    }),
  };
  globalThis.document = exportDocument;
  t.after(() => {
    globalThis.document = oldDocument;
  });
  for (const section of ['guests', 'agenda', 'plan', 'reports', 'finance']) {
    const result = await f.run({
      action: 'export',
      section,
      ...(section === 'finance' ? { mode: 'test' } : {}),
    });
    assert.match(result.summary, /Browser download started/);
    assert.match(result.summary, /not verified/);
  }
  assert.equal(anchors.length, 5);
  const guests = await blobs.get(anchors[0].href).text();
  assert.match(guests, /'=SUM\(A1\)/);
  assert.match(guests, /Private guest notes/);
  const agenda = await blobs.get(anchors[1].href).text();
  assert.match(agenda, /'@Welcome/);
  assert.match(agenda, /"2","09:00"/);
  assert.equal(
    JSON.parse(await blobs.get(anchors[2].href).text()).agenda[0].dayOffset,
    1,
  );
  assert.match(await blobs.get(anchors[3].href).text(), /Registrations/);
  assert.match(await blobs.get(anchors[4].href).text(), /Confirmed collected/);
  t.mock.timers.tick(30000);
});
