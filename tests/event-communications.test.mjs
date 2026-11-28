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
const registration = await import('../lib/event-registration-store.ts');
const orders = await import('../lib/event-order-store.ts');
const communications = await import('../lib/event-communication-store.ts');
const { dispatchEventCommunications } =
  await import('../lib/event-email-dispatcher.ts');
const { emailConfigurationDiagnostic } =
  await import('../lib/email-provider.ts');
const { openEventEmail, sealEventEmail } =
  await import('../lib/event-email-crypto.ts');
const nativeRoute =
  await import('../app/api/events/[id]/communications/route.ts');
const recoveryRoute =
  await import('../app/api/events/public/[slug]/recover/route.ts');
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
const domainId = 'a0000000-0000-4000-8000-000000000003';
const providerId = 'a0000000-0000-4000-8000-000000000004';
const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(17)));
const env = () => ({
  EMAIL_PROVIDER: 'resend',
  EMAIL_SENDING_ENABLED: 'true',
  RESEND_API_KEY: 're_fixture_key_never_real',
  RESEND_DOMAIN_ID: domainId,
  EMAIL_FROM: 'events@example.test',
  EMAIL_PUBLIC_BASE_URL: 'https://studio.example',
  EMAIL_CAPABILITY_KEY: key,
});
const input = (patch = {}) => ({
  requestId: crypto.randomUUID(),
  manageToken:
    crypto.randomUUID().replaceAll('-', '') +
    crypto.randomUUID().replaceAll('-', ''),
  name: 'Sam',
  email: 'sam@example.test',
  partySize: 1,
  website: '',
  ...patch,
});
async function setup(t, configured = true) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = configured ? env() : {};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('Unexpected network request');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    state.env = {};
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
  const published = await asOwner(() =>
    registration.saveEventRegistration(eventId, {
      revision: 0,
      designRevision: 1,
      state: 'open',
      capacity: 10,
      canvasId: null,
    }),
  );
  return { pg, db, slug: published.slug };
}
async function mail(pg) {
  return (
    await pg.query('SELECT * FROM event_email_outbox ORDER BY created_at,id')
  ).rows;
}
async function savedGuest(pg) {
  return (await pg.query('SELECT * FROM event_guests ORDER BY created_at,id'))
    .rows[0];
}
async function payload(row) {
  return JSON.parse(
    await openEventEmail(
      row.sealed_payload,
      key,
      communications.emailPayloadContext(row.owner_id, row.event_id, row.id),
    ),
  );
}
const domainResponse = (patch = {}) =>
  Response.json({
    id: domainId,
    name: 'example.test',
    status: 'verified',
    capabilities: { sending: 'enabled' },
    open_tracking: false,
    click_tracking: false,
    ...patch,
  });
function providerMock({ send, read, domain } = {}) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const address =
      typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    calls.push({ url: address, ...options });
    if (address.includes('/domains/'))
      return domain ? domain() : domainResponse();
    if (options.method === 'POST')
      return send ? send(options) : Response.json({ id: providerId });
    if (read) return read();
    throw Error('Unexpected provider read');
  };
  return calls;
}
const nativeReview = (source, patch = {}) => ({
  requestId: crypto.randomUUID(),
  source: 'rsvp',
  sourceId: source.id,
  sourceRevision: source.revision,
  purpose: 'reminder',
  message: '',
  ...patch,
});

test('disabled configuration leaves RSVP and order success intact without persisting capabilities or email', async (t) => {
  const { pg, slug } = await setup(t, false),
    value = input();
  assert.equal(
    (await registration.registerEventGuest(slug, value)).status,
    'going',
  );
  assert.equal(
    (await registration.registerEventGuest(slug, value)).status,
    'going',
  );
  assert.equal((await mail(pg)).length, 0);
  assert.equal(
    (await pg.query('SELECT * FROM event_email_capabilities')).rows.length,
    0,
  );
  assert.deepEqual(emailConfigurationDiagnostic(), {
    provider: 'resend',
    configured: false,
    sending: 'disabled',
    deliveryVerified: false,
  });
  assert.equal((await dispatchEventCommunications()).configured, false);
  state.env = env();
  assert.deepEqual(
    await communications.recoverEventConfirmation(slug, {
      email: value.email,
      requestId: crypto.randomUUID(),
    }),
    { message: communications.recoveryMessage },
  );
  assert.equal(
    (await mail(pg)).length,
    0,
    'existing management hashes are never reconstructed',
  );
});

