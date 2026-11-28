import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { migrate } from '../scripts/migrate-postgres.mjs';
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
const { campaignSchema } = await import('../lib/validation.ts');
const { canPersistDesign, withSubmittedDesign } =
  await import('../lib/workspace.ts');
const { eventSchedule } = await import('../lib/event-schedule.ts');
const { emptyEventPlan } = await import('../lib/event-operations.ts');
const { emptyTicketing } = await import('../lib/event-ticketing.ts');
const copy = await import('../lib/event-copy.ts');
const store = await import('../lib/event-copy-store.ts');
const operations = await import('../lib/event-operations-store.ts');
const ticketingStore = await import('../lib/event-ticketing-store.ts');
const route = await import('../app/api/events/[id]/copy/route.ts');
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
const asOwner = (fn) => runAsUser(owner, fn);
const eventId = 'a0000000-0000-4000-8000-000000000001';
const groupId = 'a0000000-0000-4000-8000-000000000002';
const teamId = 'a0000000-0000-4000-8000-000000000003';
const assetId = 'a0000000-0000-4000-8000-000000000004';
const secondAssetId = 'a0000000-0000-4000-8000-000000000005';
const unsentAssetId = 'a0000000-0000-4000-8000-000000000006';
const context = { params: Promise.resolve({ id: eventId }) };
const get = () =>
  new Request('https://studio.example/api/events/' + eventId + '/copy');
