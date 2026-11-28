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
  price: 2500,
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

const payments = await import('../lib/event-payment-store.ts');
const webhookRoute =
  await import('../app/api/payments/stripe/webhook/route.ts');
const paymentRoute =
  await import('../app/api/events/[id]/orders/[orderId]/payment/route.ts');
async function connected(t, { capacity = 4, types } = {}) {
  const base = await setup(t);
  state.env = {
    STRIPE_SECRET_KEY: 'sk_test_' + 'isolatedfixtureonly',
    STRIPE_CONNECT_CLIENT_ID: 'ca_fixture',
    STRIPE_MODE: 'test',
    STRIPE_PUBLIC_BASE_URL: 'https://studio.example',
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'isolatedfixtureonly',
    STRIPE_TICKETS_ENABLED: 'true',
  };
  await base.pg.query(
    "INSERT INTO organizer_payment_accounts(organization_id,owner_id,account_id,mode,state,charges_enabled,payouts_enabled,details_submitted) VALUES($1,'owner','acct_Organizer','test','connected',true,true,true)",
    [groupId],
  );
  const paid = ticket({ capacity, maxPerOrder: Math.min(capacity, 10) }),
    free = ticket({ price: 0, name: 'Free workshop', capacity: 10 });
  const config = settings({
    contactEmail: 'owner@example.test',
    tickets: types ?? [paid, free],
  });
  await save(config);
  const page = await publish({ capacity });
  const requests = [],
    sessions = new Map(),
    intents = new Map(),
    charges = new Map(),
    refunds = new Map(),
    keys = new Map();
  const fail = {
    checkoutOnce: false,
    refundOnce: false,
    checkoutInvalid: false,
    refundInvalid: false,
    refundPending: false,
    offline: false,
  };
  let sessionNumber = 0,
    refundNumber = 0;
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname,
      method = init.method ?? 'GET',
      headers = new Headers(init.headers),
      body = init.body ?? '';
    requests.push({
      path,
      method,
      account: headers.get('Stripe-Account'),
      key: headers.get('Idempotency-Key'),
      body,
    });
    if (fail.offline) throw Error('Simulated provider outage');
    if (path === '/v1/accounts/acct_Organizer')
      return Response.json({
        id: 'acct_Organizer',
        type: 'standard',
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      });
    assert.equal(
      headers.get('Stripe-Account'),
      'acct_Organizer',
      'every financial call is scoped to the organizer',
    );
    const key = headers.get('Idempotency-Key');
    if (method === 'POST' && key && keys.has(key)) {
      const saved = keys.get(key);
      assert.equal(body, saved.body, 'retries preserve exact canonical bytes');
      return Response.json(saved.response);
    }
    if (path === '/v1/checkout/sessions' && method === 'POST') {
      if (fail.checkoutInvalid)
        return Response.json(
          { error: { type: 'invalid_request_error' } },
          { status: 400 },
        );
      const params = new URLSearchParams(body),
        id = 'cs_test_' + ++sessionNumber;
      let amount = 0;
      for (let i = 0; params.has(`line_items[${i}][quantity]`); i++)
        amount +=
          Number(params.get(`line_items[${i}][quantity]`)) *
          Number(params.get(`line_items[${i}][price_data][unit_amount]`));
      const session = {
        id,
        livemode: false,
        status: 'open',
        payment_status: 'unpaid',
        amount_total: amount,
        currency: params.get('line_items[0][price_data][currency]'),
        client_reference_id: params.get('client_reference_id'),
        metadata: {
          irsal_payment_id: params.get('metadata[irsal_payment_id]'),
        },
        payment_intent: null,
        url: 'https://checkout.stripe.com/c/pay/' + id,
        expires_at: Number(params.get('expires_at')),
      };
      sessions.set(id, session);
      keys.set(key, { body, response: structuredClone(session) });
      if (fail.checkoutOnce) {
        fail.checkoutOnce = false;
        throw Error('Checkout response lost after Stripe accepted it');
      }
      return Response.json(session);
    }
    if (path.startsWith('/v1/checkout/sessions/'))
      return Response.json(sessions.get(path.split('/').at(-1)));
    if (path.startsWith('/v1/payment_intents/'))
      return Response.json(intents.get(path.split('/').at(-1)));
    if (path.startsWith('/v1/charges/'))
      return Response.json(charges.get(path.split('/').at(-1)));
    if (path === '/v1/refunds' && method === 'GET')
      return Response.json({
        has_more: false,
        data: [...refunds.values()].filter(
          (r) =>
            r.payment_intent ===
            new URL(url).searchParams.get('payment_intent'),
        ),
      });
    if (path === '/v1/refunds' && method === 'POST') {
      if (fail.refundInvalid)
        return Response.json(
          { error: { type: 'invalid_request_error' } },
          { status: 400 },
        );
      const params = new URLSearchParams(body),
        intent = intents.get(params.get('payment_intent')),
        charge = charges.get(intent.latest_charge);
      const refund = {
        id: 're_' + ++refundNumber,
        amount: Number(params.get('amount')),
        currency: charge.currency,
        payment_intent: intent.id,
        status: fail.refundPending ? 'pending' : 'succeeded',
        metadata: { irsal_refund_id: params.get('metadata[irsal_refund_id]') },
      };
      refunds.set(refund.id, refund);
      keys.set(key, { body, response: structuredClone(refund) });
      if (refund.status === 'succeeded')
        charge.amount_refunded += refund.amount;
      if (fail.refundOnce) {
        fail.refundOnce = false;
        throw Error('Refund response lost after Stripe accepted it');
      }
      return Response.json(refund);
    }
    if (path.startsWith('/v1/refunds/'))
      return Response.json(refunds.get(path.split('/').at(-1)));
    throw Error('Unexpected provider call: ' + method + ' ' + path);
  };
  function settle(session = [...sessions.values()].at(-1)) {
    session.status = 'complete';
    session.payment_status = 'paid';
    session.payment_intent = 'pi_' + session.id.replaceAll('_', '');
    session.url = null;
    const chargeId = 'ch_' + session.id.replaceAll('_', '');
    intents.set(session.payment_intent, {
      id: session.payment_intent,
      livemode: false,
      amount: session.amount_total,
      currency: session.currency,
      status: 'succeeded',
      metadata: session.metadata,
      latest_charge: chargeId,
    });
    charges.set(chargeId, {
      id: chargeId,
      livemode: false,
      paid: true,
      amount: session.amount_total,
      amount_refunded: 0,
      currency: session.currency,
      payment_intent: session.payment_intent,
      disputed: false,
    });
    return session;
  }
  const buy = (items = [[paid.id, 1]], patch = {}) =>
    orderInput(items, {
      acceptedTotal: items.reduce(
        (n, [id, q]) =>
          n + q * (config.tickets.find((t) => t.id === id)?.price ?? 0),
        0,
      ),
      acceptedCurrency: 'cad',
      ...patch,
    });
  return {
    ...base,
    paid,
    free,
    config,
    page,
    requests,
    sessions,
    intents,
    charges,
    refunds,
    keys,
    fail,
    settle,
    buy,
  };
}
async function deliver(
  object,
  type = 'checkout.session.completed',
  patch = {},
  timestamp = Math.floor(Date.now() / 1000),
) {
  const raw = JSON.stringify({
    id: 'evt_' + crypto.randomUUID().replaceAll('-', ''),
    account: 'acct_Organizer',
    livemode: false,
    type,
    data: { object },
    ...patch,
  });
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(state.env.STRIPE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = [
    ...new Uint8Array(
      await crypto.subtle.sign(
        'HMAC',
        key,
        new TextEncoder().encode(timestamp + '.' + raw),
      ),
    ),
  ]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
  return webhookRoute.POST(
    new Request('https://studio.example/api/payments/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': `t=${timestamp},v1=${digest}` },
      body: raw,
    }),
  );
}
const privateOrder = (f, input, action = 'read') =>
  orders.manageEventOrder(f.page.slug, {
    manageToken: input.manageToken,
    action,
  });
