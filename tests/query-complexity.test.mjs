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
const discovery = await import('../lib/event-discovery-store.ts');
const orders = await import('../lib/event-order-store.ts');
const finance = await import('../lib/event-finance-store.ts');
const operations = await import('../lib/event-operations-store.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const asOwner = (fn) => runAsUser(owner, fn);
const groupId = 'b0000000-0000-4000-8000-000000000000';
const id = (n) => 'b0000000-0000-4000-8000-' + String(n).padStart(12, '0');

async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  t.after(async () => {
    state.db = null;
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  return pg;
}
async function event(
  pg,
  n,
  { listed = false, starts = null, ends = null } = {},
) {
  const eventId = id(n);
  const campaign = { ...blankCampaign('Event ' + n, groupId), id: eventId };
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,1,now())",
    [eventId, campaign.name, groupId, campaign],
  );
  await pg.query(
    "INSERT INTO event_registrations(event_id,owner_id,slug,state,snapshot,ticketing) VALUES($1,'owner',$2,$3,$4,$5)",
    [
      eventId,
      id(100000 + n),
      listed ? 'open' : 'draft',
      listed
        ? {
            title: 'Supper ' + n,
            description: n % 3 ? 'Long table' : 'Rooftop dinner',
            venue: 'Hall ' + (n % 4),
            date: '',
            time: '',
            organizer: 'Northstar',
          }
        : null,
      {
        listing: listed ? 'public' : 'unlisted',
        startsAt: starts,
        endsAt: ends,
      },
    ],
  );
  return eventId;
}
async function walk(read, cursorKey = 'nextCursor') {
  const pages = [];
  let after = '';
  for (let page = 1; page < 50; page++) {
    const result = await read({ page, after });
    pages.push(result);
    if (!result[cursorKey]) break;
    after = result[cursorKey];
  }
  return pages;
}

test('discovery cursor pages equal offset pages, keep unscheduled events last and skip ended events', async (t) => {
  const pg = await setup(t);
  for (let n = 1; n <= 60; n++)
    await event(pg, n, {
      listed: true,
      // Repeated starts exercise the slug tie-breaker.
      starts:
        n % 7
          ? `2036-01-${String((n % 20) + 1).padStart(2, '0')}T10:00:00Z`
          : null,
      ends: n === 5 ? '2020-01-01T00:00:00Z' : null,
    });
  const seek = await walk((q) =>
    discovery.readEventDirectory({ page: q.page, after: q.after }),
  );
  const offset = [];
  for (let page = 1; page <= seek.length; page++)
    offset.push(await discovery.readEventDirectory({ page }));
  const slugs = (pages) => pages.flatMap((p) => p.events.map((e) => e.slug));
  assert.deepEqual(slugs(seek), slugs(offset));
  assert.equal(slugs(seek).length, 59);
  assert.equal(new Set(slugs(seek)).size, 59);
  assert(!slugs(seek).includes(id(100005)), 'ended event is hidden');
  const unscheduled = seek.flatMap((p) => p.events).filter((e) => !e.startsAt);
  assert.deepEqual(
    seek.flatMap((p) => p.events).slice(-unscheduled.length),
    unscheduled,
  );
  assert.equal(
    (await discovery.readEventDirectory({ q: 'rooftop' })).events.length,
    20,
  );
  assert.equal(
    (await discovery.readEventDirectory({ location: 'hall 2' })).events.length,
    15,
  );
  await assert.rejects(
    discovery.readEventDirectory({ after: 'not a cursor' }),
    /Invalid event page/,
  );
});

