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
const store = await import('../lib/event-operations-store.ts');
const registration = await import('../lib/event-registration-store.ts');
const ticketing = await import('../lib/event-ticketing.ts');
const ticketStore = await import('../lib/event-ticketing-store.ts');
const orders = await import('../lib/event-order-store.ts');
const orderRoute =
  await import('../app/api/events/public/[slug]/orders/route.ts');
const guestRoute =
  await import('../app/api/events/[id]/guests/[guestId]/route.ts');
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
const req = (body, origin = 'https://studio.example') =>
  new Request('https://studio.example/api/event', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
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
const publish = (patch = {}) =>
  asOwner(async () =>
    registration.saveEventRegistration(eventId, {
      revision: (await store.readEventRegistration(eventId)).revision,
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
const ticket = (patch = {}) => ({
  id: crypto.randomUUID(),
  name: 'General admission',
  description: 'A place at the table.',
  capacity: 2,
  minPerOrder: 1,
  maxPerOrder: 2,
  opensAt: null,
  closesAt: null,
  hidden: false,
  accessCode: '',
  checkInOpensAt: null,
  checkInClosesAt: null,
  ...patch,
});
const question = (patch = {}) => ({
  id: crypto.randomUUID(),
  label: 'Meal preference',
  type: 'single',
  options: ['Standard', 'Vegetarian'],
  required: true,
  ticketIds: [],
  condition: null,
  ...patch,
});
const settings = (patch = {}) => ({ ...ticketing.emptyTicketing(), ...patch });
const save = (value, revision = 0) =>
  asOwner(() =>
    ticketStore.saveEventTicketing(eventId, { revision, settings: value }),
  );

const orderInput = (items, patch = {}) => ({
  requestId: crypto.randomUUID(),
  manageToken: rsvp().manageToken,
  name: 'Buyer',
  email: crypto.randomUUID() + '@example.test',
  website: '',
  accessCode: '',
  trackingSource: 'community',
  items: items.map(([ticketId, quantity]) => ({
    ticketId,
    quantity,
    answers: {},
    attendees: [],
  })),
  ...patch,
});

test('mixed ticket orders reserve atomically, replay exactly and cancel the entire order', async (t) => {
  const { pg } = await setup(t);
  const a = ticket({ capacity: 3, maxPerOrder: 3 }),
    b = ticket({ name: 'Workshop', capacity: 1 });
  await save(settings({ tickets: [a, b] }));
  const page = await publish({ capacity: 4 });
  const input = orderInput([
    [a.id, 2],
    [b.id, 1],
  ]);
  const first = await orders.registerEventOrder(page.slug, input);
  assert.equal(first.status, 'going');
  assert.equal(first.items.length, 2);
  assert.deepEqual(
    first.items.map((i) => i.ticketId),
    [a.id, b.id],
  );
  assert.equal(
    (await asOwner(() => ticketStore.eventRegistrationReport(eventId)))
      .sources[0].registrations,
    1,
  );
  assert.equal(
    first.items.reduce((n, i) => n + i.admissions.length, 0),
    3,
  );
  assert.equal(
    (await orders.registerEventOrder(page.slug, input)).id,
    first.id,
  );
  await assert.rejects(
    orders.registerEventOrder(page.slug, { ...input, name: 'Changed' }),
    { status: 409 },
  );
  const waiting = await orders.registerEventOrder(
    page.slug,
    orderInput([
      [a.id, 1],
      [b.id, 1],
    ]),
  );
  assert.equal(waiting.status, 'waitlist');
  assert(waiting.items.every((i) => i.status === 'waitlist'));
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    3,
  );
  const cancelled = await orders.manageEventOrder(page.slug, {
    manageToken: input.manageToken,
    action: 'cancel',
    revision: first.revision,
  });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    0,
  );
  assert.equal(
    (
      await orders.manageEventOrder(page.slug, {
        manageToken: input.manageToken,
        action: 'cancel',
        revision: first.revision,
      })
    ).status,
    'cancelled',
  );
  assert.equal(
    (await orders.registerEventOrder(page.slug, input)).status,
    'cancelled',
  );
  await assert.rejects(
    orders.manageEventOrder(page.slug, { manageToken: rsvp().manageToken }),
    { status: 404 },
  );
  await assert.rejects(
    runAsUser(foreign, () => orders.readOwnedOrder(eventId, first.id)),
    { status: 404 },
  );
  const result = await orderRoute.POST(req(input, 'https://evil.example'), {
    params: Promise.resolve({ slug: page.slug }),
  });
  assert.equal(result.status, 403);
});

test('per-attendee answers validate, edits replay, admission is individual, and partial check-in blocks cancellation', async (t) => {
  const { pg } = await setup(t);
  const a = ticket(),
    q = question();
  const config = settings({
    tickets: [a],
    questions: [q],
    collectAttendees: true,
  });
  await save(config);
  const page = await publish();
  const input = orderInput([[a.id, 2]]);
  await assert.rejects(orders.registerEventOrder(page.slug, input), {
    status: 400,
  });
  input.items[0].attendees = [
    { name: 'Sam', email: 'sam@example.test', answers: { [q.id]: 'Standard' } },
    { name: 'Dee', email: '', answers: { [q.id]: 'Vegetarian' } },
  ];
  const first = await orders.registerEventOrder(page.slug, input);
  const line = first.items[0];
  assert.equal(line.admissions[1].answers[0].value, 'Vegetarian');
  const update = {
    manageToken: input.manageToken,
    action: 'update',
    revision: first.revision,
    items: [
      {
        id: line.id,
        answers: {},
        attendees: line.admissions.map((a) => ({
          ...a,
          answers: Object.fromEntries(a.answers.map((v) => [v.id, v.value])),
        })),
      },
    ],
  };
  update.items[0].attendees[0].name = 'Samira';
  const edited = await orders.manageEventOrder(page.slug, update);
  assert.equal(edited.items[0].admissions[0].name, 'Samira');
  assert.equal(
    (await orders.manageEventOrder(page.slug, update)).revision,
    edited.revision,
  );
  const code = edited.items[0].admissions[1].id;
  const found = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, { code }),
  );
  assert.equal(found.admission.name, 'Dee');
  const checked = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, {
      code,
      revision: found.revision,
      checkIn: true,
    }),
  );
  assert.equal(checked.checkedInCount, 1);
  assert.equal(checked.checkedInAt, null);
  assert(checked.admission.checkedInAt);
  await assert.rejects(
    asOwner(() =>
      ticketStore.checkInEventTicket(eventId, {
        code,
        revision: checked.revision,
        checkIn: true,
      }),
    ),
    { status: 409 },
  );
  await assert.rejects(
    orders.manageEventOrder(page.slug, {
      manageToken: input.manageToken,
      action: 'cancel',
      revision: edited.revision,
    }),
    { status: 409 },
  );
  const current = await orders.manageEventOrder(page.slug, {
    manageToken: input.manageToken,
  });
  assert.equal(current.allowEdits, false);
  assert.equal(current.canCancel, false);
  assert.equal(
    (await asOwner(() => store.readEventGuests(eventId))).summary.checkedIn,
    1,
  );
  assert.equal(
    (await asOwner(() => ticketStore.eventRegistrationReport(eventId)))
      .tickets[0].checked_in,
    1,
  );
  const undone = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, {
      code,
      revision: checked.revision,
      undo: true,
    }),
  );
  assert.equal(undone.checkedInCount, 0);
  const all = await asOwner(() =>
    store.updateEventGuest(eventId, undone.id, { ...undone, checkedIn: true }),
  );
  assert.equal(all.checkedInCount, 2);
  assert(all.admissions.every((a) => a.checkedInAt));
  const clear = await asOwner(() =>
    store.updateEventGuest(eventId, all.id, {
      ...all,
      checkedIn: false,
      resetAdmissions: true,
    }),
  );
  assert.equal(clear.checkedInCount, 0);
  await assert.rejects(
    asOwner(() =>
      store.updateEventGuest(eventId, clear.id, {
        ...clear,
        partySize: 1,
        checkedIn: false,
      }),
    ),
    { status: 409 },
  );
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    2,
  );
});