const refundInput = (payment, patch = {}) => ({
  action: 'refund',
  requestId: crypto.randomUUID(),
  revision: payment.revision,
  amount: payment.amount - payment.refunded,
  cancelTickets: false,
  reason: 'requested_by_customer',
  ...patch,
});

test('paid ticket prices are server-owned, configuration gated, and cannot use either free registration route', async (t) => {
  const f = await connected(t),
    input = f.buy();
  state.env.STRIPE_TICKETS_ENABLED = 'false';
  await assert.rejects(orders.registerEventOrder(f.page.slug, input), {
    status: 503,
  });
  state.env.STRIPE_TICKETS_ENABLED = 'true';
  for (const patch of [
    { acceptedTotal: 1 },
    { acceptedCurrency: 'usd' },
    { acceptedTotal: undefined },
  ])
    await assert.rejects(
      orders.registerEventOrder(f.page.slug, { ...input, ...patch }),
      { status: 409 },
    );
  await assert.rejects(
    registration.registerEventGuest(f.page.slug, rsvp({ ticketId: f.paid.id })),
    { status: 409 },
  );
  assert.equal(f.sessions.size, 0);
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_orders'))
      .rows[0].n,
    0,
  );
});

test('a direct-charge checkout holds inventory, verifies payment, and issues each admission exactly once', async (t) => {
  const f = await connected(t),
    input = f.buy([
      [f.paid.id, 2],
      [f.free.id, 1],
    ]);
  const first = await orders.registerEventOrder(f.page.slug, input);
  assert.equal(first.status, 'pending');
  assert.equal(first.items.length, 0);
  assert.equal(first.payment.amount, 5000);
  assert.equal(first.payment.state, 'open');
  const request = f.requests.find((r) => r.method === 'POST');
  const params = new URLSearchParams(request.body);
  assert.equal(request.account, 'acct_Organizer');
  assert.equal(params.get('mode'), 'payment');
  assert.equal(params.get('payment_method_types[0]'), 'card');
  assert(!request.body.includes('transfer_data'));
  assert(!request.body.includes(input.manageToken));
  assert.equal((await privateOrder(f, input)).status, 'pending');
  const session = f.settle(),
    webhook = await deliver(session, undefined, { id: 'evt_sameReceipt' });
  assert.equal(webhook.status, 200, await webhook.text());
  const paid = await privateOrder(f, input);
  assert.equal(paid.status, 'going');
  assert.equal(paid.payment.state, 'paid');
  assert.equal(paid.payment.fulfilled, true);
  assert.equal(paid.canCancel, false);
  assert.equal(paid.items.flatMap((i) => i.admissions).length, 3);
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_payment_holds'))
      .rows[0].n,
    0,
  );
  assert.equal(
    (await deliver(session, undefined, { id: 'evt_sameReceipt' })).status,
    200,
  );
  const retry = await orders.registerEventOrder(f.page.slug, input);
  assert.deepEqual(
    retry.items.map((i) => i.id),
    paid.items.map((i) => i.id),
  );
  assert.equal(f.sessions.size, 1);
  await assert.rejects(
    orders.manageEventOrder(f.page.slug, {
      manageToken: input.manageToken,
      action: 'cancel',
      revision: paid.revision,
    }),
    { status: 409 },
  );
  await assert.rejects(
    asOwner(() =>
      orders.changeOwnedOrder(eventId, paid.id, {
        revision: paid.revision,
        status: 'cancelled',
      }),
    ),
    { status: 409 },
  );
});

test('inventory holds cover free, manual and mixed orders, survive price edits, and block destructive changes', async (t) => {
  const f = await connected(t, { capacity: 2 }),
    input = f.buy([[f.paid.id, 2]]);
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  assert.equal((await registration.readPublicEvent(f.page.slug)).full, true);
  await assert.rejects(orders.registerEventOrder(f.page.slug, f.buy()), {
    status: 409,
  });
  await assert.rejects(
    asOwner(() =>
      store.addEventGuest(eventId, {
        id: crypto.randomUUID(),
        name: 'Manual',
        email: '',
        partySize: 1,
        status: 'going',
        notes: '',
      }),
    ),
    { status: 409 },
  );
  const waiting = await orders.registerEventOrder(
    f.page.slug,
    orderInput([[f.free.id, 1]]),
  );
  assert.equal(waiting.status, 'waitlist');
  await assert.rejects(
    f.pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]),
    /pending/,
  );
  await assert.rejects(
    f.pg.query(
      "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
      [eventId],
    ),
    /pending/,
  );
  await assert.rejects(publish({ capacity: 1 }), { status: 409 });
  const changed = structuredClone(f.config);
  changed.tickets[0].price = 4900;
  changed.tickets[0].closesAt = '2020-01-01T00:00:00Z';
  await save(changed, 1);
  await publish({ state: 'closed' });
  const session = f.settle();
  assert.equal((await deliver(session)).status, 200);
  const paid = await privateOrder(f, input);
  assert.equal(paid.payment.amount, 5000);
  assert.equal(paid.status, 'going');
  assert.equal(
    (await asOwner(() => orders.readOwnedOrders(eventId))).orders.find(
      (o) => o.id === checkout.id,
    ).quantity,
    2,
  );
});