test('order and payment cursor pages equal offset pages across identical timestamps', async (t) => {
  const pg = await setup(t);
  const eventId = await event(pg, 1);
  for (let n = 1; n <= 120; n++) {
    const orderId = id(200000 + n);
    // Pairs share a timestamp, so id ordering decides the boundary.
    const at = new Date(
      Date.UTC(2036, 0, 1, 0, 0, Math.floor(n / 2)),
    ).toISOString();
    await pg.query(
      "INSERT INTO event_orders(id,event_id,owner_id,name,email,request_id,request_hash,manage_hash,created_at) VALUES($1,$2,'owner',$3,$4,$1,'h',$1,$5)",
      [orderId, eventId, 'Buyer ' + n, 'buyer' + n + '@example.test', at],
    );
    await pg.query(
      "INSERT INTO event_payments(id,order_id,event_id,owner_id,organization_id,account_id,mode,currency,amount,refund_policy,expires_at,created_at) VALUES($1,$2,$3,'owner',$4,'acct','live','cad',100,'none',now(),$5)",
      ['pay-' + n, orderId, eventId, groupId, at],
    );
  }
  const seekOrders = await walk((q) =>
    asOwner(() => orders.readOwnedOrders(eventId, q)),
  );
  const offsetOrders = [];
  for (let page = 1; page <= seekOrders.length; page++)
    offsetOrders.push(
      await asOwner(() => orders.readOwnedOrders(eventId, { page })),
    );
  const orderIds = (pages) => pages.flatMap((p) => p.orders.map((o) => o.id));
  assert.deepEqual(orderIds(seekOrders), orderIds(offsetOrders));
  assert.equal(new Set(orderIds(seekOrders)).size, 120);
  assert(seekOrders[0].orders.every((o) => !('cursor_time' in o)));
  assert.equal(
    (
      await asOwner(() =>
        orders.readOwnedOrders(eventId, { search: 'BUYER12@' }),
      )
    ).orders.length,
    1,
  );

  const seekFinance = await walk((q) =>
    asOwner(() => finance.readEventFinance(eventId, q)),
  );
  const offsetFinance = [];
  for (let page = 1; page <= seekFinance.length; page++)
    offsetFinance.push(
      await asOwner(() => finance.readEventFinance(eventId, { page })),
    );
  const paymentIds = (pages) => pages.flatMap((p) => p.rows.map((r) => r.id));
  assert.deepEqual(paymentIds(seekFinance), paymentIds(offsetFinance));
  assert.equal(new Set(paymentIds(seekFinance)).size, 120);
  assert(seekFinance[0].rows.every((r) => !('cursorTime' in r)));
  assert.equal(seekFinance[2].total, 120);
});

test('search, admission and discovery predicates can use their indexes', async (t) => {
  const pg = await setup(t);
  await event(pg, 1);
  await pg.exec('SET enable_seqscan=off');
  const plan = async (sql, params = []) =>
    (await pg.query('EXPLAIN ' + sql, params)).rows
      .map((row) => row['QUERY PLAN'])
      .join('\n');
  await pg.exec('SET enable_indexscan=off');
  for (const [sql, index] of [
    [
      "SELECT id FROM event_guests WHERE irsal_guest_search(name,email,admissions) LIKE '%ada%'",
      'event_guests_search',
    ],
    [
      'SELECT id FROM event_guests WHERE admissions @> \'[{"id":"x"}]\'',
      'event_guests_admissions',
    ],
    [
      "SELECT order_id FROM event_guests WHERE order_id IS NOT NULL AND irsal_admission_search(admissions) LIKE '%ada%'",
      'event_guests_admission_search',
    ],
    [
      "SELECT id FROM event_orders WHERE (lower(name)||chr(1)||lower(email)||chr(1)||lower(id)) LIKE '%ada%'",
      'event_orders_search',
    ],
  ]) {
    assert.match(await plan(sql), new RegExp(index), index);
  }
  // Discovery indexes share one partial predicate, so each check removes the
  // alternatives to show the planner can match that expression.
  const discoveryIndexes = [
    'event_registration_discovery',
    'event_registration_discovery_live',
    'event_registration_discovery_search',
    'event_registration_discovery_venue',
  ];
  const listed =
    "SELECT slug FROM event_registrations r WHERE r.state<>'draft' AND r.snapshot IS NOT NULL AND r.ticketing->>'listing'='public' AND ";
  for (const [where, index] of [
    [
      "irsal_discovery_search(r.snapshot,r.ticketing) LIKE '%jazz%'",
      'event_registration_discovery_search',
    ],
    [
      "lower(COALESCE(r.snapshot->>'venue','')) LIKE '%hall%'",
      'event_registration_discovery_venue',
    ],
    [
      'irsal_discovery_end(r.ticketing,r.snapshot)>now()',
      'event_registration_discovery_live',
    ],
  ]) {
    await pg.exec('BEGIN');
    for (const other of discoveryIndexes)
      if (other !== index) await pg.exec('DROP INDEX ' + other);
    assert.match(await plan(listed + where), new RegExp(index), index);
    await pg.exec('ROLLBACK');
  }
});

test('guest search keeps literal wildcards and matches attendee names', async (t) => {
  const pg = await setup(t);
  const eventId = await event(pg, 1);
  await pg.query(
    "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,source) VALUES($1,$2,'owner','Ada Lovelace','ada@example.test',1,'going','manual'),($3,$2,'owner','Grace','100%@example.test',1,'going','manual')",
    [id(300001), eventId, id(300002)],
  );
  const names = async (search) =>
    (
      await asOwner(() => operations.readEventGuests(eventId, { search }))
    ).guests.map((g) => g.name);
  assert.deepEqual(await names('LOVELACE'), ['Ada Lovelace']);
  assert.deepEqual(await names('100%'), ['Grace']);
  assert.deepEqual(await names('_'), []);
});
