import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
const operations = await import('../lib/event-operations-store.ts');
const messages = await import('../lib/event-message-store.ts');
const invitations = await import('../lib/event-invitation-store.ts');
const { dispatchEventCommunications } =
  await import('../lib/event-email-dispatcher.ts');
const { openEventEmail } = await import('../lib/event-email-crypto.ts');
const { studioToolSchemas } = await import('../lib/studio-tools.ts');
const messagesRoute = await import('../app/api/events/[id]/messages/route.ts');
const reviewRoute =
  await import('../app/api/events/[id]/messages/review/route.ts');
const confirmRoute =
  await import('../app/api/events/[id]/messages/[batchId]/confirm/route.ts');
const invitationsRoute =
  await import('../app/api/events/[id]/invitations/route.ts');
const publicReadRoute =
  await import('../app/api/events/public/[slug]/invitation/route.ts');
const publicAcceptRoute =
  await import('../app/api/events/public/[slug]/invitation/accept/route.ts');
const publicDeclineRoute =
  await import('../app/api/events/public/[slug]/invitation/decline/route.ts');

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
const asForeign = (fn) => runAsUser(foreign, fn);
const eventId = 'b0000000-0000-4000-8000-000000000001';
const otherEventId = 'b0000000-0000-4000-8000-000000000005';
const groupId = 'b0000000-0000-4000-8000-000000000002';
const domainId = 'b0000000-0000-4000-8000-000000000003';
const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(23)));
const env = () => ({
  EMAIL_PROVIDER: 'resend',
  EMAIL_SENDING_ENABLED: 'true',
  RESEND_API_KEY: 're_fixture_key_never_real',
  RESEND_DOMAIN_ID: domainId,
  EMAIL_FROM: 'events@example.test',
  EMAIL_PUBLIC_BASE_URL: 'https://studio.example',
  EMAIL_CAPABILITY_KEY: key,
});
const hex = () =>
  crypto.randomUUID().replaceAll('-', '') +
  crypto.randomUUID().replaceAll('-', '');
const rsvpInput = (email, name = 'Guest') => ({
  requestId: crypto.randomUUID(),
  manageToken: hex(),
  name,
  email,
  partySize: 1,
  website: '',
});

async function createEvent(pg, id, title, capacity) {
  const campaign = {
    ...blankCampaign(title, groupId),
    id,
    revision: 1,
    event: {
      title,
      organizer: 'Sara Ahmed',
      description: 'An evening together.',
      date: '24 October 2036',
      time: '7 PM',
      venue: 'Garden Hall',
      website: '',
    },
  };
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,'owner',$2,$3,$4,1,now())",
    [id, title, groupId, campaign],
  );
  const published = await asOwner(() =>
    registration.saveEventRegistration(id, {
      revision: 0,
      designRevision: 1,
      state: 'open',
      capacity,
      canvasId: null,
    }),
  );
  return published.slug;
}
async function setup(t, { capacity = 50 } = {}) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = env();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Error('Unexpected network request');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    state.env = {};
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northgate Student Union',now())",
    [groupId],
  );
  const slug = await createEvent(pg, eventId, 'Welcome Back Night', capacity);
  return { pg, slug };
}
const register = (slug, email, name) =>
  registration.registerEventGuest(slug, rsvpInput(email, name));
const recipients = async (pg) =>
  (
    await pg.query(
      'SELECT * FROM event_message_recipients ORDER BY created_at,lower(email)',
    )
  ).rows;
async function opened(row) {
  return JSON.parse(
    await openEventEmail(
      row.sealed_payload,
      key,
      messages.messagePayloadContext(row.owner_id, row.event_id, row.id),
    ),
  );
}
const domainResponse = () =>
  Response.json({
    id: domainId,
    name: 'example.test',
    status: 'verified',
    capabilities: { sending: 'enabled' },
    open_tracking: false,
    click_tracking: false,
  });