const post = (body) =>
  new Request(get().url, {
    method: 'POST',
    headers: {
      Origin: 'https://studio.example',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

function poster(asset) {
  return {
    version: 1,
    renderMode: 'image',
    background: '#ffffff',
    preparedFormats: ['portrait'],
    layers: [
      {
        id: crypto.randomUUID(),
        name: 'Old event on October 1',
        type: 'image',
        role: 'artwork',
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        color: '#ffffff',
        src: '/api/assets/' + asset,
      },
    ],
    overrides: {},
  };
}
async function setup(t, { configured = true, posters = true } = {}) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  state.env = {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('No network or paid provider calls in event copy tests');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    state.files.clear();
    await pg.close();
  });
  const document = poster(assetId);
  const secondDocument = poster(secondAssetId);
  const source = campaignSchema.parse({
    ...blankCampaign('Original event', groupId),
    id: eventId,
    teamId,
    revision: 7,
    updatedAt: '2026-10-01T00:00:00.000Z',
    brief: 'Old event on October 1 at 6 PM',
    event: {
      title: 'Old title',
      organizer: 'Northstar',
      date: 'October 1',
      time: '6 PM',
      venue: 'Garden Hall',
      description: 'A dinner for neighbours',
      website: 'https://example.test',
    },
    eventLocation: {
      address: {
        label: 'Garden Hall',
        lat: 53.5444,
        lng: -113.4909,
        placeId: 'owned-place',
      },
      lat: 53.5448,
      lng: -113.4905,
    },
    lifecycle: {
      startsAt: '2026-10-01T18:00:00-06:00',
      endsAt: '2026-10-02T01:00:00-06:00',
      timeZone: 'America/Edmonton',
      settlement: 'settled',
    },
    pinned: true,
    archived: false,
    settled: true,
    organizationOverrides: {
      brandBrief: 'Use orange',
      connectedAccountIds: ['old-social-account'],
    },
    ...(posters
      ? {
          document,
          canvases: [
            {
              id: 'source-poster',
              name: 'First poster',
              format: 'portrait',
              document,
            },
            {
              id: 'second-poster',
              name: 'Another size',
              format: 'portrait',
              document: secondDocument,
              sourceCanvasId: 'source-poster',
              generation: {
                pipeline: 'runware',
                timings: {},
                jobId: crypto.randomUUID(),
              },
            },
          ],
          activeCanvasId: 'source-poster',
          canvasFormat: 'portrait',
          carouselGroups: [
            {
              id: 'old-carousel',
              name: 'Announcement',
              canvasIds: ['source-poster', 'second-poster'],
            },
          ],
          messages: [
            {
              id: 'old-message',
              role: 'user',
              text: 'Old wording',
              canvasIds: ['source-poster'],
            },
          ],
        }
      : {}),
    captions: { old: 'Old caption' },
    captionBases: { old: 'old-basis' },
    destinations: [
      {
        id: 'old-destination',
        accountId: 'old-social-account',
        platform: 'instagram',
        name: 'Old account',
        placement: 'post',
        format: 'portrait',
        caption: 'Old caption',
      },
    ],
    composerDraft: 'Unsent draft',
    attachments: [{ url: '/api/assets/' + unsentAssetId, name: 'Unsent' }],
    generation: {
      pipeline: 'runware',
      timings: { image_ms: 100 },
      jobId: crypto.randomUUID(),
      recovery: {
        kind: 'concept',
        brief: 'Recover old work',
        feedback: '',
        reviewed: [],
        reflow: false,
      },
    },
  });
  const plan = {
    ...emptyEventPlan(),
    kind: 'workshop',
    goal: 'Teach neighbours',
    target: 80,
    currency: 'CAD',
    reflection: 'Last event outcomes',
    tasks: ['done', 'in_progress', 'todo'].map((status, index) => ({
      id: crypto.randomUUID(),
      title: 'Task ' + index,
      phase: 'prepare',
      done: status === 'done',
      status,
      due: '2026-10-01',
      owner: 'Alex',
      notes: 'Keep these notes',
    })),
    agenda: [
      {
        id: crypto.randomUUID(),
        title: 'Welcome',
        time: '01:15',
        dayOffset: 1,
        duration: 15,
        owner: 'Alex',
        notes: 'Keep running order',
        done: true,
      },
    ],
    expenses: [
      {
        id: crypto.randomUUID(),
        title: 'Venue',
        estimated: 12000,
        actual: 13000,
        paid: true,
      },
    ],
  };
  const ticketId = crypto.randomUUID();
  const questionId = crypto.randomUUID();
  const ticketing = {
    ...emptyTicketing(),
    tickets: [
      {
        id: ticketId,
        name: 'Dinner ticket',
        description: 'A seat',
        price: 2500,
        capacity: 80,
        minPerOrder: 1,
        maxPerOrder: 4,
        opensAt: '2026-09-01T00:00:00Z',
        closesAt: '2026-10-01T00:00:00Z',
        hidden: true,
        accessCode: 'invite',
        checkInOpensAt: '2026-10-01T00:00:00Z',
        checkInClosesAt: '2026-10-02T00:00:00Z',
      },
    ],
    questions: [
      {
        id: questionId,
        label: 'Diet',
        type: 'single',
        options: ['Other', 'Standard'],
        required: true,
        ticketIds: [ticketId],
        condition: null,
      },
      {
        id: crypto.randomUUID(),
        label: 'Describe your diet',
        type: 'paragraph',
        options: [],
        required: false,
        ticketIds: [ticketId],
        condition: { questionId, equals: 'Other' },
      },
    ],
    faqs: [
      { id: crypto.randomUUID(), question: 'Parking?', answer: 'At the hall' },
    ],
    agenda: [
      {
        id: crypto.randomUUID(),
        time: '6 PM',
        title: 'Welcome',
        description: 'Meet your neighbours',
      },
    ],
    confirmationMessage: 'Bring your ticket',
    contactEmail: 'host@example.test',
    refundPolicy: '7_days',
    allowEdits: false,
    collectAttendees: true,
    opensAt: '2026-09-01T00:00:00Z',
    closesAt: '2026-10-01T00:00:00Z',
    startsAt: '2026-10-01T18:00:00-06:00',
    endsAt: '2026-10-02T01:00:00-06:00',
    timeZone: 'America/Edmonton',
    listing: 'public',
    category: 'Community',
    tags: ['Neighbours'],
    waitlistLimit: 20,
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar','2026-10-01')",
    [groupId],
  );
  await pg.query(
    "INSERT INTO organizer_payment_accounts(organization_id,owner_id,mode,account_id,state,label) VALUES($1,'owner','test','acct_owner_fixture','connected','Organizer account')",
    [groupId],
  );
  await pg.query(
    "INSERT INTO event_teams(id,owner_id,organization_id,name,updated_at) VALUES($1,'owner',$2,'Hosts','2026-10-01')",
    [teamId, groupId],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,7,$5)",
    [eventId, source.name, groupId, source, source.updatedAt],
  );
  await pg.query(
    "INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES('source-revision',$1,7,$2,$3)",
    [eventId, source, source.updatedAt],
  );
  await pg.query(
    "INSERT INTO event_conversation_messages(event_id,owner_id,message_id,message) VALUES($1,'owner','history',$2)",
    [
      eventId,
      { id: 'history', role: 'assistant', text: 'Historical response' },
    ],
  );
  for (const asset of [assetId, secondAssetId]) {
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,state) VALUES($1,'owner','ready')",
      [asset],
    );
    state.files.set(asset, { customMetadata: { ownerId: 'owner' } });
  }
  if (configured) {
    await pg.query(
      "INSERT INTO event_plans(event_id,owner_id,revision,payload) VALUES($1,'owner',3,$2)",
      [eventId, plan],
    );
    await pg.query(
      "INSERT INTO event_registrations(event_id,owner_id,slug,revision,state,capacity,snapshot,design_revision,ticketing,ticketing_revision) VALUES($1,'owner',$2,4,'open',80,$3,7,$4,5)",
      [
        eventId,
        crypto.randomUUID(),
        { title: 'Public old event', endsAt: '2099-10-01T00:00:00Z' },
        ticketing,
      ],
    );
    await pg.query(
      "INSERT INTO event_link_aliases(slug,event_id,owner_id) VALUES('old-event',$1,'owner')",
      [eventId],
    );
    await pg.query(
      "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,source,checked_in_at) VALUES($1,$2,'owner','Sam','sam@example.test',2,'going','manual',now())",
      [crypto.randomUUID(), eventId],
    );
  }
  return { pg, db, source, plan, ticketing };
}
const requestFor = async (patch = {}) => ({
  requestId: crypto.randomUUID(),
  name: 'Next gathering',
  includePosters: true,
  revisions: (await asOwner(() => store.readEventCopy(eventId))).revisions,
  ...patch,
});
const create = (request) =>
  asOwner(() => store.createEventCopy(eventId, request));