test('RSVP atomically queues one encrypted original receipt and exact retries never create another email', async (t) => {
  const { pg, slug } = await setup(t),
    value = input();
  await registration.registerEventGuest(slug, value);
  const rows = await mail(pg);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, 'queued');
  const body = await payload(rows[0]);
  assert.deepEqual(body.to, [value.email]);
  assert.match(
    body.text,
    new RegExp(
      'https://studio.example/e/' + slug + '#confirmation=' + value.manageToken,
    ),
  );
  assert.ok(!JSON.stringify(rows).includes(value.manageToken));
  assert.ok(
    !JSON.stringify(
      (await pg.query('SELECT * FROM event_email_capabilities')).rows,
    ).includes(value.manageToken),
  );
  assert.ok(!rows[0].preview.includes(value.manageToken));
  await registration.registerEventGuest(slug, value);
  assert.equal((await mail(pg)).length, 1);
  await assert.rejects(
    registration.registerEventGuest(slug, { ...value, name: 'Changed' }),
    /attempt changed/,
  );
  await assert.rejects(
    pg.query("UPDATE event_email_outbox SET source_email='other@example.test'"),
    /cannot change/,
  );
});

test('outbox storage failure rolls back the accepted RSVP and its inventory atomically', async (t) => {
  const { pg, slug } = await setup(t);
  await pg.exec(
    "CREATE FUNCTION reject_test_email() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Email persistence unavailable'; END $$; CREATE TRIGGER reject_test_email BEFORE INSERT ON event_email_outbox FOR EACH ROW EXECUTE FUNCTION reject_test_email()",
  );
  await assert.rejects(
    registration.registerEventGuest(slug, input()),
    /Email persistence unavailable/,
  );
  assert.equal((await pg.query('SELECT * FROM event_guests')).rows.length, 0);
  assert.equal(
    (await pg.query('SELECT * FROM event_email_capabilities')).rows.length,
    0,
  );
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    0,
  );
});

test('free order queue is one buyer email using the saved final order revision, not one email per admission', async (t) => {
  const { pg, slug } = await setup(t),
    value = input();
  const order = {
    requestId: value.requestId,
    manageToken: value.manageToken,
    name: value.name,
    email: value.email,
    items: [{ ticketId: null, quantity: 2, answers: {}, attendees: [] }],
    website: '',
  };
  const receipt = await orders.registerEventOrder(slug, order);
  assert.equal(receipt.status, 'going');
  const rows = await mail(pg);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_type, 'order');
  assert.equal(rows[0].source_revision, receipt.revision);
  assert.match((await payload(rows[0])).text, /#order=/);
  await orders.registerEventOrder(slug, order);
  assert.equal((await mail(pg)).length, 1);
});

test('native review shows actual recipient, redacts private capabilities, and requires exact current revision', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const guest = await savedGuest(pg),
    value = nativeReview(guest);
  const review = await asOwner(() =>
    communications.reviewEventCommunication(eventId, value),
  );
  assert.equal(review.state, 'review');
  assert.equal(review.recipient, guest.email);
  assert.match(review.preview, /\[private confirmation link\]/);
  assert.ok(!/#confirmation=[a-f0-9]/.test(review.preview));
  assert.equal(
    (
      await asOwner(() =>
        communications.reviewEventCommunication(eventId, value),
      )
    ).id,
    review.id,
  );
  await assert.rejects(
    asOwner(() =>
      communications.reviewEventCommunication(eventId, {
        ...value,
        message: 'Changed',
      }),
    ),
    /attempt changed/,
  );
  await assert.rejects(
    runAsUser(foreign, () => communications.readEventCommunications(eventId)),
    /not found/,
  );
  await assert.rejects(
    asOwner(() =>
      communications.submitEventCommunication(eventId, {
        reviewId: review.id,
        revision: review.revision,
        confirmed: false,
      }),
    ),
    /true/,
  );
  await pg.query('UPDATE event_guests SET revision=revision+1 WHERE id=$1', [
    guest.id,
  ]);
  await assert.rejects(
    asOwner(() =>
      communications.submitEventCommunication(eventId, {
        reviewId: review.id,
        revision: review.revision,
        confirmed: true,
      }),
    ),
    /registration changed/,
  );
  const freshGuest = await savedGuest(pg);
  const fresh = await asOwner(() =>
    communications.reviewEventCommunication(eventId, nativeReview(freshGuest)),
  );
  const confirmed = await asOwner(() =>
    communications.submitEventCommunication(eventId, {
      reviewId: fresh.id,
      revision: fresh.revision,
      confirmed: true,
    }),
  );
  assert.equal(confirmed.state, 'queued');
  assert.equal(
    (
      await asOwner(() =>
        communications.submitEventCommunication(eventId, {
          reviewId: fresh.id,
          revision: fresh.revision,
          confirmed: true,
        }),
      )
    ).id,
    fresh.id,
  );
  assert.equal((await mail(pg)).length, 3);
});