/** Records every provider call. Only Message/Invite sends are returned. */
function provider({ send, read } = {}) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const address = typeof url === 'string' ? url : url.href;
    if (address.includes('/domains/')) return domainResponse();
    if (options.method === 'POST') {
      const keyHeader = new Headers(options.headers).get('Idempotency-Key');
      if (!keyHeader.startsWith('irsal-event-message/'))
        return Response.json({ id: crypto.randomUUID() });
      const call = {
        key: keyHeader,
        body: options.body,
        to: JSON.parse(options.body).to[0],
      };
      calls.push(call);
      return send ? send(call, calls) : Response.json({ id: crypto.randomUUID() });
    }
    if (read) return read(address);
    return new Response('', { status: 404 });
  };
  return calls;
}
const review = (audience = 'going', patch = {}) => ({
  requestId: crypto.randomUUID(),
  audience,
  message: 'Doors open at 6:30. Bring your student card.',
  ...patch,
});
const decision = (batch) => ({ revision: batch.revision, confirmed: true });
const dueNow = (pg) =>
  pg.query(
    "UPDATE event_message_recipients SET next_attempt_at=now() WHERE state IN ('queued','unknown')",
  );

test('Message review saves the exact recipients, exclusions and page revision, and confirmation queues exactly that set', async (t) => {
  const { pg, slug } = await setup(t);
  for (const email of ['a@example.test', 'b@example.test', 'c@example.test'])
    await register(slug, email);
  await asOwner(() =>
    operations.addEventGuest(eventId, {
      id: crypto.randomUUID(),
      name: 'Walk-in',
      email: '',
      partySize: 1,
      status: 'going',
      notes: '',
    }),
  );
  const page = (
    await pg.query('SELECT revision FROM event_registrations WHERE event_id=$1', [
      eventId,
    ])
  ).rows[0];
  const overview = await asOwner(() => messages.readEventMessages(eventId));
  assert.deepEqual(overview.audiences.going, { guests: 4, reachable: 3 });
  assert.deepEqual(overview.audiences.waitlist, { guests: 0, reachable: 0 });

  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  assert.equal(batch.state, 'review');
  assert.equal(batch.pageRevision, page.revision);
  assert.equal(batch.recipientCount, 3);
  assert.deepEqual(
    batch.recipients.map((r) => r.email).sort(),
    ['a@example.test', 'b@example.test', 'c@example.test'],
  );
  for (const r of batch.recipients) {
    const guest = (
      await pg.query('SELECT revision FROM event_guests WHERE id=$1', [
        r.recipientId,
      ])
    ).rows[0];
    assert.equal(r.recipientRevision, guest.revision);
    assert.equal(r.state, 'review');
  }
  assert.deepEqual(
    batch.excluded.map((e) => [e.name, e.reason]),
    [['Walk-in', 'no_email']],
  );
  assert.match(batch.preview, /Doors open at 6:30/);
  assert.match(batch.preview, /https:\/\/studio\.example\/e\//);

  const confirmed = await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
  );
  assert.equal(confirmed.state, 'confirmed');
  const saved = await recipients(pg);
  assert.equal(saved.length, confirmed.recipientCount);
  assert.deepEqual(
    saved.map((r) => r.id).sort(),
    batch.recipients.map((r) => r.id).sort(),
    'Send to N guests equals the reviewed rows, with no additions',
  );
  assert.ok(saved.every((r) => r.state === 'queued'));
  assert.equal(new Set(saved.map((r) => r.sealed_payload)).size, 3);
  for (const row of saved) {
    const body = await opened(row);
    assert.deepEqual(body.to, [row.email]);
    assert.ok(!body.text.includes('#confirmation='), 'no private links');
  }
});