const isStatus = (status) => (error) => error.status === status;
async function privateSnapshot(pg) {
  const tables = [
    'campaigns',
    'revisions',
    'event_plans',
    'event_registrations',
    'event_guests',
    'event_conversation_messages',
    'event_link_aliases',
    'organizer_payment_accounts',
  ];
  const results = {};
  for (const table of tables)
    results[table] = (
      await pg.query(
        'SELECT row_to_json(t) AS value FROM ' +
          table +
          ' t ORDER BY row_to_json(t)::text',
      )
    ).rows;
  return results;
}

test('preview reads all four revisions and counts without creating registration records', async (t) => {
  const { pg } = await setup(t, { configured: false, posters: false });
  const before = await privateSnapshot(pg);
  const preview = await asOwner(() => store.readEventCopy(eventId));
  assert.deepEqual(preview.source, {
    id: eventId,
    name: 'Original event',
    organizationId: groupId,
    organizationName: 'Northstar',
    teamId,
    teamName: 'Hosts',
  });
  assert.deepEqual(preview.revisions, {
    event: 7,
    plan: 0,
    registration: 0,
    ticketing: 0,
  });
  assert.deepEqual(preview.counts, {
    posters: 0,
    tasks: 0,
    agenda: 0,
    budgetItems: 0,
    tickets: 0,
    questions: 0,
    faqs: 0,
    pageAgenda: 0,
  });
  assert.deepEqual(await privateSnapshot(pg), before);
  const result = await create(await requestFor({ includePosters: false }));
  assert.equal(canPersistDesign(result.campaign), true);
  assert.equal(
    withSubmittedDesign({ designs: [], campaigns: [] }, result.campaign)
      .designs[0].id,
    result.campaign.id,
  );
  assert.deepEqual(result.campaign.messages, []);
  assert.deepEqual(result.campaign.document.layers, []);
  assert.deepEqual(
    (await asOwner(() => operations.readEventPlan(result.campaign.id))).plan,
    emptyEventPlan(),
  );
});