test('a failed mixed order leaves no buyer, admission, capacity change or partial waitlist', async (t) => {
  const { pg } = await setup(t);
  const a = ticket({ capacity: 1 }),
    b = ticket({ capacity: 1 });
  await save(settings({ tickets: [a, b], waitlistEnabled: false }));
  const page = await publish({ capacity: 1 });
  await assert.rejects(
    orders.registerEventOrder(
      page.slug,
      orderInput([
        [a.id, 1],
        [b.id, 1],
      ]),
    ),
    { status: 409 },
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_orders')).rows[0]
      .n,
    0,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_guests')).rows[0]
      .n,
    0,
  );
  const input = orderInput([[a.id, 1]]);
  const first = await orders.registerEventOrder(page.slug, input);
  await assert.rejects(
    orders.registerEventOrder(
      page.slug,
      orderInput([[b.id, 1]], { email: input.email }),
    ),
    { status: 409 },
  );
  await assert.rejects(
    orders.registerEventOrder(
      page.slug,
      orderInput([[a.id, 1]], {
        accessCode: '',
        items: [
          { ticketId: a.id, quantity: 1, answers: {}, attendees: [] },
          { ticketId: a.id, quantity: 1, answers: {}, attendees: [] },
        ],
      }),
    ),
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_orders')).rows[0]
      .n,
    1,
  );
  assert.equal(first.status, 'going');
});

