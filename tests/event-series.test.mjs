import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { migrate } from '../scripts/migrate-postgres.mjs';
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
const { campaignSchema } = await import('../lib/validation.ts');
const { emptyEventPlan } = await import('../lib/event-operations.ts');
const { emptyTicketing } = await import('../lib/event-ticketing.ts');
const { readEventCopy } = await import('../lib/event-copy-store.ts');
const { saveEventRegistration } =
  await import('../lib/event-registration-store.ts');
const series = await import('../lib/event-series.ts');
const store = await import('../lib/event-series-store.ts');
const calendar = await import('../lib/event-series-calendar.ts');
const route = await import('../app/api/events/[id]/instances/route.ts');
const publicRoute =
  await import('../app/api/events/public/[slug]/series/route.ts');
const calendarRoute =
  await import('../app/api/events/public/[slug]/series/calendar/route.ts');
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
const owned = (work) => runAsUser(owner, work);
const eventId = 'a1000000-0000-4000-8000-000000000001';
const groupId = 'a1000000-0000-4000-8000-000000000002';
const context = { params: Promise.resolve({ id: eventId }) };
const post = (value) =>
  new Request('https://events.example/api/events/' + eventId + '/instances', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://events.example',
    },
    body: JSON.stringify(value),
  });
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('Provider calls are blocked in series tests.');
  };
  t.after(() => {
    state.db = null;
    globalThis.fetch = originalFetch;
  });
  const campaign = campaignSchema.parse({
    ...blankCampaign('Community workshop', groupId),
    id: eventId,
    revision: 3,
    event: {
      title: 'Community workshop',
      date: 'November 7',
      time: '10 AM',
      venue: 'Town Hall',
      description: 'Reviewed workshop',
      organizer: 'Northstar',
      website: '',
    },
    lifecycle: {
      startsAt: '2026-11-07T17:00:00.000Z',
      endsAt: '2026-11-07T18:00:00.000Z',
      timeZone: 'America/Denver',
      settlement: 'auto',
    },
    messages: [
      { id: crypto.randomUUID(), role: 'user', text: 'Private attendee notes' },
    ],
  });
  await pg.query(
    'INSERT INTO campaign_groups(id,owner_id,name,revision,updated_at) VALUES($1,$2,$3,1,now())',
    [groupId, owner.id, 'Northstar'],
  );
  await pg.query(
    'INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,3,now())',
    [eventId, owner.id, campaign.name, groupId, campaign],
  );
  const plan = {
    ...emptyEventPlan(),
    tasks: [
      {
        id: crypto.randomUUID(),
        title: 'Book space',
        phase: 'prepare',
        done: true,
        status: 'done',
        due: '2026-10-01',
        owner: 'Sam',
        notes: 'Keep setup notes',
      },
    ],
    expenses: [
      {
        id: crypto.randomUUID(),
        title: 'Venue',
        estimated: 10000,
        actual: 15000,
        paid: true,
      },
    ],
  };
  await pg.query(
    'INSERT INTO event_plans(event_id,owner_id,payload) VALUES($1,$2,$3)',
    [eventId, owner.id, plan],
  );
  const ticketing = {
    ...emptyTicketing(),
    tickets: [
      {
        id: crypto.randomUUID(),
        name: 'Admission',
        description: '',
        price: 0,
        capacity: 10,
        minPerOrder: 1,
        maxPerOrder: 2,
        opensAt: null,
        closesAt: null,
        hidden: false,
        accessCode: '',
        checkInOpensAt: null,
        checkInClosesAt: null,
      },
    ],
  };
  await pg.query(
    'INSERT INTO event_registrations(event_id,owner_id,slug,capacity,ticketing,ticketing_revision) VALUES($1,$2,$3,10,$4,1)',
    [eventId, owner.id, crypto.randomUUID(), ticketing],
  );
  const preview = await owned(() => readEventCopy(eventId));
  const request = series.eventSeriesRequestSchema.parse({
    requestId: crypto.randomUUID(),
    title: 'Winter workshops',
    mode: 'dates',
    timeZone: 'America/Denver',
    includePosters: false,
    revisions: preview.revisions,
    instances: series.generateSeriesSchedule({
      title: 'Workshop',
      firstStart: '2026-11-07T10:00',
      count: 3,
      duration: 60,
      interval: 10080,
    }),
  });
  return { pg, campaign, plan, ticketing, request };
}
async function publish(pg, campaign, listing = 'public') {
  await pg.query(
    "UPDATE event_registrations SET ticketing=jsonb_set(ticketing,'{listing}',to_jsonb($2::text)) WHERE event_id=$1",
    [campaign.id, listing],
  );
  const row = (
    await pg.query(
      'SELECT revision,ticketing_revision FROM event_registrations WHERE event_id=$1',
      [campaign.id],
    )
  ).rows[0];
  return owned(() =>
    saveEventRegistration(campaign.id, {
      revision: row.revision,
      designRevision: campaign.revision,
      ticketingRevision: row.ticketing_revision,
      state: 'open',
      capacity: 10,
      canvasId: null,
    }),
  );
}