test('full setup copy resets outcomes and schedules, remaps references, and leaves source records unchanged', async (t) => {
  const { pg, source, plan, ticketing } = await setup(t);
  const before = await privateSnapshot(pg);
  const preview = await asOwner(() => store.readEventCopy(eventId));
  assert.deepEqual(preview.revisions, {
    event: 7,
    plan: 3,
    registration: 4,
    ticketing: 5,
  });
  assert.deepEqual(preview.counts, {
    posters: 2,
    tasks: 3,
    agenda: 1,
    budgetItems: 1,
    tickets: 1,
    questions: 2,
    faqs: 1,
    pageAgenda: 1,
  });
  const result = await create(await requestFor());
  const campaign = result.campaign;
  assert.equal(result.replayed, false);
  assert.notEqual(campaign.id, eventId);
  assert.equal(campaign.name, 'Next gathering');
  assert.deepEqual(campaign.event, {
    ...source.event,
    title: 'Next gathering',
    date: '',
    time: '',
  });
  assert.deepEqual(campaign.eventLocation, source.eventLocation);
  assert.deepEqual(campaign.lifecycle, {
    startsAt: null,
    timeZone: 'America/Edmonton',
    settlement: 'auto',
  });
  assert.deepEqual(eventSchedule(campaign, ticketing), {
    startsAt: null,
    endsAt: null,
    timeZone: 'America/Edmonton',
  });
  assert.equal(campaign.campaignId, groupId);
  assert.equal(campaign.teamId, teamId);
  assert.deepEqual(
    [campaign.pinned, campaign.archived, campaign.settled],
    [false, false, false],
  );
  assert.equal(campaign.brief, '');
  assert.deepEqual(campaign.messages, []);
  assert.deepEqual(campaign.destinations, []);
  assert.deepEqual(campaign.captions, {});
  assert.deepEqual(campaign.organizationOverrides, {
    brandBrief: 'Use orange',
  });
  for (const field of [
    'captionBases',
    'shareDraft',
    'carouselGroups',
    'generation',
    'composerDraft',
    'attachments',
    'imageComments',
    'eventUpdates',
    'brandSelection',
  ])
    assert.equal(campaign[field], undefined, field);
  assert.equal(campaign.canvases.length, 2);
  assert.equal(campaign.canvases[1].sourceCanvasId, campaign.canvases[0].id);
  assert.equal(campaign.activeCanvasId, campaign.canvases[0].id);
  for (let i = 0; i < campaign.canvases.length; i++) {
    assert.notEqual(campaign.canvases[i].id, source.canvases[i].id);
    assert.equal(campaign.canvases[i].generation, undefined);
    const copiedLayer = campaign.canvases[i].document.layers[0];
    assert.notEqual(copiedLayer.id, source.canvases[i].document.layers[0].id);
    assert.deepEqual(
      { ...copiedLayer, id: source.canvases[i].document.layers[0].id },
      source.canvases[i].document.layers[0],
    );
  }
  const copiedPlan = await asOwner(() => operations.readEventPlan(campaign.id));
  assert.equal(copiedPlan.revision, 1);
  assert.deepEqual(
    [copiedPlan.plan.goal, copiedPlan.plan.target, copiedPlan.plan.kind],
    ['Teach neighbours', 80, 'workshop'],
  );
  assert.equal(copiedPlan.plan.reflection, '');
  for (const [i, task] of copiedPlan.plan.tasks.entries()) {
    assert.notEqual(task.id, plan.tasks[i].id);
    assert.deepEqual(
      {
        ...task,
        id: plan.tasks[i].id,
        done: plan.tasks[i].done,
        due: plan.tasks[i].due,
        status: plan.tasks[i].status,
      },
      plan.tasks[i],
    );
    assert.deepEqual([task.done, task.status, task.due], [false, 'todo', null]);
  }
  assert.deepEqual(
    { ...copiedPlan.plan.agenda[0], id: plan.agenda[0].id, done: true },
    plan.agenda[0],
  );
  assert.notEqual(copiedPlan.plan.agenda[0].id, plan.agenda[0].id);
  assert.equal(copiedPlan.plan.agenda[0].done, false);
  assert.deepEqual(copiedPlan.plan.expenses[0], {
    ...plan.expenses[0],
    id: copiedPlan.plan.expenses[0].id,
    actual: null,
    paid: false,
  });
  assert.notEqual(copiedPlan.plan.expenses[0].id, plan.expenses[0].id);
  const registration = (
    await pg.query('SELECT * FROM event_registrations WHERE event_id=$1', [
      campaign.id,
    ])
  ).rows[0];
  assert.deepEqual(
    [
      registration.state,
      registration.capacity,
      registration.registered,
      registration.guest_count,
      registration.snapshot,
      registration.design_revision,
      registration.public_slug,
    ],
    ['draft', 80, 0, 0, null, null, null],
  );
  assert.notEqual(
    registration.slug,
    (
      await pg.query('SELECT slug FROM event_registrations WHERE event_id=$1', [
        eventId,
      ])
    ).rows[0].slug,
  );
  assert.match(registration.slug, /^[a-f0-9-]{36}$/);
  const settings = (
    await asOwner(() => ticketingStore.readEventTicketing(campaign.id))
  ).settings;
  assert.notEqual(settings.tickets[0].id, ticketing.tickets[0].id);
  assert.deepEqual(settings.questions[0].ticketIds, [settings.tickets[0].id]);
  assert.deepEqual(settings.questions[1].condition, {
    questionId: settings.questions[0].id,
    equals: 'Other',
  });
  for (const field of ['tickets', 'questions', 'faqs', 'agenda'])
    for (let i = 0; i < settings[field].length; i++)
      assert.notEqual(settings[field][i].id, ticketing[field][i].id);
  assert.deepEqual(
    [settings.opensAt, settings.closesAt, settings.startsAt, settings.endsAt],
    [null, null, null, null],
  );
  assert.deepEqual(
    [
      settings.tickets[0].opensAt,
      settings.tickets[0].closesAt,
      settings.tickets[0].checkInOpensAt,
      settings.tickets[0].checkInClosesAt,
    ],
    [null, null, null, null],
  );
  assert.equal(settings.listing, 'unlisted');
  for (const field of [
    'currency',
    'refundPolicy',
    'confirmationMessage',
    'contactEmail',
    'allowEdits',
    'collectAttendees',
    'category',
    'tags',
    'waitlistLimit',
  ])
    assert.deepEqual(settings[field], ticketing[field], field);
  for (const table of [
    'event_guests',
    'event_conversation_messages',
    'event_link_aliases',
    'event_orders',
    'event_payments',
    'event_payment_holds',
    'studio_agent_run_entries',
  ]) {
    assert.equal(
      (
        await pg.query(
          'SELECT count(*)::integer AS n FROM ' + table + ' WHERE event_id=$1',
          [campaign.id],
        )
      ).rows[0].n,
      0,
      table,
    );
  }
  assert.equal(
    (
      await pg.query(
        'SELECT count(*)::integer AS n FROM event_refund_requests r JOIN event_orders o ON o.id=r.order_id WHERE o.event_id=$1',
        [campaign.id],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await pg.query(
        'SELECT count(*)::integer AS n FROM revisions WHERE campaign_id=$1',
        [campaign.id],
      )
    ).rows[0].n,
    1,
  );
  for (const [table, rows] of Object.entries(before)) {
    const after = (await privateSnapshot(pg))[table];
    for (const row of rows)
      assert.ok(
        after.some(
          (candidate) => JSON.stringify(candidate) === JSON.stringify(row),
        ),
        table,
      );
  }
  const saved = await asOwner(() =>
    operations.saveEventPlan(campaign.id, {
      revision: 1,
      plan: { ...copiedPlan.plan, goal: 'New goal' },
    }),
  );
  assert.equal(saved.plan.goal, 'New goal');
  assert.equal(saved.revision, 2);
});

test('posters can be omitted without validating abandoned references or reusing a poster ID', async (t) => {
  const { pg } = await setup(t);
  state.files.clear();
  await pg.exec("UPDATE stored_assets SET state='pending'");
  const result = await create(await requestFor({ includePosters: false }));
  assert.deepEqual(result.campaign.document, blankCampaign().document);
  assert.equal(result.campaign.canvases, undefined);
  assert.deepEqual(copy.eventCopyAssetIds(result.campaign), []);
  assert.equal(result.campaign.attachments, undefined);
});

test('exact replay survives source deletion, returns current copy edits, and rejects changed canonical requests', async (t) => {
  const { pg } = await setup(t);
  const request = await requestFor();
  const first = await create(request);
  await pg.query(
    "UPDATE campaigns SET name='Edited copy',payload=jsonb_set(payload,'{name}','\"Edited copy\"'),revision=revision+1 WHERE id=$1",
    [first.campaign.id],
  );
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  state.files.clear();
  const replay = await create(request);
  assert.equal(replay.replayed, true);
  assert.equal(replay.campaign.id, first.campaign.id);
  assert.equal(replay.campaign.name, 'Edited copy');
  assert.equal(replay.campaign.revision, 2);
  for (const patch of [
    { name: 'Different copy' },
    { includePosters: false },
    { revisions: { ...request.revisions, plan: 99 } },
  ])
    await assert.rejects(create({ ...request, ...patch }), isStatus(409));
  await assert.rejects(
    asOwner(() => store.createEventCopy('other-source', request)),
    isStatus(409),
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM campaigns')).rows[0].n,
    1,
  );
  await pg.query('DELETE FROM campaigns WHERE id=$1', [first.campaign.id]);
  await assert.rejects(
    create(request),
    (error) => error.status === 409 && /deleted/.test(error.message),
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM campaigns')).rows[0].n,
    0,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_copy_requests'))
      .rows[0].n,
    1,
  );
  await pg.exec(
    "DELETE FROM stored_assets WHERE owner_id='owner'; DELETE FROM studio_users WHERE id='owner'",
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_copy_requests'))
      .rows[0].n,
    0,
  );
});

test('each source revision is rechecked after preparation and no partial records survive', async (t) => {
  const { pg, db } = await setup(t);
  for (const [name, update] of [
    ['event', 'UPDATE campaigns SET revision=revision+1 WHERE id=$1'],
    ['plan', 'UPDATE event_plans SET revision=revision+1 WHERE event_id=$1'],
    [
      'registration',
      'UPDATE event_registrations SET revision=revision+1 WHERE event_id=$1',
    ],
    [
      'ticketing',
      'UPDATE event_registrations SET ticketing_revision=ticketing_revision+1 WHERE event_id=$1',
    ],
  ]) {
    const request = await requestFor();
    const original = db.transport.query.bind(db.transport);
    db.transport.query = async (query) => {
      if (query.text.includes('irsal_copy_event') && query.values[5]) {
        db.transport.query = original;
        await pg.query(update, [eventId]);
      }
      return original(query);
    };
    await assert.rejects(
      create(request),
      (error) => error.status === 409 && /changed/.test(error.message),
      name,
    );
    assert.equal(
      (await pg.query('SELECT count(*)::integer AS n FROM campaigns')).rows[0]
        .n,
      1,
      name,
    );
    assert.equal(
      (await pg.query('SELECT count(*)::integer AS n FROM event_copy_requests'))
        .rows[0].n,
      0,
      name,
    );
  }
});

test('owner, archived, organization, team and generation guards reject unavailable source setup', async (t) => {
  const { pg, db } = await setup(t);
  const request = await requestFor();
  assert.equal((await route.GET(get(), context)).status, 401);
  await assert.rejects(
    runAsUser(foreign, () => store.readEventCopy(eventId)),
    isStatus(404),
  );
  await assert.rejects(
    runAsUser(foreign, () => store.createEventCopy(eventId, request)),
    isStatus(404),
  );
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
    [eventId],
  );
  await assert.rejects(
    asOwner(() => store.readEventCopy(eventId)),
    isStatus(409),
  );
  await assert.rejects(create(request), isStatus(409));
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','false') WHERE id=$1",
    [eventId],
  );
  const mutateAtWrite = async (mutation) => {
    const original = db.transport.query.bind(db.transport);
    db.transport.query = async (query) => {
      if (query.text.includes('irsal_copy_event') && query.values[5]) {
        db.transport.query = original;
        await mutation();
      }
      return original(query);
    };
    await assert.rejects(create(request), isStatus(409));
  };
  await mutateAtWrite(() =>
    pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [groupId]),
  );
  await pg.query('UPDATE campaign_groups SET archived=0 WHERE id=$1', [
    groupId,
  ]);
  await mutateAtWrite(() =>
    pg.query(
      "UPDATE campaigns SET payload=jsonb_set(payload,'{teamId}','null') WHERE id=$1",
      [eventId],
    ),
  );
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{teamId}',to_jsonb($2::text)) WHERE id=$1",
    [eventId, teamId],
  );
  await mutateAtWrite(() =>
    pg.query(
      "INSERT INTO generation_jobs(id,request_id,owner_id,design_id,origin,request_payload,source_payload) VALUES('pending','pending','owner',$1,'https://studio.example','{}','{}')",
      [eventId],
    ),
  );
  await assert.rejects(
    asOwner(() => store.readEventCopy(eventId)),
    (error) => error.status === 409 && /poster request/.test(error.message),
  );
  await pg.exec(
    "UPDATE generation_jobs SET consumed_at=now() WHERE id='pending'",
  );
  await pg.exec("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  await assert.rejects(create(request), isStatus(409));
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM campaigns')).rows[0].n,
    1,
  );
});