test('verified sender and disabled link tracking are required before a provider send', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  for (const patch of [
    { status: 'pending' },
    { name: 'other.test' },
    { click_tracking: true },
    { open_tracking: true },
  ]) {
    const calls = providerMock({ domain: () => domainResponse(patch) });
    assert.equal((await dispatchEventCommunications()).senderVerified, false);
    assert.equal(calls.filter((call) => call.method === 'POST').length, 0);
  }
  assert.equal((await mail(pg))[0].state, 'queued');
});

test('provider ambiguity replays identical bytes and key, then stops forever after 23 hours', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const calls = providerMock({
    send: () => {
      throw Error('Connection closed after submission');
    },
  });
  assert.equal((await dispatchEventCommunications()).unknown, 1);
  await pg.query('UPDATE event_email_outbox SET next_attempt_at=now()');
  assert.equal((await dispatchEventCommunications()).unknown, 1);
  const submissions = calls.filter((call) => call.method === 'POST');
  assert.equal(submissions.length, 2);
  assert.equal(submissions[0].body, submissions[1].body);
  assert.equal(
    submissions[0].headers['Idempotency-Key'],
    submissions[1].headers['Idempotency-Key'],
  );
  await pg.query(
    "UPDATE event_email_outbox SET first_attempt_at=now()-interval '24 hours',next_attempt_at=now()",
  );
  await dispatchEventCommunications();
  await dispatchEventCommunications();
  assert.equal(calls.filter((call) => call.method === 'POST').length, 2);
  const row = (await mail(pg))[0];
  assert.equal(row.state, 'unknown');
  assert.match(row.attention, /stopped/);
});

test('a retry rejection cannot erase the uncertainty of an earlier submission', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  providerMock({
    send: () => {
      throw Error('Lost response');
    },
  });
  await dispatchEventCommunications();
  await pg.query('UPDATE event_email_outbox SET next_attempt_at=now()');
  providerMock({ send: () => Response.json({}, { status: 401 }) });
  await dispatchEventCommunications();
  assert.equal((await mail(pg))[0].state, 'unknown');
});

test('provider acceptance is separate from delivered and delivery problems reconcile by original provider ID', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const calls = providerMock();
  assert.equal((await dispatchEventCommunications()).accepted, 1);
  let row = (await mail(pg))[0];
  assert.equal(row.state, 'accepted');
  assert.equal(row.delivered_at, null);
  const body = await payload(row);
  providerMock({
    read: () =>
      Response.json({
        id: providerId,
        from: body.from,
        to: body.to,
        subject: body.subject,
        last_event: 'delivered',
      }),
  });
  assert.equal((await dispatchEventCommunications()).reconciled, 1);
  row = (await mail(pg))[0];
  assert.equal(row.state, 'delivered');
  assert.ok(row.delivered_at);
  await pg.query(
    "UPDATE event_email_outbox SET checked_at=now()-interval '10 minutes'",
  );
  providerMock({
    read: () =>
      Response.json({
        id: providerId,
        from: body.from,
        to: body.to,
        subject: body.subject,
        last_event: 'complained',
      }),
  });
  await dispatchEventCommunications();
  assert.equal((await mail(pg))[0].state, 'complained');
  assert.equal(calls.filter((call) => call.method === 'POST').length, 1);
});

test('queued work is cancelled when its exact saved recipient revision changes; deletion cascades private email payloads', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  await pg.query(
    "UPDATE event_guests SET email='new@example.test',revision=revision+1",
  );
  const calls = providerMock();
  await dispatchEventCommunications();
  assert.equal(calls.filter((call) => call.method === 'POST').length, 0);
  assert.equal((await mail(pg))[0].state, 'cancelled');
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  assert.equal((await mail(pg)).length, 0);
  assert.equal(
    (await pg.query('SELECT * FROM event_email_capabilities')).rows.length,
    0,
  );
});