test('the review expires when the reviewed group changes, and an unrelated group change does not expire it', async (t) => {
  const { slug } = await setup(t);
  await register(slug, 'a@example.test');
  const first = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  await register(slug, 'late@example.test');
  await assert.rejects(
    asOwner(() =>
      messages.confirmEventBatch(eventId, first.id, decision(first), 'message'),
    ),
    /guest list changed/,
  );

  const second = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  assert.equal(second.recipientCount, 2);
  const guest = await asOwner(() => operations.readEventGuests(eventId));
  const target = guest.guests.find((g) => g.email === 'a@example.test');
  await asOwner(() =>
    operations.updateEventGuest(eventId, target.id, {
      name: 'Renamed',
      email: target.email,
      partySize: 1,
      status: 'going',
      notes: '',
      revision: target.revision,
      checkedIn: false,
    }),
  );
  await assert.rejects(
    asOwner(() =>
      messages.confirmEventBatch(
        eventId,
        second.id,
        decision(second),
        'message',
      ),
    ),
    /guest list changed/,
    'a changed registration revision expires the review',
  );

  const third = await asOwner(() =>
    messages.reviewEventMessage(eventId, review('waitlist', {})).catch(
      (error) => error,
    ),
  );
  assert.match(third.message, /Nobody in this group/);
  const fourth = await asOwner(() =>
    messages.reviewEventMessage(eventId, review('not_checked_in')),
  );
  await asOwner(() =>
    operations.addEventGuest(eventId, {
      id: crypto.randomUUID(),
      name: 'Waiting',
      email: 'wait@example.test',
      partySize: 1,
      status: 'waitlist',
      notes: '',
    }),
  );
  const confirmed = await asOwner(() =>
    messages.confirmEventBatch(eventId, fourth.id, decision(fourth), 'message'),
  );
  assert.equal(confirmed.state, 'confirmed');
});

test('dispatch rechecks each recipient and the page before submission and sends one keyed request per recipient', async (t) => {
  const { pg, slug } = await setup(t);
  await register(slug, 'a@example.test');
  const kept = rsvpInput('b@example.test');
  await registration.registerEventGuest(slug, kept);
  await register(slug, 'd@example.test');
  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
  );
  await registration.manageEventRsvp(slug, {
    manageToken: kept.manageToken,
    cancel: true,
  });
  await pg.query(
    "UPDATE event_guests SET name='Renamed',revision=revision+1 WHERE email='d@example.test'",
  );
  const calls = provider();
  await dispatchEventCommunications({ limit: 10 });
  assert.deepEqual(
    calls.map((c) => c.to),
    ['a@example.test'],
  );
  const rows = await recipients(pg);
  for (const email of ['b@example.test', 'd@example.test']) {
    const changed = rows.find((r) => r.email === email);
    assert.equal(changed.state, 'cancelled');
    assert.match(changed.attention, /changed before sending/);
  }
  const sent = rows.find((r) => r.email === 'a@example.test');
  assert.equal(sent.state, 'accepted');
  assert.equal(calls[0].key, 'irsal-event-message/' + sent.id);

  const after = await asOwner(() =>
    messages.readEventMessage(eventId, batch.id),
  );
  assert.deepEqual(after.counts, {
    recipients: 3,
    waiting: 0,
    sent: 1,
    delivered: 0,
    failed: 0,
    unknown: 0,
    cancelled: 2,
  });

  // A changed published page stops every unattempted recipient.
  await register(slug, 'c@example.test');
  const next = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  await asOwner(() =>
    messages.confirmEventBatch(eventId, next.id, decision(next), 'message'),
  );
  await pg.query(
    'UPDATE event_registrations SET revision=revision+1 WHERE event_id=$1',
    [eventId],
  );
  calls.length = 0;
  await dispatchEventCommunications({ limit: 10 });
  assert.equal(calls.length, 0);
  assert.ok(
    (await asOwner(() => messages.readEventMessage(eventId, next.id)))
      .recipients.every((r) => r.state === 'cancelled'),
  );
});