test('owned artwork must be registered ready with owner-matching R2 metadata and transaction-time readiness', async (t) => {
  const { pg, db } = await setup(t);
  const request = await requestFor();
  state.files.set(assetId, { customMetadata: { ownerId: 'team' } });
  await assert.rejects(create(request), isStatus(404));
  state.files.set(assetId, { customMetadata: { ownerId: 'owner' } });
  await pg.query("UPDATE stored_assets SET state='pending' WHERE key=$1", [
    assetId,
  ]);
  await assert.rejects(create(request), isStatus(404));
  await pg.query(
    "UPDATE stored_assets SET state='ready',owner_id='team' WHERE key=$1",
    [assetId],
  );
  await assert.rejects(create(request), isStatus(404));
  await pg.query("UPDATE stored_assets SET owner_id='owner' WHERE key=$1", [
    assetId,
  ]);
  state.files.delete(assetId);
  await assert.rejects(create(request), isStatus(404));
  state.files.set(assetId, { customMetadata: { ownerId: 'owner' } });
  const original = db.transport.query.bind(db.transport);
  db.transport.query = async (query) => {
    if (query.text.includes('irsal_copy_event') && query.values[5]) {
      db.transport.query = original;
      await pg.query("UPDATE stored_assets SET state='pending' WHERE key=$1", [
        assetId,
      ]);
    }
    return original(query);
  };
  await assert.rejects(create(request), isStatus(404));
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_copy_requests'))
      .rows[0].n,
    0,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM campaigns')).rows[0].n,
    1,
  );
});