test('local schedules keep wall time across DST and require an explicit ambiguous occurrence', () => {
  const base = {
    requestId: crypto.randomUUID(),
    title: 'Autumn',
    mode: 'dates',
    timeZone: 'America/Denver',
    includePosters: false,
    revisions: { event: 1, plan: 0, registration: 0, ticketing: 0 },
  };
  const rows = series.generateSeriesSchedule({
    title: 'Workshop',
    firstStart: '2026-10-31T10:00',
    count: 2,
    duration: 60,
    interval: 10080,
  });
  assert.deepEqual(
    series
      .resolveEventSeries({ ...base, instances: rows })
      .map((row) => row.startsAt),
    ['2026-10-31T16:00:00.000Z', '2026-11-07T17:00:00.000Z'],
  );
  const ambiguous = {
    name: 'Fall back',
    localStart: '2026-11-01T01:30',
    localEnd: '2026-11-01T02:30',
    startChoice: null,
    endChoice: null,
  };
  assert.throws(
    () => series.resolveEventSeries({ ...base, instances: [ambiguous] }),
    /occurs twice/,
  );
  assert.equal(
    series.resolveEventSeries({
      ...base,
      instances: [{ ...ambiguous, startChoice: '2026-11-01T08:30:00.000Z' }],
    })[0].startsAt,
    '2026-11-01T08:30:00.000Z',
  );
  assert.throws(
    () =>
      series.resolveEventSeries({
        ...base,
        instances: [
          {
            ...ambiguous,
            localStart: '2026-03-08T02:30',
            localEnd: '2026-03-08T04:00',
          },
        ],
      }),
    /does not exist/,
  );
  assert.throws(
    () =>
      series.generateSeriesSchedule({
        title: 'Bad',
        firstStart: '2026-02-30T10:00',
        count: 1,
        duration: 60,
        interval: 60,
      }),
    /valid first/,
  );
  assert.throws(
    () =>
      series.generateSeriesSchedule({
        title: 'Bad',
        firstStart: '2026-11-01T10:00',
        count: 25,
        duration: 60,
        interval: 60,
      }),
    /1 to 24/,
  );
  assert.throws(
    () =>
      series.resolveEventSeries({
        ...base,
        mode: 'timed-entry',
        instances: series.generateSeriesSchedule({
          title: 'Slot',
          firstStart: '2026-11-07T10:00',
          count: 2,
          duration: 60,
          interval: 30,
        }),
      }),
    /must not overlap/,
  );
});

test('authenticated instance API atomically creates linked unpublished setups with independent records', async (t) => {
  const { pg, request, ticketing } = await setup(t);
  assert.equal(
    (await route.GET(new Request('https://events.example'), context)).status,
    401,
  );
  assert.equal(
    (await runAsUser(foreign, () => route.POST(post(request), context))).status,
    404,
  );
  const response = await owned(() => route.POST(post(request), context));
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.replayed, false);
  assert.equal(result.campaigns.length, 3);
  assert.equal(result.series.instances.length, 3);
  assert.deepEqual(
    result.series.instances.map((row) => row.state),
    ['draft', 'draft', 'draft'],
  );
  for (const [index, campaign] of result.campaigns.entries()) {
    assert.equal(campaign.event.title, 'Workshop · ' + (index + 1));
    assert.equal(
      campaign.lifecycle.startsAt,
      [
        '2026-11-07T17:00:00.000Z',
        '2026-11-14T17:00:00.000Z',
        '2026-11-21T17:00:00.000Z',
      ][index],
    );
    assert.deepEqual(campaign.messages, []);
    const plan = (
      await pg.query('SELECT payload FROM event_plans WHERE event_id=$1', [
        campaign.id,
      ])
    ).rows[0].payload;
    assert.equal(plan.tasks[0].done, false);
    assert.equal(plan.tasks[0].status, 'todo');
    assert.equal(plan.tasks[0].due, null);
    assert.equal(plan.expenses[0].actual, null);
    const registration = (
      await pg.query('SELECT * FROM event_registrations WHERE event_id=$1', [
        campaign.id,
      ])
    ).rows[0];
    assert.equal(registration.snapshot, null);
    assert.equal(registration.registered, 0);
    assert.equal(registration.ticketing.listing, 'unlisted');
    assert.equal(registration.ticketing.tickets[0].capacity, 10);
    assert.notEqual(
      registration.ticketing.tickets[0].id,
      ticketing.tickets[0].id,
    );
  }
  const linked = await owned(() =>
    store.readEventSeries(result.campaigns[1].id),
  );
  assert.deepEqual(
    linked.series[0].instances.map((row) => row.eventId),
    result.campaigns.map((row) => row.id),
  );
  const replay = await owned(() => store.createEventSeries(eventId, request));
  assert.equal(replay.replayed, true);
  assert.deepEqual(
    replay.campaigns.map((row) => row.id),
    result.campaigns.map((row) => row.id),
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_series')).rows[0].n,
    1,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_guests')).rows[0].n,
    0,
  );
});