test('delivery comes only from a saved provider delivery report, never from acceptance', async (t) => {
  const { pg, slug } = await setup(t);
  await register(slug, 'a@example.test');
  await register(slug, 'b@example.test');
  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
  );
  const ids = new Map();
  provider({
    send: (call) => {
      const id = crypto.randomUUID();
      ids.set(id, call);
      return Response.json({ id });
    },
  });
  await dispatchEventCommunications({ limit: 10 });
  let status = await asOwner(() => messages.readEventMessage(eventId, batch.id));
  assert.equal(status.counts.sent, 2);
  assert.equal(status.counts.delivered, 0);
  const [deliveredId] = [...ids.keys()].filter(
    (id) => ids.get(id).to === 'a@example.test',
  );
  provider({
    read: (address) => {
      const id = address.split('/').pop();
      const call = ids.get(id);
      if (!call) return new Response('', { status: 404 });
      const body = JSON.parse(call.body);
      return Response.json({
        id,
        from: body.from,
        to: body.to,
        subject: body.subject,
        last_event: id === deliveredId ? 'delivered' : 'sent',
      });
    },
  });
  await pg.query('UPDATE event_message_recipients SET checked_at=NULL');
  await dispatchEventCommunications({ limit: 10 });
  status = await asOwner(() => messages.readEventMessage(eventId, batch.id));
  assert.equal(status.counts.sent, 2);
  assert.equal(status.counts.delivered, 1);
  assert.equal(
    status.recipients.find((r) => r.email === 'a@example.test').state,
    'delivered',
  );
  assert.equal(
    status.recipients.find((r) => r.email === 'b@example.test').state,
    'accepted',
  );
});

test('review and confirmation replay exactly, and an ambiguous send retries with the original key and bytes', async (t) => {
  const { pg, slug } = await setup(t);
  await register(slug, 'a@example.test');
  const value = review();
  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, value),
  );
  assert.equal(
    (await asOwner(() => messages.reviewEventMessage(eventId, value))).id,
    batch.id,
  );
  await assert.rejects(
    asOwner(() =>
      messages.reviewEventMessage(eventId, { ...value, message: 'Changed' }),
    ),
    /attempt changed/,
  );
  const confirmed = await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
  );
  const again = await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
  );
  assert.equal(again.revision, confirmed.revision);
  assert.equal((await recipients(pg)).length, 1);

  const calls = provider({
    send: (_call, all) =>
      all.length === 1
        ? new Response('', { status: 500 })
        : Response.json({ id: crypto.randomUUID() }),
  });
  await dispatchEventCommunications({ limit: 10 });
  assert.equal((await recipients(pg))[0].state, 'unknown');
  await dueNow(pg);
  await dispatchEventCommunications({ limit: 10 });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].key, calls[1].key);
  assert.equal(calls[0].body, calls[1].body);
  assert.equal((await recipients(pg))[0].state, 'accepted');
  await assert.rejects(
    pg.query("UPDATE event_message_recipients SET email='x@example.test'"),
    /cannot change/,
  );
});

test('cancellation stops only unattempted mail and replays', async (t) => {
  const { pg, slug } = await setup(t);
  await register(slug, 'a@example.test');
  await register(slug, 'b@example.test');
  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  const confirmed = await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
  );
  const calls = provider();
  await dispatchEventCommunications({ limit: 1 });
  assert.equal(calls.length, 1);
  const cancelled = await asOwner(() =>
    messages.cancelEventBatch(
      eventId,
      batch.id,
      decision(confirmed),
      'message',
    ),
  );
  assert.equal(cancelled.state, 'cancelled');
  assert.deepEqual(
    cancelled.recipients.map((r) => r.state).sort(),
    ['accepted', 'cancelled'],
  );
  assert.equal(
    (
      await asOwner(() =>
        messages.cancelEventBatch(
          eventId,
          batch.id,
          decision(confirmed),
          'message',
        ),
      )
    ).revision,
    cancelled.revision,
  );
  await dueNow(pg);
  await dispatchEventCommunications({ limit: 10 });
  assert.equal(calls.length, 1, 'no further sends after cancellation');
});