test('a failure after every child record insertion rolls back event, revision, plan, registration and receipt', async (t) => {
  const { pg } = await setup(t);
  const before = await privateSnapshot(pg);
  await pg.exec(
    "CREATE FUNCTION reject_event_copy_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected final-write failure'; END $$; CREATE TRIGGER reject_copy BEFORE INSERT ON event_copy_requests FOR EACH ROW EXECUTE FUNCTION reject_event_copy_receipt()",
  );
  await assert.rejects(
    create(await requestFor()),
    (error) =>
      error.status === 409 &&
      /Injected final-write failure/.test(error.message),
  );
  assert.deepEqual(await privateSnapshot(pg), before);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_copy_requests'))
      .rows[0].n,
    0,
  );
});

test('copy route validates bounded exact request bodies and returns a reusable result', async (t) => {
  await setup(t);
  const previewResponse = await asOwner(() => route.GET(get(), context));
  assert.equal(previewResponse.status, 200);
  const preview = copy.eventCopyPreviewSchema.parse(
    await previewResponse.json(),
  );
  const request = {
    requestId: crypto.randomUUID(),
    name: '  A new event  ',
    includePosters: false,
    revisions: preview.revisions,
  };
  for (const patch of [
    { name: ' ' },
    { name: 'a'.repeat(151) },
    { requestId: 'bad' },
    { includePosters: 'yes' },
    { revisions: { ...request.revisions, plan: -1 } },
    { ownerId: 'team' },
  ]) {
    const response = await asOwner(() =>
      route.POST(post({ ...request, ...patch }), context),
    );
    assert.equal(response.status, 400);
  }
  const response = await asOwner(() => route.POST(post(request), context));
  assert.equal(response.status, 200);
  const result = copy.eventCopyResultSchema.parse(await response.json());
  assert.equal(result.campaign.name, 'A new event');
  assert.equal(result.replayed, false);
  const replay = await asOwner(() =>
    route.POST(post({ ...request, name: 'A new event' }), context),
  );
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).replayed, true);
});