test('all source revisions and active ownership are enforced before any destination persists', async (t) => {
  const { pg, request } = await setup(t);
  for (const key of ['event', 'plan', 'registration', 'ticketing']) {
    const stale = {
      ...request,
      requestId: crypto.randomUUID(),
      revisions: { ...request.revisions, [key]: request.revisions[key] + 1 },
    };
    const response = await owned(() => route.POST(post(stale), context));
    assert.equal(response.status, 409, key);
  }
  const invalid = {
    ...request,
    instances: [request.instances[0], request.instances[0]],
  };
  assert.equal(
    (await owned(() => route.POST(post(invalid), context))).status,
    400,
  );
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    groupId,
  ]);
  assert.equal(
    (await owned(() => route.POST(post(request), context))).status,
    409,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM campaigns')).rows[0].n,
    1,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_series')).rows[0].n,
    0,
  );
});

test('a late batch failure rolls back all copies and canonical receipts, then the same request can succeed', async (t) => {
  const { pg, request } = await setup(t);
  await pg.exec(
    "CREATE FUNCTION reject_second_instance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.name='Workshop · 2' THEN RAISE EXCEPTION 'Forced second instance failure' USING ERRCODE='P0001'; END IF; RETURN NEW; END $$; CREATE TRIGGER reject_second_instance BEFORE INSERT ON campaigns FOR EACH ROW EXECUTE FUNCTION reject_second_instance()",
  );
  assert.equal(
    (await owned(() => route.POST(post(request), context))).status,
    409,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM campaigns')).rows[0].n,
    1,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_copy_requests'))
      .rows[0].n,
    0,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_series')).rows[0].n,
    0,
  );
  await pg.exec(
    'DROP TRIGGER reject_second_instance ON campaigns; DROP FUNCTION reject_second_instance()',
  );
  assert.equal(
    (await owned(() => route.POST(post(request), context))).status,
    201,
  );
});

test('canonical retry rejects changed details, survives source deletion and never replaces a deleted instance', async (t) => {
  const { pg, request } = await setup(t);
  const created = await owned(() => store.createEventSeries(eventId, request));
  assert.equal(
    (
      await owned(() =>
        route.POST(post({ ...request, title: 'Changed title' }), context),
      )
    ).status,
    409,
  );
  await pg.query(
    "UPDATE campaigns SET name='Edited destination',payload=jsonb_set(payload,'{name}','\"Edited destination\"'),revision=revision+1 WHERE id=$1",
    [created.campaigns[0].id],
  );
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  const replay = await owned(() => store.createEventSeries(eventId, request));
  assert.equal(replay.replayed, true);
  assert.equal(replay.campaigns[0].name, 'Edited destination');
  await pg.query('DELETE FROM campaigns WHERE id=$1', [
    created.campaigns[1].id,
  ]);
  assert.equal(
    (await owned(() => route.POST(post(request), context))).status,
    409,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM campaigns')).rows[0].n,
    2,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_series')).rows[0].n,
    1,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_series_instances'))
      .rows[0].n,
    2,
  );
});