test('another owner cannot read, review, confirm or cancel, and Chat has no Message or Invite tool', async (t) => {
  const { slug } = await setup(t);
  await register(slug, 'a@example.test');
  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  for (const attempt of [
    () => messages.readEventMessages(eventId),
    () => messages.readEventMessage(eventId, batch.id),
    () => messages.reviewEventMessage(eventId, review()),
    () =>
      messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
    () =>
      messages.cancelEventBatch(eventId, batch.id, decision(batch), 'message'),
    () => invitations.readEventInvitations(eventId),
    () =>
      invitations.reviewEventInvitations(eventId, {
        requestId: crypto.randomUUID(),
        people: [{ email: 'x@example.test' }],
      }),
  ])
    await assert.rejects(asForeign(attempt), (error) => error.status === 404);
  await assert.rejects(
    asOwner(() =>
      messages.confirmEventBatch(
        eventId,
        batch.id,
        decision(batch),
        'invitation',
      ),
    ),
    (error) => error.status === 404,
    'a Message batch cannot be confirmed through Invite',
  );
  const context = { params: Promise.resolve({ id: eventId }) };
  assert.equal(
    (await messagesRoute.GET(new Request('https://studio.example/api'), context))
      .status,
    401,
  );
  assert.equal(
    (
      await invitationsRoute.GET(
        new Request('https://studio.example/api'),
        context,
      )
    ).status,
    401,
  );
  const response = await runAsUser(owner, () =>
    reviewRoute.POST(
      new Request('https://studio.example/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(review()),
      }),
      context,
    ),
  );
  assert.equal(response.status, 201);
  const reviewed = await response.json();
  const confirmResponse = await runAsUser(foreign, () =>
    confirmRoute.POST(
      new Request('https://studio.example/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(decision(reviewed)),
      }),
      { params: Promise.resolve({ id: eventId, batchId: reviewed.id }) },
    ),
  );
  assert.equal(confirmResponse.status, 404);

  assert.ok(
    Object.keys(studioToolSchemas).every((name) => !/messag|invit/i.test(name)),
  );
  for (const file of readdirSync(new URL('../lib/', import.meta.url)).filter(
    (name) => /agent|studio-tools|voice/.test(name),
  ))
    assert.doesNotMatch(
      readFileSync(new URL('../lib/' + file, import.meta.url), 'utf8'),
      /event-message-store|event-invitation-store|\/messages\/|\/invitations\//,
      file + ' must not reach Message or Invite',
    );
});

test('a disabled sender refuses review and confirmation and queues nothing', async (t) => {
  const { pg, slug } = await setup(t);
  await register(slug, 'a@example.test');
  const batch = await asOwner(() =>
    messages.reviewEventMessage(eventId, review()),
  );
  state.env = {};
  await assert.rejects(
    asOwner(() =>
      messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
    ),
    (error) => error.status === 503,
  );
  await assert.rejects(
    asOwner(() => messages.reviewEventMessage(eventId, review())),
    (error) => error.status === 503,
  );
  assert.ok((await recipients(pg)).every((r) => r.state === 'review'));
  state.env = { ...env(), EMAIL_CAPABILITY_KEY: btoa('x'.repeat(32)) };
  await assert.rejects(
    asOwner(() =>
      messages.confirmEventBatch(eventId, batch.id, decision(batch), 'message'),
    ),
    /configuration changed/,
  );
});

