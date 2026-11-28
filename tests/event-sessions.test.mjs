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

const sessions = await import('../lib/event-sessions-store.ts');
const domain = await import('../lib/event-sessions.ts');
const hostRoute = await import('../app/api/events/[id]/sessions/route.ts');
const publicRoute =
  await import('../app/api/events/public/[slug]/sessions/route.ts');
const session = (patch = {}) => ({
  id: crypto.randomUUID(),
  title: 'Making good things',
  speaker: 'Avery',
  room: 'East room',
  startsAt: '2036-10-24T18:00:00.000Z',
  endsAt: '2036-10-24T19:00:00.000Z',
  timeZone: 'America/Edmonton',
  capacity: 1,
  ...patch,
});
const draft = (rows = [session()]) => ({
  enabled: true,
  expiresAt: '2037-01-01T00:00:00.000Z',
  sessions: rows,
});
const host = (action, revision, value, patch = {}) =>
  asOwner(() =>
    sessions.writeEventSessions(eventId, {
      action,
      revision,
      requestId: crypto.randomUUID(),
      draft: value,
      ...patch,
    }),
  );
async function ready(t) {
  const fixture = await setup(t),
    page = await publish({ capacity: 100 });
  const a = rsvp(),
    b = rsvp();
  await registration.registerEventGuest(page.slug, a);
  await registration.registerEventGuest(page.slug, b);
  const cap = { kind: 'rsvp', manageToken: a.manageToken },
    other = { kind: 'rsvp', manageToken: b.manageToken };
  const value = draft([
    session(),
    session({
      title: 'Later workshop',
      startsAt: '2036-10-24T20:00:00.000Z',
      endsAt: '2036-10-24T21:00:00.000Z',
      capacity: 10,
    }),
    session({
      title: 'Overlapping panel',
      startsAt: '2036-10-24T18:30:00.000Z',
      endsAt: '2036-10-24T19:30:00.000Z',
      capacity: 10,
    }),
  ]);
  await host('save', 0, value);
  await host('publish', 1, value);
  return { ...fixture, page, a, b, cap, other, value };
}
async function input(f, cap = f.cap, index = 0, action = 'book') {
  const view = await sessions.readAttendeeSessions(f.page.slug, cap),
    ticket = view.tickets[0];
  return {
    action,
    ...cap,
    requestId: crypto.randomUUID(),
    publishedRevision: view.publishedRevision,
    sessionId: f.value.sessions[index].id,
    guestId: ticket.guestId,
    admissionId: ticket.admissionId,
  };
}
test('private edits, exact reviewed publication and canonical booking/cancel replay', async (t) => {
  const f = await ready(t),
    book = await input(f);
  const accepted = await sessions.handleAttendeeSessions(f.page.slug, book);
  assert.equal(accepted.agenda.bookings.length, 1);
  assert.deepEqual(
    (await sessions.handleAttendeeSessions(f.page.slug, book)).accepted,
    accepted.accepted,
  );
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, {
      ...book,
      sessionId: f.value.sessions[1].id,
    }),
    /original request/,
  );
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, {
      ...book,
      requestId: crypto.randomUUID(),
    }),
    /already has/,
  );
  const changed = {
    ...f.value,
    sessions: f.value.sessions.map((s, i) =>
      i ? s : { ...s, title: 'Reviewed new title' },
    ),
  };
  const saved = await host('save', 2, changed);
  assert.equal(
    (await sessions.readAttendeeSessions(f.page.slug, f.cap)).sessions[0].title,
    'Making good things',
  );
  await assert.rejects(
    host('publish', saved.revision, f.value),
    /exact sessions/,
  );
  await host('publish', saved.revision, changed);
  const now = await sessions.readAttendeeSessions(f.page.slug, f.cap);
  assert.equal(now.sessions[0].title, 'Reviewed new title');
  assert.equal(now.bookings.length, 1);
  const cancelled = await input(f, f.cap, 0, 'cancel');
  const result = await sessions.handleAttendeeSessions(f.page.slug, cancelled);
  assert.equal(result.agenda.bookings.length, 0);
  assert.deepEqual(
    (await sessions.handleAttendeeSessions(f.page.slug, cancelled)).accepted,
    result.accepted,
  );
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, {
      ...cancelled,
      action: 'book',
    }),
    /original request/,
  );
});
test('atomic capacity race admits one ticket, rejects overlap and releases explicit cancellation', async (t) => {
  const f = await ready(t);
  const a = await input(f),
    b = await input(f, f.other);
  const outcomes = await Promise.allSettled([
    sessions.handleAttendeeSessions(f.page.slug, a),
    sessions.handleAttendeeSessions(f.page.slug, b),
  ]);
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(
    outcomes.find((r) => r.status === 'rejected').reason.message,
    /full/,
  );
  const winner = outcomes[0].status === 'fulfilled' ? f.cap : f.other,
    loser = winner === f.cap ? f.other : f.cap;
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, await input(f, winner, 2)),
    /overlaps/,
  );
  await sessions.handleAttendeeSessions(f.page.slug, await input(f, winner, 1));
  const counts = await asOwner(() => sessions.readEventSessions(eventId));
  assert.equal(
    counts.counts.find((r) => r.sessionId === f.value.sessions[0].id).booked,
    1,
  );
  assert.equal(
    (await sessions.readAttendeeSessions(f.page.slug, loser)).bookings.length,
    0,
  );
  await sessions.handleAttendeeSessions(
    f.page.slug,
    await input(f, winner, 0, 'cancel'),
  );
  await sessions.handleAttendeeSessions(f.page.slug, await input(f, loser));
});
test('booked publication cannot silently remove, move or reduce capacity; drafts remain private', async (t) => {
  const f = await ready(t);
  f.value.sessions[0].capacity = 2;
  await host('save', 2, f.value);
  await host('publish', 3, f.value);
  await sessions.handleAttendeeSessions(f.page.slug, await input(f));
  await sessions.handleAttendeeSessions(f.page.slug, await input(f, f.other));
  for (const mutate of [
    (v) => ({ ...v, sessions: v.sessions.slice(1) }),
    (v) => ({
      ...v,
      sessions: v.sessions.map((s, i) =>
        i ? s : { ...s, startsAt: '2036-10-24T18:15:00.000Z' },
      ),
    }),
    (v) => ({
      ...v,
      sessions: v.sessions.map((s, i) => (i ? s : { ...s, capacity: 1 })),
    }),
  ]) {
    const current = await asOwner(() => sessions.readEventSessions(eventId));
    const changed = mutate(f.value);
    const saved = await host('save', current.revision, changed);
    await assert.rejects(
      host('publish', saved.revision, changed),
      /Booked sessions|Capacity cannot/,
    );
    const view = await sessions.readAttendeeSessions(f.page.slug, f.cap);
    assert.equal(view.bookings.length, 1);
    assert.equal(view.sessions[0].capacity, 2);
  }
});
test('actual per-admission order identities isolate agendas and reject foreign tickets', async (t) => {
  const f = await ready(t),
    orders = await import('../lib/event-order-store.ts'),
    buyer = rsvp();
  const order = await orders.registerEventOrder(f.page.slug, {
    ...buyer,
    items: [{ ticketId: null, quantity: 3, answers: {}, attendees: [] }],
  });
  const cap = { kind: 'order', manageToken: buyer.manageToken };
  let view = await sessions.readAttendeeSessions(f.page.slug, cap);
  assert.deepEqual(
    view.tickets.map((t) => t.admissionId),
    order.items[0].admissions.map((a) => a.id),
  );
  const base = {
    action: 'book',
    ...cap,
    requestId: crypto.randomUUID(),
    publishedRevision: 1,
    sessionId: f.value.sessions[1].id,
    ...view.tickets[0],
  };
  delete base.name;
  delete base.ticketName;
  await sessions.handleAttendeeSessions(f.page.slug, base);
  await sessions.handleAttendeeSessions(f.page.slug, {
    ...base,
    requestId: crypto.randomUUID(),
    admissionId: view.tickets[1].admissionId,
  });
  view = await sessions.readAttendeeSessions(f.page.slug, cap);
  assert.equal(view.bookings.length, 2);
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, {
      ...base,
      requestId: crypto.randomUUID(),
      ...(await input(f)),
      kind: 'order',
      manageToken: buyer.manageToken,
    }),
    /unavailable/,
  );
  await f.pg.query(
    "UPDATE event_guests SET status='waitlist' WHERE order_id=$1",
    [order.id],
  );
  await assert.rejects(
    sessions.readAttendeeSessions(f.page.slug, cap),
    /unavailable/,
  );
  await f.pg.query("UPDATE event_guests SET status='going' WHERE order_id=$1", [
    order.id,
  ]);
  await orders.manageEventOrder(f.page.slug, {
    action: 'cancel',
    manageToken: buyer.manageToken,
    revision: (
      await orders.manageEventOrder(f.page.slug, {
        action: 'read',
        manageToken: buyer.manageToken,
      })
    ).revision,
  });
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, base),
    /unavailable/,
  );
  assert.equal(
    (await asOwner(() => sessions.readEventSessions(eventId))).counts.length,
    0,
  );
});
test('legacy group RSVPs never invent individual admissions and single RSVP uses exact row identity', async (t) => {
  const f = await ready(t),
    person = rsvp({ partySize: 3 });
  await registration.registerEventGuest(f.page.slug, person);
  const modern = await sessions.readAttendeeSessions(f.page.slug, {
    kind: 'rsvp',
    manageToken: person.manageToken,
  });
  assert.equal(modern.tickets.length, 3);
  await f.pg.exec(
    'ALTER TABLE event_guests DISABLE TRIGGER event_guests_admissions',
  );
  await f.pg.query(
    "UPDATE event_guests SET admissions='[]'::jsonb WHERE event_id=$1",
    [eventId],
  );
  await f.pg.exec(
    'ALTER TABLE event_guests ENABLE TRIGGER event_guests_admissions',
  );
  const group = await sessions.readAttendeeSessions(f.page.slug, {
    kind: 'rsvp',
    manageToken: person.manageToken,
  });
  assert.equal(group.legacyGroup, true);
  assert.deepEqual(group.tickets, []);
  const single = await sessions.readAttendeeSessions(f.page.slug, f.cap);
  assert.equal(single.tickets[0].guestId, single.tickets[0].admissionId);
  const admissionCode = (
    await f.pg.query('SELECT checkin_code FROM event_guests WHERE id=$1', [
      single.tickets[0].guestId,
    ])
  ).rows[0].checkin_code;
  await assert.rejects(
    sessions.readAttendeeSessions(f.page.slug, {
      kind: 'rsvp',
      manageToken: admissionCode,
    }),
    /unavailable/,
  );
});
test('unfulfilled, revoked, archived, foreign and deleted capabilities fail closed', async (t) => {
  const f = await ready(t);
  const booked = await input(f);
  await sessions.handleAttendeeSessions(f.page.slug, booked);
  await assert.rejects(
    runAsUser(foreign, () => sessions.readEventSessions(eventId)),
    /not found|unavailable/i,
  );
  for (const [sql, undo] of [
    [
      "UPDATE studio_users SET enabled=0 WHERE id='owner'",
      "UPDATE studio_users SET enabled=1 WHERE id='owner'",
    ],
    [
      "UPDATE campaign_groups SET archived=1 WHERE id='" + groupId + "'",
      "UPDATE campaign_groups SET archived=0 WHERE id='" + groupId + "'",
    ],
    [
      "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id='" +
        eventId +
        "'",
      "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','false') WHERE id='" +
        eventId +
        "'",
    ],
  ]) {
    await f.pg.exec(sql);
    await assert.rejects(
      sessions.handleAttendeeSessions(f.page.slug, booked),
      /unavailable|not found/i,
    );
    await f.pg.exec(undo);
  }
  const orders = await import('../lib/event-order-store.ts'),
    buyer = rsvp();
  const order = await orders.registerEventOrder(f.page.slug, {
    ...buyer,
    items: [{ ticketId: null, quantity: 1, answers: {}, attendees: [] }],
  });
  const cap = { kind: 'order', manageToken: buyer.manageToken };
  await f.pg.query(
    "INSERT INTO event_payments(id,order_id,event_id,owner_id,organization_id,account_id,mode,currency,amount,state,fulfilled,refund_policy,expires_at) VALUES($1,$2,$3,'owner',$4,'acct_fixture','test','cad',100,'paid',true,'No refunds',now()+interval '1 day')",
    [crypto.randomUUID(), order.id, eventId, groupId],
  );
  await sessions.readAttendeeSessions(f.page.slug, cap);
  await f.pg.query(
    'UPDATE event_payments SET fulfilled=false WHERE order_id=$1',
    [order.id],
  );
  await assert.rejects(
    sessions.readAttendeeSessions(f.page.slug, cap),
    /unavailable/,
  );
  await f.pg.query('DELETE FROM event_guests WHERE id=$1', [booked.guestId]);
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, booked),
    /unavailable/,
  );
  assert.equal(
    (
      await f.pg.query(
        'SELECT count(*)::integer AS n FROM event_session_bookings',
      )
    ).rows[0].n,
    0,
  );
  await f.pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_sessions'))
      .rows[0].n,
    0,
  );
  await assert.rejects(
    sessions.readAttendeeSessions(f.page.slug, f.cap),
    /not found|unavailable/i,
  );
});
test('expiry, revisions, owner canonical receipts and bounded schemas reject unsafe writes', async (t) => {
  const f = await ready(t),
    book = await input(f);
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, {
      ...book,
      publishedRevision: 50,
    }),
    /schedule changed/,
  );
  await assert.rejects(host('save', 0, f.value), /schedule changed/);
  const write = {
    action: 'save',
    requestId: crypto.randomUUID(),
    revision: 2,
    draft: f.value,
  };
  await asOwner(() => sessions.writeEventSessions(eventId, write));
  await asOwner(() => sessions.writeEventSessions(eventId, write));
  await assert.rejects(
    asOwner(() =>
      sessions.writeEventSessions(eventId, {
        ...write,
        draft: { ...f.value, enabled: false },
      }),
    ),
    /original request/,
  );
  await f.pg.query(
    "UPDATE event_sessions SET published=jsonb_set(published,'{expiresAt}','\"2000-01-01T00:00:00.000Z\"') WHERE event_id=$1",
    [eventId],
  );
  assert.equal(
    (await sessions.readAttendeeSessions(f.page.slug, f.cap)).available,
    false,
  );
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, book),
    /expired/,
  );
  assert.equal(
    domain.sessionsDraftSchema.safeParse({
      ...f.value,
      sessions: [f.value.sessions[0], f.value.sessions[0]],
    }).success,
    false,
  );
  assert.equal(
    domain.sessionsDraftSchema.safeParse({
      ...f.value,
      sessions: Array.from({ length: 81 }, () => session()),
    }).success,
    false,
  );
  assert.equal(
    domain.eventSessionSchema.safeParse(
      session({ endsAt: '2036-10-24T17:00:00.000Z' }),
    ).success,
    false,
  );
  assert.equal(
    domain.eventSessionSchema.safeParse(session({ timeZone: 'Bad/zone' }))
      .success,
    false,
  );
});
test('private POST calendar contains booked session facts and no capability URLs; strict origin/size/rate', async (t) => {
  const f = await ready(t);
  await sessions.handleAttendeeSessions(f.page.slug, await input(f));
  const calendar = await sessions.handleAttendeeSessions(f.page.slug, {
    action: 'calendar',
    ...f.cap,
  });
  assert.match(calendar.calendar, /BEGIN:VCALENDAR/);
  assert.match(calendar.calendar, /Making good things/);
  assert.doesNotMatch(
    calendar.calendar,
    /manage|https?:|[?]token|BEGIN:VEVENT.*Later workshop/s,
  );
  assert.ok(!calendar.calendar.includes(f.cap.manageToken));
  const context = { params: Promise.resolve({ slug: f.page.slug }) };
  for (const origin of ['https://evil.example', 'null', undefined]) {
    const request = req({ action: 'read', ...f.cap }, origin);
    if (origin === undefined) request.headers.delete('origin');
    assert.equal((await publicRoute.POST(request, context)).status, 403);
  }
  assert.equal(
    (
      await publicRoute.POST(
        req({ action: 'read', ...f.cap, extra: 'x'.repeat(4000) }),
        context,
      )
    ).status,
    413,
  );
  assert.equal(
    (
      await publicRoute.POST(req({ action: 'read', ...f.cap }), context)
    ).headers.get('Cache-Control'),
    'private, no-store',
  );
  const denied = await hostRoute.GET(req({}), {
    params: Promise.resolve({ id: eventId }),
  });
  assert.equal(denied.status, 401);
  for (let i = 0; i < 240; i++)
    await publicRoute.POST(req({ action: 'read', ...f.cap }), context);
  assert.equal(
    (await publicRoute.POST(req({ action: 'read', ...f.cap }), context)).status,
    429,
  );
});
test('eligibility removal releases reservations permanently and old capability cannot replay after revocation', async (t) => {
  const f = await ready(t),
    book = await input(f);
  await sessions.handleAttendeeSessions(f.page.slug, book);
  await f.pg.query("UPDATE event_guests SET status='waitlist' WHERE id=$1", [
    book.guestId,
  ]);
  assert.equal(
    (
      await f.pg.query(
        'SELECT count(*)::integer AS n FROM event_session_bookings',
      )
    ).rows[0].n,
    0,
  );
  await f.pg.query("UPDATE event_guests SET status='going' WHERE id=$1", [
    book.guestId,
  ]);
  assert.equal(
    (await sessions.readAttendeeSessions(f.page.slug, f.cap)).bookings.length,
    0,
  );
  await f.pg.query('UPDATE event_guests SET manage_hash=$1 WHERE id=$2', [
    await registration.hashEventValue('f'.repeat(64)),
    book.guestId,
  ]);
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, book),
    /unavailable/,
  );
  const orders = await import('../lib/event-order-store.ts'),
    buyer = rsvp();
  const order = await orders.registerEventOrder(f.page.slug, {
    ...buyer,
    items: [{ ticketId: null, quantity: 1, answers: {}, attendees: [] }],
  });
  const cap = { kind: 'order', manageToken: buyer.manageToken };
  const paymentId = crypto.randomUUID();
  await f.pg.query(
    "INSERT INTO event_payments(id,order_id,event_id,owner_id,organization_id,account_id,mode,currency,amount,state,fulfilled,refund_policy,expires_at) VALUES($1,$2,$3,'owner',$4,'acct_fixture','test','cad',100,'paid',true,'No refunds',now()+interval '1 day')",
    [paymentId, order.id, eventId, groupId],
  );
  const ticket = (await sessions.readAttendeeSessions(f.page.slug, cap))
    .tickets[0];
  await sessions.handleAttendeeSessions(f.page.slug, {
    ...book,
    ...cap,
    guestId: ticket.guestId,
    admissionId: ticket.admissionId,
    requestId: crypto.randomUUID(),
  });
  await f.pg.query('UPDATE event_payments SET fulfilled=false WHERE id=$1', [
    paymentId,
  ]);
  assert.equal(
    (
      await f.pg.query(
        'SELECT count(*)::integer AS n FROM event_session_bookings',
      )
    ).rows[0].n,
    0,
  );
  await assert.rejects(
    sessions.readAttendeeSessions(f.page.slug, cap),
    /unavailable/,
  );
});
async function paidSessionTicket(f) {
  const orders = await import('../lib/event-order-store.ts'),
    buyer = rsvp();
  const order = await orders.registerEventOrder(f.page.slug, {
    ...buyer,
    items: [{ ticketId: null, quantity: 1, answers: {}, attendees: [] }],
  });
  const paymentId = crypto.randomUUID(),
    cap = { kind: 'order', manageToken: buyer.manageToken };
  await f.pg.query(
    "INSERT INTO event_payments(id,order_id,event_id,owner_id,organization_id,account_id,mode,currency,amount,state,fulfilled,intent_id,charge_id,session_id,refund_policy,expires_at) VALUES($1,$2,$3,'owner',$4,'acct_fixture','test','cad',100,'paid',true,'pi_fixture','ch_fixture','cs_fixture','Contact host',now()+interval '1 day')",
    [paymentId, order.id, eventId, groupId],
  );
  return { paymentId, order, cap };
}
async function nativeSessionRefund(
  f,
  paymentId,
  amount,
  cancelAdmissions,
  total,
) {
  const revision = (
    await f.pg.query('SELECT revision FROM event_payments WHERE id=$1', [
      paymentId,
    ])
  ).rows[0].revision;
  const refundId = crypto.randomUUID();
  const prepared = await f.pg.query(
    "SELECT irsal_prepare_refund($1,'owner',$2,$3,$4,$5,$6,'requested_by_customer') AS id",
    [
      paymentId,
      revision,
      refundId,
      'digest:' + refundId,
      amount,
      cancelAdmissions,
    ],
  );
  assert.equal(prepared.rows[0].id, refundId);
  await f.pg.query("SELECT irsal_apply_refund($1,$2,'succeeded')", [
    refundId,
    're_' + refundId,
  ]);
  const current = (
    await f.pg.query('SELECT revision FROM event_payments WHERE id=$1', [
      paymentId,
    ])
  ).rows[0].revision;
  const applied = await f.pg.query(
    "SELECT irsal_apply_payment($1,$2,'cs_fixture','paid','pi_fixture','ch_fixture',$3,0) AS applied",
    [paymentId, current, total],
  );
  assert.equal(applied.rows[0].applied, true);
}
test('noncancelling partial and full native refunds preserve bookings and active admission authority', async (t) => {
  const f = await ready(t),
    paid = await paidSessionTicket(f),
    book = await input(f, paid.cap);
  await sessions.handleAttendeeSessions(f.page.slug, book);
  await nativeSessionRefund(f, paid.paymentId, 1, false, 1);
  let agenda = await sessions.readAttendeeSessions(f.page.slug, paid.cap);
  assert.deepEqual(agenda.bookings, [
    {
      sessionId: book.sessionId,
      guestId: book.guestId,
      admissionId: book.admissionId,
    },
  ]);
  assert.equal(agenda.sessions.find((s) => s.id === book.sessionId).booked, 1);
  assert.deepEqual(
    (
      await f.pg.query('SELECT status FROM event_guests WHERE id=$1', [
        book.guestId,
      ])
    ).rows[0],
    { status: 'going' },
  );
  await sessions.handleAttendeeSessions(
    f.page.slug,
    await input(f, paid.cap, 1),
  );
  await nativeSessionRefund(f, paid.paymentId, 99, false, 100);
  agenda = await sessions.readAttendeeSessions(f.page.slug, paid.cap);
  assert.equal(agenda.bookings.length, 2);
  assert.deepEqual(
    (
      await f.pg.query(
        'SELECT state,fulfilled,refunded FROM event_payments WHERE id=$1',
        [paid.paymentId],
      )
    ).rows[0],
    { state: 'paid', fulfilled: true, refunded: 100 },
  );
  await sessions.handleAttendeeSessions(
    f.page.slug,
    await input(f, paid.cap, 0, 'cancel'),
  );
  const after = await sessions.handleAttendeeSessions(
    f.page.slug,
    await input(f, paid.cap, 2),
  );
  assert.equal(after.agenda.bookings.length, 2);
  assert.ok(
    after.agenda.bookings.some((b) => b.sessionId === f.value.sessions[2].id),
  );
  assert.equal(
    (await asOwner(() => sessions.readEventSessions(eventId))).counts.find(
      (c) => c.sessionId === f.value.sessions[2].id,
    ).booked,
    1,
  );
});
test('a full native refund with explicit admission cancellation releases bookings and revokes the agenda', async (t) => {
  const f = await ready(t),
    paid = await paidSessionTicket(f),
    book = await input(f, paid.cap);
  await sessions.handleAttendeeSessions(f.page.slug, book);
  await nativeSessionRefund(f, paid.paymentId, 100, true, 100);
  assert.deepEqual(
    (
      await f.pg.query('SELECT status FROM event_guests WHERE id=$1', [
        book.guestId,
      ])
    ).rows[0],
    { status: 'cancelled' },
  );
  assert.equal(
    (
      await f.pg.query(
        'SELECT count(*)::integer AS n FROM event_session_bookings WHERE guest_id=$1',
        [book.guestId],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (await asOwner(() => sessions.readEventSessions(eventId))).counts.length,
    0,
  );
  await assert.rejects(
    sessions.readAttendeeSessions(f.page.slug, paid.cap),
    /unavailable/,
  );
  await assert.rejects(
    sessions.handleAttendeeSessions(f.page.slug, {
      ...book,
      requestId: crypto.randomUUID(),
      sessionId: f.value.sessions[1].id,
    }),
    /unavailable/,
  );
});