test('public dates expose only reviewed public siblings, use aliases and isolate unpublished edits', async (t) => {
  const { pg, request, campaign } = await setup(t);
  const result = await owned(() => store.createEventSeries(eventId, request));
  const sourcePage = await publish(pg, campaign, 'unlisted');
  const pages = [];
  pages.push(await publish(pg, result.campaigns[0], 'unlisted'));
  pages.push(await publish(pg, result.campaigns[1], 'public'));
  const privateId = result.campaigns[2].id;
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{event,title}','\"Private changed title\"') WHERE id=$1",
    [result.campaigns[1].id],
  );
  await pg.query(
    "UPDATE event_registrations SET public_slug='winter-workshop' WHERE event_id=$1",
    [result.campaigns[1].id],
  );
  const feed = await store.readPublicEventSeries(pages[0].slug);
  assert.deepEqual(
    feed.events.map((row) => row.title),
    ['Workshop · 1', 'Workshop · 2'],
  );
  assert.equal(feed.events[1].urlSlug, 'winter-workshop');
  const serialized = JSON.stringify(feed);
  for (const secret of [
    owner.id,
    eventId,
    groupId,
    privateId,
    'Private changed title',
    'Private attendee notes',
    'ticketing',
    'sourceEventId',
  ])
    assert.equal(serialized.includes(secret), false, secret);
  const sourceFeed = await store.readPublicEventSeries(sourcePage.slug);
  assert.deepEqual(
    sourceFeed.events.map((row) => row.title),
    ['Community workshop', 'Workshop · 2'],
  );
  const draftSlug = (
    await pg.query('SELECT slug FROM event_registrations WHERE event_id=$1', [
      privateId,
    ])
  ).rows[0].slug;
  assert.equal(
    (
      await publicRoute.GET(new Request('https://events.example'), {
        params: Promise.resolve({ slug: draftSlug }),
      })
    ).status,
    404,
  );
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
    [result.campaigns[1].id],
  );
  assert.equal(
    (await store.readPublicEventSeries(pages[0].slug)).events.length,
    1,
  );
});

test('subscription endpoint has stable immutable UIDs, revision sequences, folded UTF-8 and conditional reads', async (t) => {
  const { pg, request } = await setup(t);
  const result = await owned(() => store.createEventSeries(eventId, request));
  const page = await publish(pg, result.campaigns[0], 'public');
  const context = { params: Promise.resolve({ slug: page.slug }) };
  const url =
    'https://events.example/api/events/public/' +
    page.slug +
    '/series/calendar';
  const response = await calendarRoute.GET(new Request(url), context);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^text\/calendar/);
  const body = await response.text();
  assert.match(body, new RegExp('UID:' + page.slug + '@irsal'));
  assert.match(body, /SEQUENCE:2\r\n/);
  assert.match(body, /DTSTART:20261107T170000Z/);
  assert.match(body, new RegExp('URL:https://events.example/e/' + page.slug));
  assert.equal(
    (
      await calendarRoute.GET(
        new Request(url, {
          headers: { 'If-None-Match': response.headers.get('ETag') },
        }),
        context,
      )
    ).status,
    304,
  );
  await pg.query(
    "UPDATE event_registrations SET snapshot=jsonb_set(snapshot,'{description}',to_jsonb($2::text)),revision=revision+1 WHERE event_id=$1",
    [result.campaigns[0].id, 'Café; welcome, everyone\n' + '🌿'.repeat(40)],
  );
  const updated = await calendarRoute.GET(new Request(url), context);
  const changedBody = await updated.text();
  assert.match(changedBody, new RegExp('UID:' + page.slug + '@irsal'));
  assert.match(changedBody, /SEQUENCE:3\r\n/);
  assert.notEqual(updated.headers.get('ETag'), response.headers.get('ETag'));
  assert.match(
    changedBody.replaceAll('\r\n ', ''),
    /Café\\; welcome\\, everyone\\n/,
  );
  for (const line of changedBody.split('\r\n'))
    assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(
    calendar.seriesSubscriptionUrl('https://events.example', 'winter-workshop'),
    'webcal://events.example/api/events/public/winter-workshop/series/calendar',
  );
});

test('simultaneous exact requests converge on one batch and disabled owners cannot replay it', async (t) => {
  const { pg, request } = await setup(t);
  const results = await owned(() =>
    Promise.all([
      store.createEventSeries(eventId, request),
      store.createEventSeries(eventId, request),
    ]),
  );
  assert.deepEqual(
    results[0].campaigns.map((row) => row.id),
    results[1].campaigns.map((row) => row.id),
  );
  assert.deepEqual(results.map((result) => result.replayed).sort(), [
    false,
    true,
  ]);
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM campaigns')).rows[0].n,
    4,
  );
  await pg.query('UPDATE studio_users SET enabled=0 WHERE id=$1', [owner.id]);
  assert.equal(
    (await owned(() => route.POST(post(request), context))).status,
    409,
  );
});

test('series migration is checksummed and replay metadata grants only read/insert runtime access', async () => {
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
    const migration = '0026_event_series.sql';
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
              "SELECT has_table_privilege($1,'event_series',$2) AS allowed",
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
            "SELECT has_function_privilege($1,'irsal_create_event_series(text,text,text,text,jsonb,text,text,text,jsonb)','EXECUTE') AS allowed",
            [role],
          )
        ).rows[0].allowed,
        true,
      );
    }
    assert.equal(
      (
        await pg.query(
          "SELECT has_function_privilege('public','irsal_create_event_series(text,text,text,text,jsonb,text,text,text,jsonb)','EXECUTE') AS allowed",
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
      /Applied migration changed: 0026_event_series.sql/,
    );
  } finally {
    await pg.close();
  }
});