async function invitationTokens(pg) {
  const tokens = new Map();
  for (const row of (
    await pg.query(
      "SELECT * FROM event_message_recipients WHERE recipient_type='invitation'",
    )
  ).rows) {
    const body = await opened(row);
    tokens.set(row.email, /#invitation=([a-f0-9]{64})/.exec(body.text)[1]);
  }
  return tokens;
}
const publicRequest = (slug, path, body, origin = 'https://studio.example') =>
  new Request(
    'https://studio.example/api/events/public/' + slug + '/invitation' + path,
    {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
const slugContext = (slug) => ({ params: Promise.resolve({ slug }) });

test('Invite reviews exact people with exclusions, sends hashed capabilities, and lists invited times', async (t) => {
  const { pg, slug } = await setup(t);
  await register(slug, 'guest@example.test', 'Already Here');
  const otherSlug = await createEvent(pg, otherEventId, 'Spring Social', 50);
  await register(otherSlug, 'past@example.test', 'Past Guest');
  const before = await asOwner(() => invitations.readEventInvitations(eventId));
  assert.deepEqual(before.candidates, [
    { email: 'past@example.test', name: 'Past Guest', source: 'past_guest' },
  ]);
  const value = {
    requestId: crypto.randomUUID(),
    people: [
      { email: 'Past@example.test', name: 'Past Guest' },
      { email: 'new@example.test' },
      { email: 'new@example.test', name: 'Twice' },
      { email: 'guest@example.test' },
    ],
    note: 'Save me a seat.',
  };
  const batch = await asOwner(() =>
    invitations.reviewEventInvitations(eventId, value),
  );
  assert.equal(batch.kind, 'invitation');
  assert.deepEqual(
    batch.recipients.map((r) => r.email).sort(),
    ['new@example.test', 'past@example.test'],
  );
  assert.deepEqual(
    batch.excluded.map((e) => [e.email, e.reason]),
    [
      ['new@example.test', 'duplicate_email'],
      ['guest@example.test', 'already_registered'],
    ],
  );
  assert.match(batch.subject, /Sara Ahmed invited you to Welcome Back Night/);
  assert.match(batch.preview, /\[private invitation link\]/);
  assert.equal(
    (await asOwner(() => invitations.reviewEventInvitations(eventId, value)))
      .id,
    batch.id,
  );
  assert.equal(
    (await asOwner(() => invitations.readEventInvitations(eventId))).invited
      .length,
    0,
    'a review invites nobody',
  );
  await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'invitation'),
  );
  const tokens = await invitationTokens(pg);
  const stored = JSON.stringify(
    (await pg.query('SELECT * FROM event_invitations')).rows,
  );
  for (const token of tokens.values()) assert.ok(!stored.includes(token));
  const calls = provider();
  await dispatchEventCommunications({ limit: 10 });
  assert.equal(calls.length, 2);
  assert.match(
    JSON.parse(calls[0].body).text,
    new RegExp('https://studio.example/e/' + slug + '#invitation=[a-f0-9]{64}'),
  );
  const after = await asOwner(() => invitations.readEventInvitations(eventId));
  assert.deepEqual(
    after.invited.map((i) => [i.email, i.status, i.delivery]).sort(),
    [
      ['new@example.test', 'pending', 'accepted'],
      ['past@example.test', 'pending', 'accepted'],
    ],
  );
  assert.ok(after.invited.every((i) => Date.parse(i.invitedAt) > 0));
  assert.deepEqual(after.candidates, []);
  const overview = await asOwner(() => messages.readEventMessages(eventId));
  assert.deepEqual(overview.audiences.invited, { guests: 2, reachable: 2 });
  const repeat = await asOwner(() =>
    invitations
      .reviewEventInvitations(eventId, {
        requestId: crypto.randomUUID(),
        people: [{ email: 'new@example.test' }],
      })
      .catch((error) => error),
  );
  assert.match(repeat.message, /already invited or registered/);
});

test('invitation capabilities accept under capacity and waitlist, decline, replay, and refuse wrong, foreign and expired tokens alike', async (t) => {
  const { pg, slug } = await setup(t, { capacity: 1 });
  const otherSlug = await createEvent(pg, otherEventId, 'Spring Social', 50);
  const people = ['one@example.test', 'two@example.test', 'three@example.test'];
  const batch = await asOwner(() =>
    invitations.reviewEventInvitations(eventId, {
      requestId: crypto.randomUUID(),
      people: people.map((email) => ({ email, name: email.split('@')[0] })),
    }),
  );
  await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'invitation'),
  );
  const foreignBatch = await asOwner(() =>
    invitations.reviewEventInvitations(otherEventId, {
      requestId: crypto.randomUUID(),
      people: [{ email: 'elsewhere@example.test' }],
    }),
  );
  await asOwner(() =>
    messages.confirmEventBatch(
      otherEventId,
      foreignBatch.id,
      decision(foreignBatch),
      'invitation',
    ),
  );
  const tokens = await invitationTokens(pg);

  const read = await publicReadRoute.POST(
    publicRequest(slug, '', { token: tokens.get('one@example.test') }),
    slugContext(slug),
  );
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), {
    status: 'pending',
    inviterName: 'Sara Ahmed',
    note: null,
    guestName: 'one',
  });

  const refusal = async (token, path = '', extra = {}) => {
    const response = await (
      path === '/accept'
        ? publicAcceptRoute
        : path === '/decline'
          ? publicDeclineRoute
          : publicReadRoute
    ).POST(
      publicRequest(slug, path, { token, ...extra }),
      slugContext(slug),
    );
    return [response.status, await response.json()];
  };
  const generic = [404, { error: 'This invitation is unavailable.' }];
  assert.deepEqual(await refusal(hex()), generic);
  assert.deepEqual(await refusal('not-a-token'), generic);
  assert.deepEqual(await refusal(tokens.get('elsewhere@example.test')), generic);
  assert.equal(
    (
      await publicReadRoute.POST(
        publicRequest(otherSlug, '', { token: tokens.get('elsewhere@example.test') }),
        slugContext(otherSlug),
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await publicReadRoute.POST(
        publicRequest(slug, '', { token: tokens.get('one@example.test') }, 'https://evil.example'),
        slugContext(slug),
      )
    ).status,
    403,
  );

  const acceptOne = {
    token: tokens.get('one@example.test'),
    requestId: crypto.randomUUID(),
    manageToken: hex(),
  };
  const [one, two] = await Promise.all([
    invitations.acceptPublicInvitation(slug, acceptOne),
    invitations.acceptPublicInvitation(slug, {
      token: tokens.get('two@example.test'),
      requestId: crypto.randomUUID(),
      manageToken: hex(),
    }),
  ]);
  assert.deepEqual(
    [one.registration.status, two.registration.status].sort(),
    ['going', 'waitlist'],
    'the capacity lock admits one and waitlists the other',
  );
  assert.equal(one.invitation.status, 'accepted');
  const guests = (
    await pg.query(
      "SELECT email,status,tracking_source FROM event_guests WHERE event_id=$1 ORDER BY email",
      [eventId],
    )
  ).rows;
  assert.deepEqual(
    guests.map((g) => g.tracking_source),
    ['invitation', 'invitation'],
  );
  const replay = await invitations.acceptPublicInvitation(slug, acceptOne);
  assert.equal(replay.registration.revision, one.registration.revision);
  assert.equal(
    (await pg.query('SELECT count(*)::int AS n FROM event_guests WHERE event_id=$1', [eventId]))
      .rows[0].n,
    2,
  );
  assert.deepEqual(
    await refusal(acceptOne.token, '/accept', {
      requestId: crypto.randomUUID(),
      manageToken: hex(),
    }),
    generic,
    'an accepted invitation cannot register a second time',
  );

  const declineThree = {
    token: tokens.get('three@example.test'),
    requestId: crypto.randomUUID(),
  };
  const declined = await publicDeclineRoute.POST(
    publicRequest(slug, '/decline', declineThree),
    slugContext(slug),
  );
  assert.equal((await declined.json()).status, 'declined');
  assert.equal(
    (await invitations.declinePublicInvitation(slug, declineThree)).status,
    'declined',
  );
  assert.deepEqual(
    await refusal(declineThree.token, '/accept', {
      requestId: crypto.randomUUID(),
      manageToken: hex(),
    }),
    generic,
  );

  await pg.exec("SET session_replication_role = replica");
  await pg.query(
    "UPDATE event_invitations SET expires_at=now()-interval '1 second' WHERE email='elsewhere@example.test'",
  );
  await pg.exec("SET session_replication_role = origin");
  const expired = await publicReadRoute.POST(
    publicRequest(otherSlug, '', { token: tokens.get('elsewhere@example.test') }),
    slugContext(otherSlug),
  );
  assert.equal((await expired.json()).status, 'expired');
  const expiredAccept = await publicAcceptRoute.POST(
    publicRequest(otherSlug, '/accept', {
      token: tokens.get('elsewhere@example.test'),
      requestId: crypto.randomUUID(),
      manageToken: hex(),
    }),
    slugContext(otherSlug),
  );
  assert.deepEqual(
    [expiredAccept.status, await expiredAccept.json()],
    generic,
  );
});