test('recovery has the same response for present, absent and historical receipts and only queues the saved email once', async (t) => {
  const { pg, slug } = await setup(t),
    value = input();
  await registration.registerEventGuest(slug, value);
  providerMock();
  await dispatchEventCommunications();
  const present = { email: value.email, requestId: crypto.randomUUID() };
  const existing = await communications.recoverEventConfirmation(slug, present);
  const absent = await communications.recoverEventConfirmation(slug, {
    email: 'absent@example.test',
    requestId: crypto.randomUUID(),
  });
  assert.deepEqual(existing, absent);
  assert.deepEqual(
    existing,
    await communications.recoverEventConfirmation('unavailable', present),
  );
  await communications.recoverEventConfirmation(slug, present);
  const rows = await mail(pg);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    (await payload(rows.find((row) => row.request_id.startsWith('recovery/'))))
      .to,
    [value.email],
  );
});

test('public recovery enforces same origin, JSON, IP and shared recipient rate limits with generic 202 responses', async (t) => {
  const { slug } = await setup(t, false);
  const request = (body, origin = 'https://studio.example') =>
    new Request(
      'https://studio.example/api/events/public/' + slug + '/recover',
      {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
  const context = { params: Promise.resolve({ slug }) };
  assert.equal(
    (
      await recoveryRoute.POST(
        request(
          { email: 'sam@example.test', requestId: crypto.randomUUID() },
          'https://evil.example',
        ),
        context,
      )
    ).status,
    403,
  );
  for (let n = 0; n < 3; n++)
    assert.equal(
      (
        await recoveryRoute.POST(
          request({
            email: 'sam@example.test',
            requestId: crypto.randomUUID(),
          }),
          context,
        )
      ).status,
      202,
    );
  assert.equal(
    (
      await recoveryRoute.POST(
        request({ email: 'sam@example.test', requestId: crypto.randomUUID() }),
        context,
      )
    ).status,
    429,
  );
  assert.equal(
    (
      await nativeRoute.GET(new Request('https://studio.example/api'), {
        params: Promise.resolve({ id: eventId }),
      })
    ).status,
    401,
  );
});

test('authenticated encryption rejects swapped scope and a modified payload without exposing a private token', async () => {
  const secret = 'private-capability';
  const sealed = await sealEventEmail(secret, key, 'owner/event/order');
  assert.equal(await openEventEmail(sealed, key, 'owner/event/order'), secret);
  await assert.rejects(
    openEventEmail(sealed, key, 'other/event/order'),
    /cannot be opened/,
  );
  const envelope = JSON.parse(sealed);
  envelope.data = btoa('tampered');
  await assert.rejects(
    openEventEmail(JSON.stringify(envelope), key, 'owner/event/order'),
    /cannot be opened/,
  );
});

test('concurrent canonical reservation requests converge on one registration and one outbox identity', async (t) => {
  const { pg, slug } = await setup(t),
    value = input();
  const receipts = await Promise.all(
    Array.from({ length: 4 }, () =>
      registration.registerEventGuest(slug, value),
    ),
  );
  assert.ok(receipts.every((receipt) => receipt.status === 'going'));
  assert.equal((await pg.query('SELECT * FROM event_guests')).rows.length, 1);
  assert.equal(
    (await pg.query('SELECT * FROM event_email_capabilities')).rows.length,
    1,
  );
  assert.equal((await mail(pg)).length, 1);
  assert.equal(
    (await pg.query('SELECT registered FROM event_registrations')).rows[0]
      .registered,
    1,
  );
});

test('an abandoned submission lease recovers only by its original canonical provider identity', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const original = (await mail(pg))[0];
  await pg.query(
    "UPDATE event_email_outbox SET state='submitting',attempts=1,first_attempt_at=now()-interval '3 minutes',lease_until=now()-interval '1 minute'",
  );
  const calls = providerMock();
  await dispatchEventCommunications();
  assert.equal((await mail(pg))[0].state, 'accepted');
  const send = calls.find((call) => call.method === 'POST');
  assert.equal(
    send.headers['Idempotency-Key'],
    'irsal-event-email/' + original.id,
  );
  assert.deepEqual(JSON.parse(send.body), await payload(original));
});

test('revoked owners and archived events cannot send pending email or prepare a new host review', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  const calls = providerMock();
  await dispatchEventCommunications();
  assert.equal((await mail(pg))[0].state, 'cancelled');
  assert.equal(calls.filter((call) => call.method === 'POST').length, 0);
  await pg.query("UPDATE studio_users SET enabled=1 WHERE id='owner'");
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true'::jsonb) WHERE id=$1",
    [eventId],
  );
  await assert.rejects(
    asOwner(async () =>
      communications.reviewEventCommunication(
        eventId,
        nativeReview(await savedGuest(pg)),
      ),
    ),
    /Restore/,
  );
});