test('legacy registrations retain group codes while acquiring individual admission guards', async (t) => {
  await setup(t);
  const page = await publish();
  const input = rsvp({ partySize: 2 });
  const receipt = await registration.registerEventGuest(page.slug, input);
  const found = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, { code: receipt.checkInCode }),
  );
  assert.equal(found.admissions.length, 2);
  const checked = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, {
      code: found.admissions[0].id,
      revision: found.revision,
      checkIn: true,
    }),
  );
  assert.equal(checked.checkedInCount, 1);
  await assert.rejects(
    registration.manageEventRsvp(page.slug, {
      manageToken: input.manageToken,
      cancel: true,
    }),
  );
  const current = await registration.manageEventRsvp(page.slug, {
    manageToken: input.manageToken,
  });
  assert.equal(current.checkedInCount, 1);
  assert.equal(current.allowEdits, false);
  const group = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, {
      code: receipt.checkInCode,
      revision: checked.revision,
      checkIn: true,
    }),
  );
  assert.equal(group.checkedInCount, 2);
});

test('host order search is owner scoped and waitlist promotion is atomic across ticket types', async (t) => {
  const { pg, campaign } = await setup(t),
    a = ticket({ capacity: 1 }),
    b = ticket({ capacity: 1, name: 'Workshop' });
  await save(settings({ tickets: [a, b] }));
  const page = await publish();
  const firstInput = orderInput([
      [a.id, 1],
      [b.id, 1],
    ]),
    first = await orders.registerEventOrder(page.slug, firstInput);
  const waiting = await orders.registerEventOrder(
    page.slug,
    orderInput(
      [
        [a.id, 1],
        [b.id, 1],
      ],
      { name: 'Second buyer' },
    ),
  );
  await assert.rejects(
    asOwner(() =>
      orders.changeOwnedOrder(eventId, waiting.id, {
        status: 'going',
        revision: waiting.revision,
      }),
    ),
    { status: 409 },
  );
  assert.equal(
    (await asOwner(() => orders.readOwnedOrder(eventId, waiting.id))).status,
    'waitlist',
  );
  await asOwner(() =>
    orders.changeOwnedOrder(eventId, first.id, {
      status: 'cancelled',
      revision: first.revision,
    }),
  );
  const promoted = await asOwner(() =>
    orders.changeOwnedOrder(eventId, waiting.id, {
      status: 'going',
      revision: waiting.revision,
    }),
  );
  assert(promoted.items.every((i) => i.status === 'going'));
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    2,
  );
  const found = await asOwner(() =>
    orders.readOwnedOrders(eventId, { scope: 'workspace', search: 'Second' }),
  );
  assert.equal(found.orders.length, 1);
  assert.equal(found.orders[0].id, waiting.id);
  assert(!JSON.stringify(found).includes('manage_hash'));
  assert.equal(
    (await asOwner(() => orders.readOwnedOrders(eventId, { search: '%' })))
      .orders.length,
    0,
  );
  await assert.rejects(
    runAsUser(foreign, () =>
      orders.readOwnedOrders(eventId, { scope: 'workspace' }),
    ),
    { status: 404 },
  );
  await assert.rejects(
    runAsUser(foreign, () =>
      orders.changeOwnedOrder(eventId, waiting.id, {
        status: 'cancelled',
        revision: promoted.revision,
      }),
    ),
    { status: 404 },
  );
  const archived = { ...campaign, archived: true };
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
    archived,
    eventId,
  ]);
  await assert.rejects(
    asOwner(() =>
      orders.changeOwnedOrder(eventId, waiting.id, {
        status: 'cancelled',
        revision: promoted.revision,
      }),
    ),
    { status: 409 },
  );
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_orders')).rows[0]
      .n,
    0,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_guests')).rows[0]
      .n,
    0,
  );
});