test('cancelling an invitation review revokes its unsent capabilities', async (t) => {
  const { pg, slug } = await setup(t);
  const batch = await asOwner(() =>
    invitations.reviewEventInvitations(eventId, {
      requestId: crypto.randomUUID(),
      people: [{ email: 'maybe@example.test' }],
    }),
  );
  const confirmed = await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'invitation'),
  );
  const [token] = (await invitationTokens(pg)).values();
  await asOwner(() =>
    messages.cancelEventBatch(
      eventId,
      batch.id,
      decision(confirmed),
      'invitation',
    ),
  );
  await assert.rejects(
    invitations.readPublicInvitation(slug, { token }),
    /unavailable/,
  );
  assert.equal(
    (await asOwner(() => invitations.readEventInvitations(eventId))).invited
      .length,
    0,
  );
});

test('an invitation answered before dispatch is not emailed, and a racing decline and accept keep one outcome', async (t) => {
  const { pg, slug } = await setup(t);
  const batch = await asOwner(() =>
    invitations.reviewEventInvitations(eventId, {
      requestId: crypto.randomUUID(),
      people: [
        { email: 'early@example.test', name: 'Early' },
        { email: 'race@example.test', name: 'Race' },
      ],
    }),
  );
  await asOwner(() =>
    messages.confirmEventBatch(eventId, batch.id, decision(batch), 'invitation'),
  );
  const tokens = await invitationTokens(pg);
  await invitations.declinePublicInvitation(slug, {
    token: tokens.get('early@example.test'),
    requestId: crypto.randomUUID(),
  });
  const calls = provider();
  await dispatchEventCommunications({ limit: 10 });
  assert.deepEqual(
    calls.map((c) => c.to),
    ['race@example.test'],
  );

  const token = tokens.get('race@example.test');
  const outcomes = await Promise.allSettled([
    invitations.acceptPublicInvitation(slug, {
      token,
      requestId: crypto.randomUUID(),
      manageToken: hex(),
    }),
    invitations.declinePublicInvitation(slug, {
      token,
      requestId: crypto.randomUUID(),
    }),
  ]);
  assert.equal(
    outcomes.filter((o) => o.status === 'fulfilled').length,
    1,
    JSON.stringify(outcomes.map((o) => o.reason?.message ?? o.value)),
  );
  const status = (
    await pg.query("SELECT status FROM event_invitations WHERE email='race@example.test'")
  ).rows[0].status;
  const guests = (
    await pg.query("SELECT count(*)::int AS n FROM event_guests WHERE email='race@example.test'")
  ).rows[0].n;
  assert.equal(guests, status === 'accepted' ? 1 : 0);
});