test('lost checkout acknowledgement replays its exact account and body, while old ambiguous attempts fail closed', async (t) => {
  const f = await connected(t),
    input = f.buy();
  f.fail.checkoutOnce = true;
  await assert.rejects(orders.registerEventOrder(f.page.slug, input), /lost/);
  const first = await privateOrder(f, input);
  assert.equal(first.payment.state, 'creating');
  assert.equal(first.items.length, 0);
  await assert.rejects(
    orders.registerEventOrder(f.page.slug, { ...input, name: 'Different' }),
    { status: 409 },
  );
  const resumed = await orders.registerEventOrder(f.page.slug, input);
  assert.equal(resumed.payment.state, 'open');
  assert.equal(f.sessions.size, 1);
  const second = f.buy();
  f.fail.checkoutOnce = true;
  await assert.rejects(orders.registerEventOrder(f.page.slug, second));
  const saved = await privateOrder(f, second);
  await f.pg.query(
    "UPDATE event_payments SET first_sent_at=now()-interval '24 hours' WHERE id=$1",
    [saved.payment.id],
  );
  const before = f.requests.length;
  await assert.rejects(orders.registerEventOrder(f.page.slug, second), {
    status: 409,
  });
  assert.equal(f.requests.length, before);
  assert.equal(f.sessions.size, 2);
  assert.equal(
    (
      await f.pg.query(
        'SELECT sum(quantity)::integer AS n FROM event_payment_holds',
      )
    ).rows[0].n,
    2,
  );
});

test('webhooks require an untampered fresh signature, exact connected account, mode and immutable amount', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const first = await orders.registerEventOrder(f.page.slug, input);
  const session = f.settle();
  assert.equal(
    (
      await webhookRoute.POST(
        new Request('https://studio.example/api/payments/stripe/webhook', {
          method: 'POST',
          body: JSON.stringify(session),
        }),
      )
    ).status,
    400,
  );
  assert.equal(
    (await deliver(session, undefined, {}, Math.floor(Date.now() / 1000) - 600))
      .status,
    400,
  );
  assert.equal(
    (await deliver(session, undefined, { livemode: true })).status,
    400,
  );
  assert.equal(
    (await deliver(session, undefined, { account: 'acct_Foreign' })).status,
    200,
  );
  assert.equal((await privateOrder(f, input)).status, 'pending');
  session.amount_total += 1;
  assert.equal((await deliver(session)).status, 502);
  session.amount_total -= 1;
  assert.equal((await privateOrder(f, input)).status, 'pending');
  assert.equal((await deliver(session)).status, 200);
  session.status = 'expired';
  session.payment_status = 'unpaid';
  assert.equal(
    (await deliver(session, 'checkout.session.expired')).status,
    200,
  );
  assert.equal((await privateOrder(f, input)).payment.state, 'paid');
  assert.equal((await privateOrder(f, input)).id, first.id);
});

test('only a verified expiry or definitive creation failure releases reservations', async (t) => {
  const f = await connected(t, { capacity: 1 }),
    input = f.buy();
  await orders.registerEventOrder(f.page.slug, input);
  const session = [...f.sessions.values()][0];
  f.fail.offline = true;
  await assert.rejects(privateOrder(f, input, 'refresh'));
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_payment_holds'))
      .rows[0].n,
    1,
  );
  f.fail.offline = false;
  session.status = 'expired';
  const expired = await privateOrder(f, input, 'refresh');
  assert.equal(expired.payment.state, 'expired');
  assert.equal(expired.status, 'cancelled');
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_payment_holds'))
      .rows[0].n,
    0,
  );
  f.fail.checkoutInvalid = true;
  const next = f.buy();
  await assert.rejects(orders.registerEventOrder(f.page.slug, next), {
    status: 502,
  });
  assert.equal((await privateOrder(f, next)).payment.state, 'failed');
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_payment_holds'))
      .rows[0].n,
    0,
  );
});

test('partial and full refunds use the original account, are idempotent, and cancel tickets only after success', async (t) => {
  const f = await connected(t),
    input = f.buy([[f.paid.id, 2]]);
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let receipt = await privateOrder(f, input, 'refresh');
  const partial = refundInput(receipt.payment, { amount: 1000 });
  let result = await asOwner(() =>
    payments.manageOwnedPayment(eventId, checkout.id, partial),
  );
  assert.equal(result.refunded, 1000);
  assert.equal((await privateOrder(f, input)).status, 'going');
  await asOwner(() =>
    payments.manageOwnedPayment(eventId, checkout.id, partial),
  );
  assert.equal(f.refunds.size, 1);
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(eventId, checkout.id, {
        ...partial,
        amount: 2000,
      }),
    ),
    { status: 409 },
  );
  receipt = await privateOrder(f, input);
  const full = refundInput(receipt.payment, { cancelTickets: true });
  result = await asOwner(() =>
    payments.manageOwnedPayment(eventId, checkout.id, full),
  );
  assert.equal(result.refunded, 5000);
  assert.equal(result.refundState, 'succeeded');
  assert.equal((await privateOrder(f, input)).status, 'cancelled');
  assert.equal(
    (await f.pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    0,
  );
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(
        eventId,
        checkout.id,
        refundInput(result, { amount: 1 }),
      ),
    ),
    { status: 409 },
  );
  assert.equal(f.refunds.size, 2);
  assert(
    f.requests
      .filter((r) => r.path === '/v1/refunds')
      .every((r) => r.account === 'acct_Organizer'),
  );
});

test('ambiguous refunds resume the same receipt and pending cancellation blocks admission and another refund', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let receipt = await privateOrder(f, input, 'refresh');
  const request = refundInput(receipt.payment, { cancelTickets: true });
  f.fail.refundOnce = true;
  await assert.rejects(
    asOwner(() => payments.manageOwnedPayment(eventId, checkout.id, request)),
    /lost/,
  );
  receipt = await privateOrder(f, input);
  assert.equal(receipt.payment.refundState, 'unknown');
  assert.equal(receipt.status, 'going');
  const guest = (await asOwner(() => store.readEventGuests(eventId))).guests[0];
  await assert.rejects(
    asOwner(() =>
      ticketStore.checkInEventTicket(eventId, {
        code: guest.admissions[0].id,
        revision: guest.revision,
        checkIn: true,
      }),
    ),
    { status: 409 },
  );
  await asOwner(() =>
    payments.manageOwnedPayment(eventId, checkout.id, { action: 'refresh' }),
  );
  receipt = await privateOrder(f, input);
  assert.equal(receipt.payment.refundState, 'succeeded');
  assert.equal(receipt.status, 'cancelled');
  assert.equal(f.refunds.size, 1);
});

test('refund APIs preserve auth, ownership, origin and reviewed balances', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  const receipt = await privateOrder(f, input, 'refresh');
  const context = {
      params: Promise.resolve({ id: eventId, orderId: checkout.id }),
    },
    body = refundInput(receipt.payment);
  assert.equal((await paymentRoute.POST(req(body), context)).status, 401);
  assert.equal(
    (await runAsUser(foreign, () => paymentRoute.POST(req(body), context)))
      .status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        paymentRoute.POST(req(body, 'https://evil.example'), context),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await asOwner(() =>
        paymentRoute.POST(req({ ...body, revision: 1 }), context),
      )
    ).status,
    409,
  );
  assert.equal(f.refunds.size, 0);
});