test('a new receipt resend cannot bypass a pending or ambiguous previous provider operation', async (t) => {
  const { pg, slug } = await setup(t),
    value = input();
  await registration.registerEventGuest(slug, value);
  const guest = await savedGuest(pg);
  await assert.rejects(
    asOwner(() =>
      communications.reviewEventCommunication(
        eventId,
        nativeReview(guest, { purpose: 'confirmation' }),
      ),
    ),
    /pending or unconfirmed/,
  );
  providerMock({
    send: () => {
      throw Error('Lost provider acknowledgement');
    },
  });
  await dispatchEventCommunications();
  await assert.rejects(
    asOwner(() =>
      communications.reviewEventCommunication(
        eventId,
        nativeReview(guest, { purpose: 'confirmation' }),
      ),
    ),
    /pending or unconfirmed/,
  );
  assert.deepEqual(
    await communications.recoverEventConfirmation(slug, {
      email: value.email,
      requestId: crypto.randomUUID(),
    }),
    { message: communications.recoveryMessage },
  );
  assert.equal((await mail(pg)).length, 1);
});

test('runtime row locks work with explicit communication privileges while original capabilities remain immutable', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const guest = await savedGuest(pg);
  await pg.exec(`CREATE ROLE communication_runtime_test NOLOGIN;
    GRANT USAGE ON SCHEMA public TO communication_runtime_test;
    GRANT SELECT,UPDATE ON campaigns,studio_users,event_guests,event_orders,event_registrations TO communication_runtime_test;
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_email_capabilities,event_email_outbox TO communication_runtime_test;
    SET ROLE communication_runtime_test;`);
  try {
    const review = await asOwner(() =>
      communications.reviewEventCommunication(eventId, nativeReview(guest)),
    );
    const queued = await asOwner(() =>
      communications.submitEventCommunication(eventId, {
        reviewId: review.id,
        revision: review.revision,
        confirmed: true,
      }),
    );
    assert.equal(queued.state, 'queued');
    await assert.rejects(
      pg.query(
        "UPDATE event_email_capabilities SET sealed_token=repeat('x',100)",
      ),
      /cannot change/,
    );
  } finally {
    await pg.exec('RESET ROLE');
  }
});

test('scheduled reminders wait for the exact send time and can be cancelled only before submission', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const calls = providerMock();
  await dispatchEventCommunications();
  calls.length = 0;
  const guest = await savedGuest(pg), sendAt = new Date(Date.now() + 86400000).toISOString();
  const review = await asOwner(() => communications.reviewEventCommunication(eventId, nativeReview(guest, { sendAt, message: 'Tomorrow at the garden entrance.' })));
  const queued = await asOwner(() => communications.submitEventCommunication(eventId, { reviewId: review.id, revision: review.revision, confirmed: true }));
  assert.equal(queued.sendAt, sendAt);
  await dispatchEventCommunications();
  assert.equal(calls.filter(call => call.method === 'POST').length, 0);
  await pg.query("UPDATE event_email_outbox SET next_attempt_at=now()-interval '1 minute' WHERE id=$1", [queued.id]);
  await dispatchEventCommunications();
  assert.equal(calls.filter(call => call.method === 'POST').length, 0);
  await assert.rejects(runAsUser(foreign, () => communications.cancelEventCommunication(eventId, queued.id, { revision: queued.revision, confirmed: true })), /not found/);
  await assert.rejects(asOwner(() => communications.cancelEventCommunication(eventId, queued.id, { revision: queued.revision + 1, confirmed: true })), /already be submitting/);
  const cancelled = await asOwner(() => communications.cancelEventCommunication(eventId, queued.id, { revision: queued.revision, confirmed: true }));
  assert.equal(cancelled.state, 'cancelled');
  assert.equal((await asOwner(() => communications.cancelEventCommunication(eventId, queued.id, { revision: queued.revision, confirmed: true }))).id, cancelled.id);
  await dispatchEventCommunications();
  assert.equal(calls.filter(call => call.method === 'POST').length, 0);
});