test('legacy guest routes cannot split or delete an order, while notes, admission and whole-order actions remain available', async (t) => {
  const { pg } = await setup(t),
    a = ticket(),
    b = ticket({ name: 'Workshop' });
  await save(settings({ tickets: [a, b] }));
  const page = await publish();
  const order = await orders.registerEventOrder(
    page.slug,
    orderInput([
      [a.id, 1],
      [b.id, 1],
    ]),
  );
  const guest = (await asOwner(() => store.readEventGuests(eventId))).guests[0];
  const context = {
    params: Promise.resolve({ id: eventId, guestId: guest.id }),
  };
  const cancel = await asOwner(() =>
    guestRoute.PUT(
      req({ ...guest, checkedIn: false, status: 'cancelled' }),
      context,
    ),
  );
  assert.equal(cancel.status, 409);
  assert.match((await cancel.json()).error, /Orders/);
  const remove = await asOwner(() =>
    guestRoute.DELETE(req({ revision: guest.revision }), context),
  );
  assert.equal(remove.status, 409);
  assert.match((await remove.json()).error, /Orders/);
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    2,
  );
  const noted = await asOwner(() =>
    store.updateEventGuest(eventId, guest.id, {
      ...guest,
      notes: 'Accessible entrance',
      checkedIn: false,
    }),
  );
  assert.equal(noted.notes, 'Accessible entrance');
  const current = await asOwner(() => orders.readOwnedOrder(eventId, order.id));
  const cancelled = await asOwner(() =>
    orders.changeOwnedOrder(eventId, order.id, {
      status: 'cancelled',
      revision: current.revision,
    }),
  );
  assert(cancelled.items.every((i) => i.status === 'cancelled'));
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    0,
  );
});

test('admission windows and stale revisions apply to individual entries as well as group codes', async (t) => {
  const { pg } = await setup(t),
    a = ticket({ checkInOpensAt: '2036-01-01T00:00:00Z' });
  let config = settings({ tickets: [a] });
  await save(config);
  const page = await publish();
  const receipt = await orders.registerEventOrder(
      page.slug,
      orderInput([[a.id, 2]]),
    ),
    guest = receipt.items[0],
    code = guest.admissions[0].id;
  await assert.rejects(
    asOwner(() =>
      ticketStore.checkInEventTicket(eventId, {
        code,
        checkIn: true,
        revision: guest.revision,
      }),
    ),
    { status: 409 },
  );
  assert.equal(
    (await pg.query('SELECT checked_in_count FROM event_guests')).rows[0]
      .checked_in_count,
    0,
  );
  config = { ...config, tickets: [{ ...a, checkInOpensAt: null }] };
  await save(config, 1);
  const checked = await asOwner(() =>
    ticketStore.checkInEventTicket(eventId, {
      code,
      checkIn: true,
      revision: guest.revision,
    }),
  );
  await assert.rejects(
    asOwner(() =>
      ticketStore.checkInEventTicket(eventId, {
        code: guest.admissions[1].id,
        checkIn: true,
        revision: guest.revision,
      }),
    ),
    { status: 409 },
  );
  await assert.rejects(
    runAsUser(foreign, () => ticketStore.checkInEventTicket(eventId, { code })),
    { status: 404 },
  );
  assert.equal(
    (
      await asOwner(() =>
        store.readEventGuests(eventId, { status: 'checked-in' }),
      )
    ).guests.length,
    1,
  );
  const everyone = (await asOwner(() => store.readEventGuests(eventId, {})))
    .guests;
  assert.deepEqual(
    (
      await asOwner(() =>
        store.readEventGuests(eventId, { status: 'not-checked-in' }),
      )
    ).guests.map((g) => g.id),
    everyone
      .filter((g) => g.status === 'going' && (g.checkedInCount ?? 0) < g.partySize)
      .map((g) => g.id),
  );
  assert.ok(
    everyone.some((g) => (g.checkedInCount ?? 0) > 0 && (g.checkedInCount ?? 0) < g.partySize),
  );
  assert.equal(
    (await asOwner(() => store.readEventGuests(eventId, { search: 'Guest 2' })))
      .guests.length,
    1,
  );
  assert.equal(checked.admissions[1].checkedInAt, null);
});