test('legacy poster layer dependencies remap without mutating its complete saved document', () => {
  const source = blankCampaign('Source', groupId);
  source.document.layers = [
    {
      id: 'title',
      name: 'Title',
      type: 'text',
      role: 'title',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      color: '#ffffff',
      text: 'Old wording',
    },
    {
      id: 'decoration',
      name: 'Decoration',
      type: 'rect',
      role: 'decoration',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      color: '#ffffff',
      textFieldFor: ['title'],
      attachment: { textId: 'title', kind: 'highlight' },
    },
  ];
  source.document.overrides.story = structuredClone(source.document.layers);
  const before = structuredClone(source);
  const result = copy.copyEventSetup({
    source,
    plan: emptyEventPlan(),
    ticketing: emptyTicketing(),
    request: {
      requestId: crypto.randomUUID(),
      name: 'Copy',
      includePosters: true,
      revisions: { event: 1, plan: 0, registration: 0, ticketing: 0 },
    },
  });
  const layers = result.campaign.document.layers;
  assert.notEqual(layers[0].id, 'title');
  assert.deepEqual(layers[1].textFieldFor, [layers[0].id]);
  assert.equal(layers[1].attachment.textId, layers[0].id);
  assert.equal(result.campaign.document.overrides.story[0].id, layers[0].id);
  assert.equal(layers[0].text, 'Old wording');
  assert.deepEqual(source, before);
});