test('published page changes invalidate an email review and stop a scheduled message before submission', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const calls = providerMock();
  await dispatchEventCommunications();
  calls.length = 0;
  const guest = await savedGuest(pg);
  const first = await asOwner(() => communications.reviewEventCommunication(eventId, nativeReview(guest)));
  await pg.query('UPDATE event_registrations SET revision=revision+1 WHERE event_id=$1', [eventId]);
  await assert.rejects(asOwner(() => communications.submitEventCommunication(eventId, { reviewId: first.id, revision: first.revision, confirmed: true })), /public event page changed/);
  const next = await asOwner(() => communications.reviewEventCommunication(eventId, nativeReview(guest, { sendAt: new Date(Date.now() + 86400000).toISOString() })));
  const queued = await asOwner(() => communications.submitEventCommunication(eventId, { reviewId: next.id, revision: next.revision, confirmed: true }));
  await pg.query('UPDATE event_registrations SET revision=revision+1 WHERE event_id=$1', [eventId]);
  await dispatchEventCommunications();
  assert.equal((await asOwner(() => communications.readEventCommunications(eventId))).items.find(item => item.id === queued.id).state, 'cancelled');
  assert.equal(calls.filter(call => call.method === 'POST').length, 0);
});

test('email schedules are bounded and an ambiguous provider submission cannot be cancelled or rescheduled', async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input());
  const guest = await savedGuest(pg), original = nativeReview(guest);
  for (const sendAt of [new Date(Date.now() - 60000).toISOString(), new Date(Date.now() + 367 * 86400000).toISOString()])
    await assert.rejects(asOwner(() => communications.reviewEventCommunication(eventId, { ...original, sendAt })), /future send time/);
  const review = await asOwner(() => communications.reviewEventCommunication(eventId, original));
  await assert.rejects(asOwner(() => communications.reviewEventCommunication(eventId, { ...original, sendAt: new Date(Date.now() + 86400000).toISOString() })), /attempt changed/);
  const queued = await asOwner(() => communications.submitEventCommunication(eventId, { reviewId: review.id, revision: review.revision, confirmed: true }));
  providerMock({ send: () => { throw Error('Connection lost'); } });
  await dispatchEventCommunications();
  const unknown = (await asOwner(() => communications.readEventCommunications(eventId))).items.find(item => item.id === queued.id);
  assert.equal(unknown.state, 'unknown');
  await assert.rejects(asOwner(() => communications.cancelEventCommunication(eventId, unknown.id, { revision: unknown.revision, confirmed: true })), /already be submitting/);
});

for (const change of ['recipient', 'page', 'owner']) test(`each email rechecks ${change} before its provider submission`, async (t) => {
  const { pg, slug } = await setup(t);
  await registration.registerEventGuest(slug, input({ email: 'first@example.test' }));
  await registration.registerEventGuest(slug, input({ email: 'second@example.test' }));
  const sent = [];
  let staleRecipient;
  const { updateEventGuest } = await import('../lib/event-operations-store.ts');
  providerMock({ send: async (options) => {
    const body = JSON.parse(options.body);
    sent.push(body.to[0]);
    if (sent.length === 1) {
      const target = (await pg.query('SELECT * FROM event_guests WHERE email<>$1', [body.to[0]])).rows[0];
      staleRecipient = target.email;
      if (change === 'recipient') await asOwner(() => updateEventGuest(eventId, target.id, {
        revision: target.revision, name: target.name, email: 'corrected@example.test',
        partySize: target.party_size, status: target.status, notes: '', checkedIn: false,
      }));
      else if (change === 'page') await pg.query('UPDATE event_registrations SET revision=revision+1 WHERE event_id=$1', [eventId]);
      else await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
    }
    return Response.json({ id: crypto.randomUUID() });
  } });
  const dispatched = await dispatchEventCommunications({ limit: 2 });
  assert.equal(sent.length, 1);
  assert.equal(sent.includes(staleRecipient), false);
  assert.equal(dispatched.accepted, 1);
  await dispatchEventCommunications({ limit: 2 });
  assert.equal(sent.length, 1);
  const rows = await mail(pg);
  assert.equal(rows.find(row => row.source_email === staleRecipient).state, 'cancelled');
});