test('pending and failed refunds never become confirmed money or release valid admissions', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let receipt = await privateOrder(f, input, 'refresh');
  f.fail.refundPending = true;
  await asOwner(() =>
    payments.manageOwnedPayment(
      eventId,
      checkout.id,
      refundInput(receipt.payment, { cancelTickets: true }),
    ),
  );
  receipt = await privateOrder(f, input);
  assert.equal(receipt.payment.refunded, 0);
  assert.equal(receipt.payment.refundPending, 2500);
  assert.equal(receipt.status, 'going');
  const providerRefund = [...f.refunds.values()][0];
  providerRefund.status = 'failed';
  assert.equal((await deliver(providerRefund, 'refund.failed')).status, 200);
  receipt = await privateOrder(f, input);
  assert.equal(receipt.payment.refunded, 0);
  assert.equal(receipt.payment.refundPending, 0);
  assert.equal(receipt.payment.refundState, 'failed');
  assert.equal(receipt.status, 'going');
  f.fail.refundPending = false;
  await asOwner(() =>
    payments.manageOwnedPayment(
      eventId,
      checkout.id,
      refundInput(receipt.payment, { cancelTickets: true }),
    ),
  );
  assert.equal((await privateOrder(f, input)).payment.refunded, 2500);
});

test('simultaneous buyers cannot oversell, and stale reconciliation cannot replace a newer payment receipt', async (t) => {
  const f = await connected(t, { capacity: 1 });
  const one = f.buy(),
    two = f.buy();
  const results = await Promise.allSettled([
    orders.registerEventOrder(f.page.slug, one),
    orders.registerEventOrder(f.page.slug, two),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(f.sessions.size, 1);
  const order = results.find((r) => r.status === 'fulfilled').value,
    before = (
      await f.pg.query('SELECT * FROM event_payments WHERE id=$1', [
        order.payment.id,
      ])
    ).rows[0];
  f.settle();
  await payments.reconcilePayment(order.payment.id);
  const stale = await f.pg.query(
    "SELECT irsal_apply_payment($1,$2,$3,'open',NULL,NULL,0,0) AS applied",
    [before.id, before.revision, before.session_id],
  );
  assert.equal(stale.rows[0].applied, false);
  assert.equal((await payments.readOrderPayment(order.id)).state, 'paid');
  await assert.rejects(save({ ...f.config, currency: 'usd' }, 1), {
    status: 409,
  });
});

test('financial receipts survive event deletion while buyer details and checkout bodies are removed', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  await privateOrder(f, input, 'refresh');
  await f.pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  const ledger = (
    await f.pg.query('SELECT * FROM event_payments WHERE id=$1', [
      checkout.payment.id,
    ])
  ).rows[0];
  assert.equal(ledger.order_id, null);
  assert.equal(ledger.amount, 2500);
  assert.equal(ledger.account_id, 'acct_Organizer');
  assert(!JSON.stringify(ledger).includes(input.email));
  assert.equal(
    (
      await f.pg.query(
        'SELECT count(*)::integer AS n FROM event_payment_payloads',
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_orders'))
      .rows[0].n,
    0,
  );
  await payments.reconcilePayment(checkout.payment.id);
});

test('disabled owners cannot receive new admissions; a verified full refund releases the unresolved hold', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  const session = f.settle();
  await f.pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  assert.equal((await deliver(session)).status, 200);
  const blocked = await payments.readOrderPayment(checkout.id);
  assert.equal(blocked.state, 'paid');
  assert.equal(blocked.fulfilled, false);
  assert.match(blocked.attention, /unavailable/);
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_guests'))
      .rows[0].n,
    0,
  );
  f.refunds.set('re_external', {
    id: 're_external',
    amount: 2500,
    currency: 'cad',
    payment_intent: session.payment_intent,
    status: 'succeeded',
    metadata: {},
  });
  await payments.reconcilePayment(checkout.payment.id);
  assert.equal(
    (await f.pg.query('SELECT count(*)::integer AS n FROM event_payment_holds'))
      .rows[0].n,
    0,
  );
  await f.pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
});

const attendeeRequest = (payment, patch = {}) => ({
  requestId: crypto.randomUUID(),
  revision: payment.revision,
  amount: payment.amount - payment.refunded,
  reason: 'I can no longer attend the event.',
  ...patch,
});
const askRefund = (f, input, refund) =>
  orders.manageEventOrder(f.page.slug, {
    manageToken: input.manageToken,
    action: 'request_refund',
    refund,
  });

test('attendee refund requests require the private order capability and preserve one exact attempt without moving money', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  await assert.rejects(askRefund(f, input, attendeeRequest(checkout.payment)), {
    status: 409,
  });
  f.settle();
  const paid = await privateOrder(f, input, 'refresh'),
    request = attendeeRequest(paid.payment),
    before = f.requests.length;
  await assert.rejects(
    askRefund(f, { ...input, manageToken: 'a'.repeat(64) }, request),
    { status: 404 },
  );
  await assert.rejects(askRefund(f, input, { ...request, amount: 2501 }), {
    status: 409,
  });
  const results = await Promise.all([
    askRefund(f, input, request),
    askRefund(f, input, request),
  ]);
  for (const result of results) {
    assert.equal(result.payment.requests.length, 1);
    assert.equal(result.payment.requests[0].reason, request.reason);
    assert.equal(result.payment.requests[0].state, 'requested');
    assert.equal(result.status, 'going');
    assert.equal(result.payment.refunded, 0);
  }
  assert.equal(f.requests.length, before);
  await assert.rejects(
    askRefund(f, input, {
      ...request,
      reason: 'Changed reason for the same identity.',
    }),
    { status: 409 },
  );
  await assert.rejects(askRefund(f, input, attendeeRequest(paid.payment)), {
    status: 409,
  });
  const inbox = await asOwner(() =>
    orders.readOwnedOrders(eventId, { refundRequests: 'pending' }),
  );
  assert.equal(inbox.orders.length, 1);
  assert.equal(inbox.orders[0].refundRequested, true);
});