test('concurrent exact requests create one event and request IDs remain private to each owner', async (t) => {
  const { pg, source } = await setup(t);
  const request = await requestFor({ includePosters: false });
  const results = await Promise.all([create(request), create(request)]);
  assert.equal(results[0].campaign.id, results[1].campaign.id);
  assert.deepEqual(
    results
      .map((result) => result.replayed)
      .sort((a, b) => Number(a) - Number(b)),
    [false, true],
  );
  await assert.rejects(
    runAsUser(foreign, () => store.createEventCopy(eventId, request)),
    isStatus(404),
  );
  const foreignGroup = crypto.randomUUID();
  const foreignEvent = crypto.randomUUID();
  const foreignSource = {
    ...source,
    id: foreignEvent,
    campaignId: foreignGroup,
    teamId: null,
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'team','Other organization','2026-10-01')",
    [foreignGroup],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'team',$2,$3,$4,7,'2026-10-01')",
    [foreignEvent, foreignSource.name, foreignGroup, foreignSource],
  );
  const foreignPreview = await runAsUser(foreign, () =>
    store.readEventCopy(foreignEvent),
  );
  const foreignResult = await runAsUser(foreign, () =>
    store.createEventCopy(foreignEvent, {
      ...request,
      revisions: foreignPreview.revisions,
    }),
  );
  assert.notEqual(foreignResult.campaign.id, results[0].campaign.id);
  assert.equal(foreignResult.campaign.campaignId, foreignGroup);
  assert.equal(
    (
      await pg.query(
        'SELECT count(*)::integer AS n FROM event_copy_requests WHERE request_id=$1',
        [request.requestId],
      )
    ).rows[0].n,
    2,
  );
  const receipts = (await pg.query('SELECT * FROM event_copy_requests')).rows;
  for (const receipt of receipts) {
    assert.match(receipt.request_hash, /^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify(receipt).includes(request.name), false);
    assert.equal('canonical_request' in receipt, false);
  }
});

test('copy migration is checksummed and replay metadata grants only read/insert runtime access', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  try {
    await pg.exec('CREATE ROLE irsal_runtime; CREATE ROLE irsal_local_runtime');
    const client = {
      query: (text, values) =>
        values
          ? pg.query(text, values)
          : pg.exec(text).then((results) => results.at(-1)),
    };
    await migrate(client);
    await migrate(client);
    const migration = '0020_event_copy.sql';
    const sql = (
      await readFile(
        new URL('../db/postgres/' + migration, import.meta.url),
        'utf8',
      )
    ).replace(/\r\n/g, '\n');
    assert.equal(
      (
        await pg.query('SELECT sha256 FROM schema_migrations WHERE name=$1', [
          migration,
        ])
      ).rows[0].sha256,
      createHash('sha256').update(sql).digest('hex'),
    );
    for (const role of ['irsal_runtime', 'irsal_local_runtime']) {
      for (const privilege of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'TRUNCATE',
      ]) {
        assert.equal(
          (
            await pg.query(
              "SELECT has_table_privilege($1,'event_copy_requests',$2) AS allowed",
              [role, privilege],
            )
          ).rows[0].allowed,
          ['SELECT', 'INSERT'].includes(privilege),
          role + ' ' + privilege,
        );
      }
      assert.equal(
        (
          await pg.query(
            "SELECT has_function_privilege($1,'irsal_copy_event(text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text[])','EXECUTE') AS allowed",
            [role],
          )
        ).rows[0].allowed,
        true,
      );
    }
    assert.equal(
      (
        await pg.query(
          "SELECT has_function_privilege('public','irsal_copy_event(text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text[])','EXECUTE') AS allowed",
        )
      ).rows[0].allowed,
      false,
    );
    await pg.query(
      "UPDATE schema_migrations SET sha256='changed' WHERE name=$1",
      [migration],
    );
    await assert.rejects(
      migrate(client),
      /Applied migration changed: 0020_event_copy.sql/,
    );
  } finally {
    await pg.close();
  }
});