test('orders reject malformed bodies, bots and oversized requests before writing', async (t) => {
  const { pg } = await setup(t),
    page = await publish(),
    context = { params: Promise.resolve({ slug: page.slug }) };
  assert.equal(
    (
      await orderRoute.POST(
        req({ ...orderInput([[null, 1]]), website: 'bot.example' }),
        context,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await orderRoute.POST(
        req({ ...orderInput([[null, 1]]), unknown: 'x'.repeat(500001) }),
        context,
      )
    ).status,
    413,
  );
  const json = new Request('https://studio.example/api/orders', {
    method: 'POST',
    headers: {
      Origin: 'https://studio.example',
      'Content-Type': 'application/json',
    },
    body: '{bad',
  });
  assert.equal((await orderRoute.POST(json, context)).status, 400);
  const valid = orderInput([[null, 1]]),
    created = await orderRoute.POST(req(valid), context);
  assert.equal(created.status, 201);
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM event_orders')).rows[0]
      .n,
    1,
  );
});

test('the admissions migration preserves archived and disabled-owner registrations and legacy codes', async (t) => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { readdir, readFile } = await import('node:fs/promises');
  const pg = new PGlite();
  t.after(() => pg.close());
  const folder = new URL('../db/postgres/', import.meta.url);
  for (const name of (await readdir(folder))
    .filter((n) => n.endsWith('.sql') && n < '0014')
    .sort())
    await pg.exec(await readFile(new URL(name, folder), 'utf8'));
  await pg.exec(
    "INSERT INTO studio_users(id,email,workos_id) VALUES('owner','owner@example.test','workos_owner')",
  );
  const campaign = {
    ...blankCampaign('Legacy event', groupId),
    id: eventId,
    revision: 1,
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner','Legacy event',$2,$3,1,now())",
    [eventId, groupId, campaign],
  );
  const slug = crypto.randomUUID(),
    guestId = crypto.randomUUID();
  await pg.query(
    "INSERT INTO event_registrations(event_id,owner_id,slug) VALUES($1,'owner',$2)",
    [eventId, slug],
  );
  await pg.query(
    "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,source,checked_in_at) VALUES($1,$2,'owner','Buyer','buyer@example.test',3,'going','manual',now())",
    [guestId, eventId],
  );
  const before = (await pg.query('SELECT * FROM event_guests')).rows[0];
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
    { ...campaign, archived: true },
    eventId,
  ]);
  await pg.exec("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  await pg.exec(
    await readFile(new URL('0014_event_orders.sql', folder), 'utf8'),
  );
  const after = (await pg.query('SELECT * FROM event_guests')).rows[0];
  assert.equal(after.checkin_code, before.checkin_code);
  assert.equal(after.revision, before.revision);
  assert.equal(after.admissions.length, 3);
  assert.equal(after.checked_in_count, 3);
  assert.equal(after.admissions[1].name, 'Guest 2');
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    3,
  );
  assert.equal(
    (
      await pg.query(
        "SELECT count(*)::integer AS n FROM pg_trigger WHERE tgrelid='event_guests'::regclass AND NOT tgisinternal AND tgenabled='D'",
      )
    ).rows[0].n,
    0,
  );
  await assert.rejects(
    pg.query("UPDATE event_guests SET name='Forbidden' WHERE id=$1", [guestId]),
  );
});