test('refund requests retain the purchased policy and record deadline exceptions without promising automatic approval', async (t) => {
  const f = await connected(t),
    input = f.buy();
  const startsAt = new Date(Date.now() + 86400000).toISOString();
  await save(
    {
      ...f.config,
      refundPolicy: '7_days',
      startsAt,
    },
    1,
  );
  await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  const paid = await privateOrder(f, input, 'refresh');
  await save({ ...f.config, refundPolicy: '30_days', startsAt }, 2);
  const receipt = await askRefund(f, input, attendeeRequest(paid.payment));
  assert.equal(receipt.payment.requests[0].policy, '7_days');
  assert.equal(receipt.payment.requests[0].withinPolicy, false);
  assert.equal(
    Date.parse(receipt.payment.requests[0].policyDeadline),
    Date.parse(startsAt) - 7 * 86400000,
  );
  await f.pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  assert.equal(
    (
      await f.pg.query(
        'SELECT count(*)::integer AS n FROM event_refund_requests',
      )
    ).rows[0].n,
    0,
  );
});

test('declining a request is owner-scoped, revision-checked and repeatable, with a private buyer reply and no provider write', async (t) => {
  const f = await connected(t),
    input = f.buy();
  await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let receipt = await privateOrder(f, input, 'refresh');
  receipt = await askRefund(f, input, attendeeRequest(receipt.payment));
  const q = receipt.payment.requests[0],
    reply = {
      action: 'decline_request',
      attendeeRequestId: q.id,
      requestRevision: q.revision,
      response:
        'We cannot approve this request because admission has already been used.',
    };
  const before = f.requests.length;
  await assert.rejects(
    runAsUser(foreign, () =>
      payments.manageOwnedPayment(eventId, receipt.id, reply),
    ),
    { status: 404 },
  );
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(eventId, receipt.id, {
        ...reply,
        requestRevision: 99,
      }),
    ),
    { status: 409 },
  );
  const result = await asOwner(() =>
    payments.manageOwnedPayment(eventId, receipt.id, reply),
  );
  await asOwner(() => payments.manageOwnedPayment(eventId, receipt.id, reply));
  assert.equal(result.requests[0].state, 'declined');
  assert.equal(result.requests[0].response, reply.response);
  assert.equal((await privateOrder(f, input)).status, 'going');
  assert.equal(f.requests.length, before);
  assert.equal(
    (
      await asOwner(() =>
        orders.readOwnedOrders(eventId, { refundRequests: 'pending' }),
      )
    ).orders.length,
    0,
  );
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(
        eventId,
        receipt.id,
        refundInput(result, {
          attendeeRequest: { id: q.id, revision: q.revision, response: '' },
        }),
      ),
    ),
    { status: 409 },
  );
});

test('reviewed request approval is atomically tied to an original-account refund and its actual result', async (t) => {
  const f = await connected(t),
    input = f.buy();
  await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let receipt = await privateOrder(f, input, 'refresh');
  receipt = await askRefund(f, input, attendeeRequest(receipt.payment));
  const q = receipt.payment.requests[0],
    approval = refundInput(receipt.payment, {
      cancelTickets: true,
      attendeeRequest: {
        id: q.id,
        revision: q.revision,
        response: 'Your refund is approved.',
      },
    });
  f.fail.refundOnce = true;
  await assert.rejects(
    asOwner(() => payments.manageOwnedPayment(eventId, receipt.id, approval)),
  );
  receipt = await privateOrder(f, input);
  assert.equal(receipt.payment.requests[0].state, 'submitted');
  assert.equal(receipt.payment.requests[0].refundState, 'unknown');
  assert.equal(receipt.status, 'going');
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(eventId, receipt.id, {
        action: 'decline_request',
        attendeeRequestId: q.id,
        requestRevision: 2,
        response: 'Changed our mind after submitting.',
      }),
    ),
    { status: 409 },
  );
  const result = await asOwner(() =>
    payments.manageOwnedPayment(eventId, receipt.id, approval),
  );
  assert.equal(result.refunded, 2500);
  assert.equal(result.requests[0].refundState, 'succeeded');
  assert.equal(result.requests[0].refundAmount, 2500);
  assert.equal(result.requests[0].response, 'Your refund is approved.');
  assert.equal((await privateOrder(f, input)).status, 'cancelled');
  assert.equal(f.refunds.size, 1);
  await asOwner(() =>
    payments.manageOwnedPayment(eventId, receipt.id, approval),
  );
  assert.equal(f.refunds.size, 1);
});

test('a failed request refund can be reviewed again without treating pending money as refunded', async (t) => {
  const f = await connected(t),
    input = f.buy();
  await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let receipt = await privateOrder(f, input, 'refresh');
  receipt = await askRefund(f, input, attendeeRequest(receipt.payment));
  const q = receipt.payment.requests[0];
  f.fail.refundInvalid = true;
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(
        eventId,
        receipt.id,
        refundInput(receipt.payment, {
          attendeeRequest: {
            id: q.id,
            revision: q.revision,
            response: 'Approved.',
          },
        }),
      ),
    ),
  );
  receipt = await privateOrder(f, input);
  assert.equal(receipt.payment.requests[0].refundState, 'failed');
  assert.equal(receipt.payment.refunded, 0);
  f.fail.refundInvalid = false;
  const retry = refundInput(receipt.payment, {
    amount: 1000,
    attendeeRequest: {
      id: q.id,
      revision: receipt.payment.requests[0].revision,
      response: 'We can refund part of this order.',
    },
  });
  const result = await asOwner(() =>
    payments.manageOwnedPayment(eventId, receipt.id, retry),
  );
  assert.equal(result.requests[0].refundState, 'succeeded');
  assert.equal(result.requests[0].refundAmount, 1000);
  assert.equal(result.refunded, 1000);
  assert.equal((await privateOrder(f, input)).status, 'going');
});

const finance = await import('../lib/event-finance-store.ts');
const financeRoute = await import('../app/api/events/[id]/finance/route.ts');
test('financial reports separate pending checkout, confirmed money, pending refunds, currencies and test mode', async (t) => {
  const f = await connected(t),
    input = f.buy();
  await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  let paid = await privateOrder(f, input, 'refresh');
  await asOwner(() =>
    payments.manageOwnedPayment(
      eventId,
      paid.id,
      refundInput(paid.payment, { amount: 500 }),
    ),
  );
  paid = await privateOrder(f, input);
  f.fail.refundPending = true;
  await asOwner(() =>
    payments.manageOwnedPayment(
      eventId,
      paid.id,
      refundInput(paid.payment, { amount: 300 }),
    ),
  );
  await orders.registerEventOrder(f.page.slug, f.buy());
  const report = await asOwner(() =>
    finance.readEventFinance(eventId, { mode: 'test' }),
  );
  assert.equal(report.total, 2);
  assert.deepEqual(report.summary, [
    {
      currency: 'cad',
      orders: 2,
      paidOrders: 1,
      collected: 2500,
      refunded: 500,
      pendingRefund: 300,
      awaitingPayment: 1,
      awaitingAmount: 2500,
    },
  ]);
  assert.equal(
    (await asOwner(() => finance.readEventFinance(eventId))).total,
    0,
  );
  await f.pg.query(
    "INSERT INTO event_payments(id,event_id,owner_id,organization_id,account_id,mode,currency,amount,state,refund_policy,expires_at,created_at) VALUES('other-currency',$1,'owner',$2,'acct_Organizer','test','jpy',900,'paid','contact_host',now(),now()),('real-mode',$1,'owner',$2,'acct_Organizer','live','cad',5000,'paid','contact_host',now(),now()),('foreign-owner',$1,'team',$2,'acct_Team','test','cad',99000,'paid','contact_host',now(),now())",
    [eventId, groupId],
  );
  const split = await asOwner(() =>
    finance.readEventFinance(eventId, { mode: 'test', scope: 'workspace' }),
  );
  assert.equal(split.total, 3);
  assert.equal(split.summary.length, 2);
  assert.equal(split.summary.find((r) => r.currency === 'jpy').collected, 900);
  assert.equal(
    (await asOwner(() => finance.readEventFinance(eventId))).summary[0]
      .collected,
    5000,
  );
  await assert.rejects(
    runAsUser(foreign, () =>
      finance.readEventFinance(eventId, { scope: 'workspace' }),
    ),
    { status: 404 },
  );
});

