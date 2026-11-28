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
const operations = await import('../lib/event-operations.ts');
const planning = await import('../lib/event-planning.ts');
const store = await import('../lib/event-operations-store.ts');
const registration = await import('../lib/event-registration-store.ts');
const plans = await import('../app/api/events/[id]/plan/route.ts');
const publicPage = await import('../app/api/events/public/[slug]/route.ts');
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
const context = { params: Promise.resolve({ id: eventId }) };
const req = (body, origin = 'https://studio.example') =>
  new Request('https://studio.example/api/event', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const guest = (patch = {}) => ({
  id: crypto.randomUUID(),
  name: 'Alex',
  email: '',
  partySize: 1,
  status: 'going',
  notes: '',
  ...patch,
});
const rsvp = (patch = {}) => ({
  requestId: crypto.randomUUID(),
  manageToken:
    crypto.randomUUID().replaceAll('-', '') +
    crypto.randomUUID().replaceAll('-', ''),
  name: 'Sam',
  email: crypto.randomUUID() + '@example.test',
  partySize: 1,
  website: '',
  ...patch,
});

test('planning task selection preserves urgency, preferred tasks and stable ties', () => {
  const task = (id, patch = {}) => ({
    id,
    title: id,
    phase: 'prepare',
    done: false,
    due: null,
    owner: '',
    notes: '',
    ...patch,
  });
  const first = task('first'),
    second = task('second'),
    later = task('later', { due: '2026-12-01' }),
    progress = task('progress', { status: 'in_progress' }),
    soon = task('soon', { due: '2026-10-18' }),
    today = task('today', { due: '2026-10-15' }),
    overdue = task('overdue', { due: '2026-10-14' }),
    done = task('done', { done: true, due: '2020-01-01' });
  const tasks = [first, second, later, progress, soon, today, overdue, done];
  const original = structuredClone(tasks);
  const expected = [
    [tasks, overdue, 'Overdue'],
    [tasks.slice(0, 6), today, 'Due today'],
    [tasks.slice(0, 5), soon, 'Due within 3 days'],
    [tasks.slice(0, 4), progress, 'In progress'],
    [tasks.slice(0, 3), later, 'Next due date'],
    [tasks.slice(0, 2), first, 'First unfinished task'],
  ];
  for (const [rows, selected, reason] of expected) {
    const result = planning.nextEventTask(rows, '2026-10-15');
    assert.equal(result.task, selected);
    assert.equal(result.reason, reason);
  }
  assert.deepEqual(planning.nextEventTask(tasks, '2026-10-15', second.id), {
    task: second,
    reason: 'Chosen by you',
  });
  assert.equal(
    planning.nextEventTask(tasks, '2026-10-15', done.id).task,
    overdue,
  );
  assert.equal(planning.nextEventTask([done], '2026-10-15'), null);
  assert.equal(planning.nextEventTask([], '2026-10-15'), null);
  assert.deepEqual(tasks, original);
});

test('planning task selection agrees with stable urgency ordering for seeded checklists', () => {
  let seed = 1729;
  const random = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  const dueDates = [
    null,
    '2026-10-01',
    '2026-10-15',
    '2026-10-18',
    '2026-10-19',
  ];
  const rank = (task) =>
    task.due && task.due < '2026-10-15'
      ? 0
      : task.due === '2026-10-15'
        ? 1
        : task.due && task.due <= '2026-10-18'
          ? 2
          : task.status === 'in_progress'
            ? 3
            : task.due
              ? 4
              : 5;
  for (let sample = 0; sample < 300; sample++) {
    const tasks = Array.from({ length: random(201) }, (_, id) => ({
      id: String(id),
      title: String(id),
      phase: 'prepare',
      done: random(5) === 0,
      due: dueDates[random(dueDates.length)],
      owner: '',
      notes: '',
      status: ['todo', 'in_progress', 'done'][random(3)],
    }));
    const preferredId = String(random(220));
    const active = tasks.filter((task) => !task.done);
    const expected =
      active.find((task) => task.id === preferredId) ??
      active.sort(
        (a, b) =>
          rank(a) - rank(b) || (a.due ?? '9999').localeCompare(b.due ?? '9999'),
      )[0] ??
      null;
    assert.equal(
      planning.nextEventTask(tasks, '2026-10-15', preferredId)?.task ?? null,
      expected,
    );
  }
});

test('planning agenda overlaps preserve strict endpoints, midnight and input order', () => {
  const item = (id, time, duration, dayOffset = 0) => ({
    id,
    title: id,
    time,
    duration,
    dayOffset,
    owner: '',
    notes: '',
    done: false,
  });
  const items = [
    item('after-midnight', '00:15', 30, 1),
    item('touching', '01:00', 30, 1),
    item('evening', '23:30', 90),
    item('nested', '23:45', 5),
    item('separate', '14:00', 30),
  ];
  const original = structuredClone(items);
  assert.deepEqual(
    [...planning.agendaOverlaps(items)],
    ['after-midnight', 'evening', 'nested'],
  );
  assert.deepEqual(planning.agendaOverlaps([]), new Set());
  assert.deepEqual(planning.agendaOverlaps([items[0]]), new Set());
  assert.deepEqual(items, original);
});

test('planning agenda overlaps agree with pairwise intervals for seeded agendas', () => {
  let seed = 7331;
  const random = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  for (let sample = 0; sample < 300; sample++) {
    const items = Array.from({ length: random(101) }, (_, id) => {
      const minute = random(1440);
      return {
        id: String(id),
        title: String(id),
        time: `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`,
        duration: random(1440) + 1,
        dayOffset: random(4) || undefined,
        owner: '',
        notes: '',
        done: false,
      };
    });
    const expected = items
      .filter((item) =>
        items.some(
          (other) =>
            other.id !== item.id &&
            planning.agendaStart(item) <
              planning.agendaStart(other) + other.duration &&
            planning.agendaStart(other) <
              planning.agendaStart(item) + item.duration,
        ),
      )
      .map((item) => item.id);
    assert.deepEqual([...planning.agendaOverlaps(items)], expected);
  }
});
const publish = (patch = {}) =>
  asOwner(() =>
    registration.saveEventRegistration(eventId, {
      revision: 0,
      designRevision: 1,
      state: 'open',
      capacity: 2,
      canvasId: null,
      ...patch,
    }),
  );
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  state.env = {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('No network or paid providers in event operations tests');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    await pg.close();
  });
  const campaign = {
    ...blankCampaign('A gathering', groupId),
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
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,1,now())",
    [eventId, campaign.name, groupId, campaign],
  );
  return { pg, db, campaign };
}
test('plan validation, native templates and bounded CSV preserve data and reject invalid input', () => {
  assert.equal(
    operations.eventTaskSchema.safeParse({
      id: crypto.randomUUID(),
      title: 'Book',
      phase: 'prepare',
      done: false,
      due: '2026-02-30',
      owner: '',
      notes: '',
    }).success,
    false,
  );
  const csv =
    'Name,Email,Party size,Status,Notes\r\n"Lee, Alex",a@example.test,2,going,"Line one\nLine two"';
  const parsed = operations.parseGuestCsv(csv);
  assert.equal(parsed[0].name, 'Lee, Alex');
  assert.equal(parsed[0].partySize, 2);
  assert.match(parsed[0].notes, /\n/);
  assert.throws(() => operations.parseGuestCsv('Name,Name\nA,B'));
  assert.throws(() => operations.parseGuestCsv('Name,Email\nA'));
  assert.throws(() => operations.parseGuestCsv('Name\n"A'));
  for (const value of ['=1+1', ' +cmd', '\t@SUM(A1)', '-2+3'])
    assert.match(operations.csvCell(value), /^"'/);
});
test('plans require ownership, make no writes on GET, reject stale changes, and replay lost acknowledgements', async (t) => {
  const { pg } = await setup(t);
  assert.equal(
    (await plans.GET(new Request('https://studio.example/api/event'), context))
      .status,
    401,
  );
  assert.equal(
    (
      await runAsUser(foreign, () =>
        plans.GET(new Request('https://studio.example/api/event'), context),
      )
    ).status,
    404,
  );
  const initial = await asOwner(() => store.readEventPlan(eventId));
  assert.equal(initial.revision, 0);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_plans')).rows[0]
      .n,
    0,
  );
  const payload = {
    revision: 0,
    plan: { ...initial.plan, goal: 'Bring 40 neighbours together' },
  };
  const saved = await asOwner(() => store.saveEventPlan(eventId, payload));
  assert.equal(saved.revision, 1);
  assert.deepEqual(
    await asOwner(() => store.saveEventPlan(eventId, payload)),
    saved,
  );
  await assert.rejects(
    asOwner(() =>
      store.saveEventPlan(eventId, {
        ...payload,
        plan: { ...payload.plan, goal: 'A stale overwrite' },
      }),
    ),
    { status: 409 },
  );
  assert.equal(
    (await asOwner(() => plans.PUT(req(payload, 'https://evil.test'), context)))
      .status,
    403,
  );
  const original = (
    await pg.query('SELECT revision,payload FROM campaigns WHERE id=$1', [
      eventId,
    ])
  ).rows[0];
  assert.equal(original.revision, 1);
  assert.equal(original.payload.event.title, 'The Long Table');
});
test('Kanban statuses preserve legacy completion flags and normalize consistently', () => {
  const { status: _, ...legacy } =
    operations.eventPlanTemplate('gathering').tasks[0];
  assert.equal(operations.eventTaskSchema.parse(legacy).status, 'todo');
  assert.equal(
    operations.eventTaskSchema.parse({ ...legacy, done: true }).status,
    'done',
  );
  const active = operations.eventTaskSchema.parse({
    ...legacy,
    status: 'in_progress',
  });
  assert.equal(active.status, 'in_progress');
  assert.equal(active.done, false);
  assert.equal(
    operations.eventTaskSchema.parse({ ...active, done: true }).status,
    'done',
  );
  assert.equal(
    operations.eventTaskSchema.parse({ ...legacy, status: 'done' }).status,
    'todo',
  );
  assert.equal(
    operations.eventTaskSchema.safeParse({ ...legacy, status: 'invented' })
      .success,
    false,
  );
  const normalized = operations.eventTaskSchema.parse(legacy);
  assert.equal(
    JSON.stringify(normalized),
    JSON.stringify(operations.eventTaskSchema.parse(normalized)),
  );
});
test('legacy checklists and Kanban moves persist through the real plan routes and exact replay', async (t) => {
  const { pg } = await setup(t);
  const plan = operations.eventPlanTemplate('gathering');
  plan.tasks = plan.tasks.slice(0, 2).map(({ status: _, ...task }, index) => ({
    ...task,
    done: index === 1,
    owner: 'Alex',
    due: '2026-10-24',
    notes: 'Keep the accessibility requirements.',
  }));
  // Simulate a checklist saved before status existed. A GET adds no DB writes.
  await pg.query(
    'INSERT INTO event_plans(event_id,owner_id,payload) VALUES($1,$2,$3)',
    [eventId, owner.id, plan],
  );
  const get = async () =>
    (
      await asOwner(() =>
        plans.GET(new Request('https://studio.example/api/event'), context),
      )
    ).json();
  let record = await get();
  assert.deepEqual(
    record.plan.tasks.map((task) => task.status),
    ['todo', 'done'],
  );
  assert.equal(
    (
      await pg.query('SELECT payload FROM event_plans WHERE event_id=$1', [
        eventId,
      ])
    ).rows[0].payload.tasks[0].status,
    undefined,
  );
  for (const status of ['in_progress', 'done', 'todo']) {
    const task = operations.withEventTaskStatus(record.plan.tasks[0], status);
    const payload = {
      revision: record.revision,
      plan: { ...record.plan, tasks: [task, record.plan.tasks[1]] },
    };
    const response = await asOwner(() => plans.PUT(req(payload), context));
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal(saved.revision, record.revision + 1);
    assert.deepEqual(saved.plan.tasks[0], task);
    assert.equal(saved.plan.tasks[0].done, status === 'done');
    assert.deepEqual(saved.plan.tasks[1], record.plan.tasks[1]);
    assert.deepEqual(await get(), saved);
    const replay = await asOwner(() => plans.PUT(req(payload), context));
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), saved);
    record = saved;
  }
  // Older clients can still complete/reopen tasks without a status field.
  const legacyPayload = {
    revision: record.revision,
    plan: {
      ...record.plan,
      tasks: record.plan.tasks.map(({ status: _, ...task }) => task),
    },
  };
  const saved = await asOwner(() =>
    store.saveEventPlan(eventId, legacyPayload),
  );
  assert.deepEqual(
    await asOwner(() => store.saveEventPlan(eventId, legacyPayload)),
    saved,
  );
});
test('publication is exact, reviewed, replayable, and closing never publishes private edits', async (t) => {
  const { pg } = await setup(t);
  await assert.rejects(publish({ designRevision: 2 }), { status: 409 });
  const page = await publish();
  assert.equal(page.revision, 1);
  assert.deepEqual(await publish(), page);
  const visible = await registration.readPublicEvent(page.slug);
  assert.equal(visible.title, 'The Long Table');
  assert.equal(visible.cover, null);
  for (const key of [
    'owner_id',
    'owner_email',
    'eventId',
    'email',
    'snapshot',
    'coverAssetId',
    'registered',
  ])
    assert.equal(key in visible, false);
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{event,title}','\"Private revision\"'),revision=2 WHERE id=$1",
    [eventId],
  );
  const closed = await publish({
    revision: page.revision,
    designRevision: 2,
    state: 'closed',
    capacity: 999,
  });
  assert.equal(closed.snapshot.title, 'The Long Table');
  assert.equal(closed.capacity, 2);
  assert.equal(closed.designRevision, 1);
  assert.equal((await registration.readPublicEvent(page.slug)).open, false);
  const hidden = await publish({
    revision: closed.revision,
    designRevision: 2,
    state: 'draft',
  });
  await assert.rejects(registration.readPublicEvent(hidden.slug), {
    status: 404,
  });
});
test('a reviewed public location stays frozen through private edits and close until explicit publication', async (t) => {
  const { pg, campaign } = await setup(t);
  const first = {
    address: {
      label: 'Garden Hall',
      lat: 53.5444,
      lng: -113.4909,
      placeId: 'private-place-id',
    },
    lat: 53.5448,
    lng: -113.4905,
    savedPinId: 'private-saved-pin-id',
    organizationId: groupId,
    ownerId: 'owner',
  };
  campaign.eventLocation = first;
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
    campaign,
    eventId,
  ]);
  const page = await publish();
  const approved = {
    address: 'Garden Hall',
    lat: 53.5448,
    lng: -113.4905,
  };
  assert.deepEqual(page.snapshot.location, approved);
  let visible = await registration.readPublicEvent(page.slug);
  assert.deepEqual(visible.location, approved);
  for (const value of ['private-place-id', 'private-saved-pin-id', groupId])
    assert.equal(JSON.stringify(visible).includes(value), false);
  assert.deepEqual(Object.keys(visible.location).sort(), [
    'address',
    'lat',
    'lng',
  ]);

  campaign.eventLocation = { ...first, lat: 53.5458, lng: -113.4895 };
  campaign.revision = 2;
  await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [
    campaign,
    eventId,
  ]);
  assert.deepEqual(
    (await registration.readPublicEvent(page.slug)).location,
    approved,
  );
  const closed = await publish({
    revision: page.revision,
    designRevision: 2,
    state: 'closed',
  });
  assert.deepEqual(closed.snapshot.location, approved);
  visible = await registration.readPublicEvent(page.slug);
  assert.equal(visible.open, false);
  assert.deepEqual(visible.location, approved);
  const hidden = await publish({
    revision: closed.revision,
    designRevision: 2,
    state: 'draft',
  });
  assert.deepEqual(hidden.snapshot.location, approved);
  const updated = await publish({ revision: hidden.revision, designRevision: 2 });
  assert.deepEqual((await registration.readPublicEvent(page.slug)).location, {
    address: 'Garden Hall',
    lat: 53.5458,
    lng: -113.4895,
  });

  // Existing Chat/native text mutations do not carry a replacement precise pin.
  campaign.event.venue = 'A replacement venue';
  campaign.revision = 3;
  await pg.query('UPDATE campaigns SET payload=$1,revision=3 WHERE id=$2', [
    campaign,
    eventId,
  ]);
  const textOnly = await publish({ revision: updated.revision, designRevision: 3 });
  assert.equal('location' in textOnly.snapshot, false);
  visible = await registration.readPublicEvent(page.slug);
  assert.equal(visible.venue, 'A replacement venue');
  assert.equal('location' in visible, false);
});
test('RSVP capacity, duplicate requests, token management and waitlists maintain exact counters', async (t) => {
  const { pg } = await setup(t);
  const page = await publish();
  const first = rsvp({ partySize: 2 });
  const accepted = await registration.registerEventGuest(page.slug, first);
  assert.equal(accepted.status, 'going');
  assert.deepEqual(
    await registration.registerEventGuest(page.slug, first),
    accepted,
  );
  await assert.rejects(
    registration.registerEventGuest(page.slug, { ...first, partySize: 1 }),
    { status: 409 },
  );
  const second = rsvp();
  assert.equal(
    (await registration.registerEventGuest(page.slug, second)).status,
    'waitlist',
  );
  await assert.rejects(
    registration.registerEventGuest(page.slug, rsvp({ email: first.email })),
    { status: 409 },
  );
  assert.equal(
    (await asOwner(() => store.readEventRegistration(eventId))).registered,
    2,
  );
  const privateList = await asOwner(() => store.readEventGuests(eventId));
  assert.equal(privateList.summary.total, 2);
  assert.equal(
    privateList.guests.some((g) => 'manage_hash' in g || 'request_hash' in g),
    false,
  );
  await assert.rejects(
    registration.manageEventRsvp(page.slug, { manageToken: 'a'.repeat(64) }),
    { status: 404 },
  );
  assert.equal(
    (
      await registration.manageEventRsvp(page.slug, {
        manageToken: first.manageToken,
        cancel: true,
      })
    ).status,
    'cancelled',
  );
  assert.equal(
    (await asOwner(() => store.readEventRegistration(eventId))).registered,
    0,
  );
  const waiting = privateList.guests.find((g) => g.status === 'waitlist');
  const promoted = await asOwner(() =>
    store.updateEventGuest(eventId, waiting.id, {
      ...waiting,
      status: 'going',
      checkedIn: true,
    }),
  );
  assert.ok(promoted.checkedInAt);
  await assert.rejects(
    registration.manageEventRsvp(page.slug, {
      manageToken: second.manageToken,
      cancel: true,
    }),
    { status: 404 },
  );
  assert.equal(
    (await asOwner(() => store.readEventGuests(eventId))).summary.checkedIn,
    1,
  );
  assert.equal(
    (await pg.query('SELECT registered,guest_count FROM event_registrations'))
      .rows[0].guest_count,
    2,
  );
});
test('guest imports are atomic, owner scoped, capacity checked and idempotent', async (t) => {
  const { pg } = await setup(t);
  await publish({ capacity: 3 });
  const batch = [
    guest({ name: 'A', email: 'a@example.test' }),
    guest({ name: 'B', email: 'b@example.test', partySize: 2 }),
  ];
  await asOwner(() => store.importEventGuests(eventId, { guests: batch }));
  await asOwner(() => store.importEventGuests(eventId, { guests: batch }));
  assert.deepEqual(
    (await pg.query('SELECT registered,guest_count FROM event_registrations'))
      .rows[0],
    { registered: 3, guest_count: 2 },
  );
  await assert.rejects(
    asOwner(() =>
      store.importEventGuests(eventId, {
        guests: [guest({ status: 'waitlist' }), guest()],
      }),
    ),
    { status: 409 },
  );
  assert.equal(
    (await asOwner(() => store.readEventGuests(eventId))).summary.total,
    2,
  );
  await assert.rejects(
    asOwner(() =>
      store.importEventGuests(eventId, {
        guests: [{ ...batch[0], name: 'Changed replay' }],
      }),
    ),
    { status: 409 },
  );
  await assert.rejects(
    runAsUser(foreign, () => store.addEventGuest(eventId, guest())),
    { status: 404 },
  );
  await asOwner(() => store.deleteEventGuest(eventId, batch[1].id, 1));
  assert.deepEqual(
    (await pg.query('SELECT registered,guest_count FROM event_registrations'))
      .rows[0],
    { registered: 1, guest_count: 1 },
  );
});
test('public writes reject cross-origin requests, bots, oversized payloads, disabled owners and archived events', async (t) => {
  const { pg } = await setup(t);
  const page = await publish();
  const params = { params: Promise.resolve({ slug: page.slug }) };
  assert.equal(
    (await publicPage.POST(req(rsvp(), 'https://evil.test'), params)).status,
    403,
  );
  assert.equal(
    (await publicPage.POST(req(rsvp({ website: 'https://spam.test' })), params))
      .status,
    400,
  );
  assert.equal(
    (await publicPage.POST(req({ padding: 'x'.repeat(60001) }), params)).status,
    413,
  );
  await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  await assert.rejects(registration.readPublicEvent(page.slug), {
    status: 404,
  });
  await pg.query("UPDATE studio_users SET enabled=1 WHERE id='owner'");
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
    [eventId],
  );
  await assert.rejects(registration.readPublicEvent(page.slug), {
    status: 404,
  });
  await assert.rejects(
    asOwner(() => store.addEventGuest(eventId, guest())),
    { status: 409 },
  );
  await pg.query('DELETE FROM campaign_groups WHERE id=$1', [groupId]);
  // Organization deletion in the application explicitly deletes children.
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_registrations'))
      .rows[0].n,
    0,
  );
});
test('guest search and pagination reach every record without exposing another event or duplicating rows', async (t) => {
  await setup(t);
  const imported = Array.from({ length: 205 }, (_, index) =>
    guest({ name: index === 203 ? 'Pat 100%_ready!' : 'Guest ' + index }),
  );
  await asOwner(() => store.importEventGuests(eventId, { guests: imported }));
  const first = await asOwner(() => store.readEventGuests(eventId));
  assert.equal(first.guests.length, 200);
  assert.equal(first.summary.total, 205);
  assert.ok(first.nextCursor);
  const second = await asOwner(() =>
    store.readEventGuests(eventId, { cursor: first.nextCursor }),
  );
  assert.equal(second.guests.length, 5);
  assert.equal(second.nextCursor, null);
  assert.equal(
    new Set([...first.guests, ...second.guests].map((g) => g.id)).size,
    205,
  );
  const found = await asOwner(() =>
    store.readEventGuests(eventId, { search: '100%_ready!' }),
  );
  assert.equal(found.guests.length, 1);
  assert.equal(found.guests[0].name, 'Pat 100%_ready!');
  const empty = await asOwner(() =>
    store.readEventGuests(eventId, { status: 'waitlist' }),
  );
  assert.equal(empty.guests.length, 0);
  assert.equal(empty.summary.going, 205);
});
test('archived-event and disabled-account deletion cascade populated plans, registrations and guests', async (t) => {
  for (const parent of ['campaigns', 'studio_users']) {
    const { pg } = await setup(t);
    await publish();
    await asOwner(() =>
      store.saveEventPlan(eventId, {
        revision: 0,
        plan: operations.eventPlanTemplate('gathering'),
      }),
    );
    await asOwner(() => store.addEventGuest(eventId, guest({ partySize: 2 })));
    if (parent === 'campaigns') {
      await pg.query(
        "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
        [eventId],
      );
      await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
    } else {
      await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
      await pg.query("DELETE FROM studio_users WHERE id='owner'");
    }
    for (const table of [
      'event_plans',
      'event_registrations',
      'event_guests',
    ]) {
      assert.equal(
        (await pg.query('SELECT count(*)::integer AS n FROM ' + table)).rows[0]
          .n,
        0,
        parent + ' must cascade ' + table,
      );
    }
  }
});
test('public covers can only publish a ready owned raster from the exact saved poster', async (t) => {
  const { pg, campaign } = await setup(t);
  const { imageDocument } = await import('../lib/image-design.ts');
  const assetId = crypto.randomUUID(),
    canvasId = crypto.randomUUID();
  const document = imageDocument('/api/assets/' + assetId, 'square');
  const withPoster = {
    ...campaign,
    document,
    canvasFormat: 'square',
    activeCanvasId: canvasId,
    canvases: [{ id: canvasId, name: 'Cover', format: 'square', document }],
  };
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
    withPoster,
    eventId,
  ]);
  await assert.rejects(publish({ canvasId }), { status: 404 });
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,bytes,state) VALUES($1,'team',64,'ready')",
    [assetId],
  );
  state.files.set(assetId, {
    customMetadata: { ownerId: 'team' },
    httpMetadata: { contentType: 'image/png' },
  });
  await assert.rejects(publish({ canvasId }), { status: 404 });
  await pg.query("UPDATE stored_assets SET owner_id='owner' WHERE key=$1", [
    assetId,
  ]);
  await assert.rejects(publish({ canvasId }), { status: 404 });
  state.files.set(assetId, {
    customMetadata: { ownerId: 'owner' },
    httpMetadata: { contentType: 'image/svg+xml' },
  });
  await assert.rejects(publish({ canvasId }), /PNG, JPEG or WebP/);
  state.files.set(assetId, {
    customMetadata: { ownerId: 'owner' },
    httpMetadata: { contentType: 'image/png' },
  });
  const page = await publish({ canvasId });
  assert.equal(
    (await registration.readPublicEvent(page.slug)).cover,
    '/api/events/public/' + page.slug + '/cover',
  );
  assert.equal(
    'coverAssetId' in (await registration.readPublicEvent(page.slug)),
    false,
  );
});