test('financial report dates are UTC, exports are complete and formula-safe, and private route access is enforced', async (t) => {
  const f = await connected(t),
    input = f.buy(undefined, { name: '=SUM(1,2)' });
  const checkout = await orders.registerEventOrder(f.page.slug, input);
  f.settle();
  await privateOrder(f, input, 'refresh');
  await f.pg.query(
    "UPDATE event_payments SET created_at='2036-10-24T00:30:00Z' WHERE id=$1",
    [checkout.payment.id],
  );
  await f.pg.exec("SET timezone='America/Los_Angeles'");
  const report = await asOwner(() =>
    finance.readEventFinance(eventId, {
      mode: 'test',
      from: '2036-10-24',
      to: '2036-10-24',
    }),
  );
  assert.equal(report.total, 1);
  assert.equal(report.rows[0].createdAt, '2036-10-24T00:30:00.000Z');
  assert.equal(
    (
      await asOwner(() =>
        finance.readEventFinance(eventId, { mode: 'test', to: '2036-10-23' }),
      )
    ).total,
    0,
  );
  await assert.rejects(
    asOwner(() =>
      finance.readEventFinance(eventId, {
        from: '2036-10-25',
        to: '2036-10-24',
      }),
    ),
    { status: 400 },
  );
  const context = { params: Promise.resolve({ id: eventId }) },
    request = new Request(
      'https://studio.example/api/events/' +
        eventId +
        '/finance?mode=test&format=csv',
    );
  assert.equal((await financeRoute.GET(request, context)).status, 401);
  const exported = await asOwner(() => financeRoute.GET(request, context));
  assert.equal(exported.status, 200);
  assert.equal(exported.headers.get('Cache-Control'), 'no-store');
  const csv = await exported.text();
  assert.match(csv, /'=SUM\(1,2\)/);
  assert.match(csv, /25\.00/);
  assert(!csv.includes('acct_Organizer'));
  assert(!csv.includes(input.manageToken));
  await f.pg.query(
    "INSERT INTO event_payments(id,event_id,owner_id,organization_id,account_id,mode,currency,amount,state,refund_policy,expires_at) SELECT 'fixture-payment-'||n,$1,'owner',$2,'acct_Organizer','test','cad',100,'paid','contact_host',now() FROM generate_series(1,53) n",
    [eventId, groupId],
  );
  const first = await asOwner(() =>
      finance.readEventFinance(eventId, { mode: 'test' }),
    ),
    second = await asOwner(() =>
      finance.readEventFinance(eventId, { mode: 'test', page: 2 }),
    );
  assert.equal(first.rows.length, 50);
  assert.equal(first.hasMore, true);
  assert.equal(second.rows.length, 4);
  assert.equal(second.hasMore, false);
  assert.equal(
    new Set([...first.rows, ...second.rows].map((r) => r.id)).size,
    54,
  );
  assert.equal(
    (
      await asOwner(() =>
        finance.readEventFinance(eventId, { mode: 'test', format: 'csv' }),
      )
    ).rows.length,
    54,
  );
});

const discounts = await import('../lib/event-discount-store.ts');
const offer = (patch = {}) => ({
  id: crypto.randomUUID(),
  name: 'Community discount',
  enabled: true,
  kind: 'code',
  code: 'COMMUNITY',
  reduction: { kind: 'percent', basisPoints: 2000 },
  ticketIds: [],
  opensAt: null,
  closesAt: null,
  maxUses: null,
  ...patch,
});
const saveDiscounts = (offers, revision = 0) =>
  asOwner(() =>
    discounts.saveEventDiscounts(eventId, {
      revision,
      confirmed: true,
      settings: { currency: 'cad', offers },
    }),
  );
async function quoted(f, selection = [[f.paid.id, 1]], code = '', patch = {}) {
  const quote = await discounts.createPublicOrderQuote(f.page.slug, {
    items: selection.map(([ticketId, quantity]) => ({ ticketId, quantity })),
    discountCode: code,
    accessCode: '',
  });
  return {
    quote,
    input: f.buy(selection, {
      quoteId: quote.id,
      discountCode: code,
      acceptedTotal: quote.total,
      acceptedCurrency: quote.currency,
      ...patch,
    }),
  };
}

test('discounted checkout snapshots gross, net and original tickets, and refunds cannot exceed actual payment', async (t) => {
  const f = await connected(t);
  const coupon = offer({ maxUses: 1 });
  await saveDiscounts([coupon]);
  const { quote, input } = await quoted(f, [[f.paid.id, 2]], 'community');
  assert.equal(quote.subtotal, 5000);
  assert.equal(quote.discount, 1000);
  assert.equal(quote.total, 4000);
  const receipt = await orders.registerEventOrder(f.page.slug, input);
  assert.equal(receipt.payment.amount, 4000);
  assert.equal(receipt.pricing.total, 4000);
  assert.equal(receipt.payment.items[0].price, 2500);
  const checkout = f.requests.find(
    (r) => r.path === '/v1/checkout/sessions' && r.method === 'POST',
  );
  assert.equal(
    new URLSearchParams(checkout.body).get(
      'line_items[0][price_data][unit_amount]',
    ),
    '4000',
  );
  assert.equal(
    new URLSearchParams(checkout.body).get('line_items[0][quantity]'),
    '1',
  );
  await payments.reconcilePayment(receipt.payment.id);
  f.settle([...f.sessions.values()][0]);
  const confirmed = await orders.manageEventOrder(f.page.slug, {
    manageToken: input.manageToken,
    action: 'refresh',
  });
  assert.equal(confirmed.items[0].admissions.length, 2);
  assert.equal(confirmed.pricing.subtotal, 5000);
  assert.equal(confirmed.pricing.discount, 1000);
  await assert.rejects(
    asOwner(() =>
      payments.manageOwnedPayment(
        eventId,
        confirmed.id,
        refundInput(confirmed.payment, { amount: 4001 }),
      ),
    ),
    /balance|changed/i,
  );
  await assert.rejects(
    f.pg.query('UPDATE event_payments SET amount=5000 WHERE id=$1', [
      receipt.payment.id,
    ]),
    /original payment/,
  );
  assert.equal((await payments.readOrderPayment(receipt.id)).amount, 4000);
  const refunded = await asOwner(() =>
    payments.manageOwnedPayment(
      eventId,
      confirmed.id,
      refundInput(confirmed.payment, { amount: 4000, cancelTickets: true }),
    ),
  );
  assert.equal(refunded.refunded, 4000);
  assert.deepEqual(
    (await asOwner(() => discounts.readEventDiscounts(eventId))).uses[
      coupon.id
    ],
    { reserved: 0, consumed: 1 },
  );
  await assert.rejects(quoted(f, [[f.paid.id, 1]], 'COMMUNITY'), /unavailable/);
  await saveDiscounts([{ ...coupon, enabled: false }], 1);
  const replay = await orders.registerEventOrder(f.page.slug, input);
  assert.equal(replay.id, receipt.id);
  assert.equal(replay.pricing.total, 4000);
  assert.equal(replay.payment.amount, 4000);
});

test('group offers scope quantities, pick one best eligible offer, and never stack with a code', async (t) => {
  const f = await connected(t, { capacity: 10 });
  await saveDiscounts([
    offer({
      kind: 'quantity',
      minimumQuantity: 3,
      name: 'Group of three',
      reduction: { kind: 'fixed', amount: 2000 },
      ticketIds: [f.paid.id],
    }),
    offer({ code: 'TEN', reduction: { kind: 'percent', basisPoints: 1000 } }),
  ]);
  assert.equal(
    (
      await quoted(f, [
        [f.paid.id, 2],
        [f.free.id, 1],
      ])
    ).quote.discount,
    0,
  );
  const { quote } = await quoted(f, [[f.paid.id, 3]], 'TEN');
  assert.equal(quote.subtotal, 7500);
  assert.equal(quote.discount, 2000);
  assert.equal(quote.total, 5500);
  assert.equal(quote.label, 'Group of three');
  await assert.rejects(quoted(f, [[f.free.id, 1]], 'TEN'), /does not apply/);
});

test('offer windows, disabled codes and case normalization are enforced on the server', async (t) => {
  const f = await connected(t);
  const config = offer({ opensAt: '2036-01-01T00:00:00Z' });
  await saveDiscounts([config]);
  await assert.rejects(quoted(f, undefined, 'community'), /unavailable/);
  const saved = await saveDiscounts(
    [{ ...config, opensAt: null, closesAt: '2000-01-01T00:00:00Z' }],
    1,
  );
  await assert.rejects(quoted(f, undefined, 'COMMUNITY'), /unavailable/);
  await saveDiscounts(
    [{ ...config, opensAt: null, enabled: false }],
    saved.revision,
  );
  await assert.rejects(quoted(f, undefined, 'COMMUNITY'), /unavailable/);
  assert.equal((await quoted(f)).quote.discount, 0);
});

test('quotes reject modified selection, accepted totals, reused quotes, stale settings and expired quotes atomically', async (t) => {
  const f = await connected(t);
  const config = offer();
  await saveDiscounts([config]);
  const { input } = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY');
  await assert.rejects(
    orders.registerEventOrder(f.page.slug, { ...input, acceptedTotal: 1 }),
    /current discounted total/,
  );
  await assert.rejects(
    orders.registerEventOrder(f.page.slug, {
      ...input,
      items: [{ ...input.items[0], quantity: 2 }],
    }),
    /quote changed or expired/,
  );
  await saveDiscounts([{ ...config, name: 'Updated offer' }], 1);
  await assert.rejects(
    orders.registerEventOrder(f.page.slug, input),
    /quote changed or expired/,
  );
  const fresh = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY');
  await f.pg.exec(
    'ALTER TABLE event_order_quotes DISABLE TRIGGER event_order_quotes_immutable',
  );
  await f.pg.query(
    "UPDATE event_order_quotes SET expires_at=now()-interval '1 second' WHERE id=$1",
    [fresh.quote.id],
  );
  await f.pg.exec(
    'ALTER TABLE event_order_quotes ENABLE TRIGGER event_order_quotes_immutable',
  );
  await assert.rejects(
    orders.registerEventOrder(f.page.slug, fresh.input),
    /quote changed or expired/,
  );
  assert.equal(
    (await f.pg.query('SELECT count(*)::int AS n FROM event_orders')).rows[0].n,
    0,
  );
  const valid = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY');
  await orders.registerEventOrder(f.page.slug, valid.input);
  await assert.rejects(
    orders.registerEventOrder(f.page.slug, {
      ...valid.input,
      requestId: crypto.randomUUID(),
      manageToken: rsvp().manageToken,
      email: 'next@example.test',
    }),
    /quote changed or expired/,
  );
});

test('last discount use is reserved atomically across concurrent buyers and released only by verified expiry', async (t) => {
  const f = await connected(t, { capacity: 10 });
  const config = offer({ maxUses: 1 });
  await saveDiscounts([config]);
  const a = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY'),
    b = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY');
  const results = await Promise.allSettled([
    orders.registerEventOrder(f.page.slug, a.input),
    orders.registerEventOrder(f.page.slug, b.input),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const saved = await asOwner(() => discounts.readEventDiscounts(eventId));
  assert.deepEqual(saved.uses[config.id], { reserved: 1, consumed: 0 });
  await assert.rejects(quoted(f, [[f.paid.id, 1]], 'COMMUNITY'), /unavailable/);
  const session = [...f.sessions.values()][0];
  session.status = 'expired';
  session.url = null;
  const result = results.find((r) => r.status === 'fulfilled').value;
  await payments.reconcilePayment(result.payment.id);
  assert.equal(
    (await quoted(f, [[f.paid.id, 1]], 'COMMUNITY')).quote.discount,
    500,
  );
});

test('full discounts create authorized complimentary admissions without Stripe and exact retries keep consumed uses', async (t) => {
  const f = await connected(t, { capacity: 10 });
  const config = offer({
    reduction: { kind: 'percent', basisPoints: 10000 },
    maxUses: 1,
  });
  await saveDiscounts([config]);
  const { input } = await quoted(f, [[f.paid.id, 2]], 'COMMUNITY');
  state.env.STRIPE_TICKETS_ENABLED = 'false';
  const receipt = await orders.registerEventOrder(f.page.slug, input);
  assert.equal(receipt.status, 'going');
  assert.equal(receipt.payment, undefined);
  assert.equal(receipt.pricing.subtotal, 5000);
  assert.equal(receipt.pricing.discount, 5000);
  assert.equal(receipt.pricing.total, 0);
  assert.equal(receipt.items[0].admissions.length, 2);
  assert.equal(f.sessions.size, 0);
  await saveDiscounts([{ ...config, enabled: false }], 1);
  assert.equal(
    (await orders.registerEventOrder(f.page.slug, input)).id,
    receipt.id,
  );
  const cancelled = await orders.manageEventOrder(f.page.slug, {
    manageToken: input.manageToken,
    revision: receipt.revision,
    action: 'cancel',
  });
  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual(
    (await asOwner(() => discounts.readEventDiscounts(eventId))).uses[
      config.id
    ],
    { reserved: 0, consumed: 1 },
  );
  await assert.rejects(
    f.pg.query(
      "UPDATE event_order_prices SET price=jsonb_set(price,'{total}','1'::jsonb) WHERE order_id=$1",
      [receipt.id],
    ),
    /pricing cannot change/,
  );
});

test('discount settings keep ownership, independent revisions, active event and organization guards', async (t) => {
  const f = await connected(t);
  const config = offer();
  const first = await saveDiscounts([config]);
  assert.equal((await saveDiscounts([config])).revision, first.revision);
  await assert.rejects(
    saveDiscounts([{ ...config, name: 'Stale edit' }]),
    /changed/,
  );
  await assert.rejects(
    runAsUser(foreign, () => discounts.readEventDiscounts(eventId)),
    { status: 404 },
  );
  await assert.rejects(
    saveDiscounts(
      [{ ...config, ticketIds: [crypto.randomUUID()] }],
      first.revision,
    ),
    /scoped ticket/,
  );
  await f.pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    groupId,
  ]);
  await assert.rejects(quoted(f), { status: 409 });
  await assert.rejects(
    saveDiscounts([{ ...config, enabled: false }], first.revision),
    { status: 409 },
  );
});

test('discounted paid and complimentary reservations capture the original encrypted capability in their transaction', async (t) => {
  const f = await connected(t, { capacity: 10 });
  Object.assign(state.env, {
    EMAIL_PROVIDER: 'resend',
    EMAIL_SENDING_ENABLED: 'true',
    RESEND_API_KEY: 're_fixture_never_real',
    RESEND_DOMAIN_ID: crypto.randomUUID(),
    EMAIL_FROM: 'events@example.test',
    EMAIL_PUBLIC_BASE_URL: 'https://studio.example',
    EMAIL_CAPABILITY_KEY: btoa(
      String.fromCharCode(...new Uint8Array(32).fill(17)),
    ),
  });
  await saveDiscounts([
    offer(),
    offer({
      code: 'COMPLIMENTARY',
      reduction: { kind: 'percent', basisPoints: 10000 },
    }),
  ]);
  for (const code of ['COMMUNITY', 'COMPLIMENTARY']) {
    const { input } = await quoted(f, [[f.paid.id, 1]], code);
    const receipt = await orders.registerEventOrder(f.page.slug, input);
    const capabilities = (
      await f.pg.query(
        'SELECT * FROM event_email_capabilities WHERE source_id=$1',
        [receipt.id],
      )
    ).rows;
    assert.equal(capabilities.length, 1);
    assert.equal(
      JSON.stringify(capabilities[0]).includes(input.manageToken),
      false,
    );
    const { openEventEmail } = await import('../lib/event-email-crypto.ts');
    const capability = await openEventEmail(
      capabilities[0].sealed_token,
      state.env.EMAIL_CAPABILITY_KEY,
      [
        'event-email-capability:v1',
        'owner',
        eventId,
        'order',
        receipt.id,
        capabilities[0].manage_hash,
      ].join(':'),
    );
    assert.equal(capability, input.manageToken);
    assert.equal(
      (await orders.registerEventOrder(f.page.slug, input)).id,
      receipt.id,
    );
    assert.equal(
      (
        await f.pg.query(
          'SELECT count(*)::int AS n FROM event_email_capabilities WHERE source_id=$1',
          [receipt.id],
        )
      ).rows[0].n,
      1,
    );
  }
});

test('quote routes reject origin, injected prices and malformed selections before storing any quote', async (t) => {
  const f = await connected(t);
  const route = await import('../app/api/events/public/[slug]/quote/route.ts');
  const context = { params: Promise.resolve({ slug: f.page.slug }) };
  const chosen = { items: [{ ticketId: f.paid.id, quantity: 1 }] };
  assert.equal(
    (await route.POST(req(chosen, 'https://untrusted.test'), context)).status,
    403,
  );
  assert.equal(
    (
      await route.POST(
        req({ items: [{ ...chosen.items[0], price: 1 }] }),
        context,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await route.POST(
        req({ items: [{ ticketId: f.paid.id, quantity: 0 }] }),
        context,
      )
    ).status,
    400,
  );
  assert.equal(
    (await f.pg.query('SELECT count(*)::int AS n FROM event_order_quotes'))
      .rows[0].n,
    0,
  );
  assert.equal((await route.POST(req(chosen), context)).status, 200);
});

test('runtime quote row locks need no mutable price permission and maximum uses cannot undercut saved consumption', async (t) => {
  const f = await connected(t, { capacity: 10 });
  const config = offer({
    maxUses: 3,
    reduction: { kind: 'fixed', amount: 99999999 },
  });
  await saveDiscounts([config]);
  for (let i = 0; i < 2; i++) {
    const { input } = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY');
    await orders.registerEventOrder(f.page.slug, input);
  }
  await assert.rejects(
    saveDiscounts([{ ...config, maxUses: 1 }], 1),
    /Maximum uses cannot be below/,
  );
  await f.pg.exec(
    'CREATE ROLE discount_runtime_fixture; GRANT USAGE ON SCHEMA public TO discount_runtime_fixture; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO discount_runtime_fixture; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO discount_runtime_fixture; REVOKE UPDATE,DELETE ON event_order_prices FROM discount_runtime_fixture',
  );
  try {
    await f.pg.exec('SET ROLE discount_runtime_fixture');
    const { input } = await quoted(f, [[f.paid.id, 1]], 'COMMUNITY');
    const receipt = await orders.registerEventOrder(f.page.slug, input);
    assert.equal(receipt.status, 'going');
    assert.equal(receipt.pricing.total, 0);
    await assert.rejects(
      f.pg.query(
        'UPDATE event_order_prices SET price=price WHERE order_id=$1',
        [receipt.id],
      ),
      /permission denied/,
    );
  } finally {
    await f.pg.exec('RESET ROLE');
  }
});
