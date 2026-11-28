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

const engagement = await import('../lib/event-engagement-store.ts');
const hostRoute = await import('../app/api/events/[id]/engagement/route.ts');
const hubRoute = await import('../app/api/events/public/[slug]/hub/route.ts');
const draft = () => ({
  enabled: true,
  expiresAt: '2037-01-01T00:00:00.000Z',
  qaEnabled: true,
  resources: [
    {
      id: crypto.randomUUID(),
      title: 'Arrival notes',
      body: 'Use the east entrance.',
      url: 'https://example.test/guide',
    },
  ],
  polls: [
    {
      id: crypto.randomUUID(),
      kind: 'choice',
      question: 'Which session?',
      open: true,
      showResults: true,
      options: [
        { id: crypto.randomUUID(), label: 'Morning' },
        { id: crypto.randomUUID(), label: 'Afternoon' },
      ],
    },
    {
      id: crypto.randomUUID(),
      kind: 'text',
      question: 'Private feedback',
      open: true,
    },
  ],
});
const host = (action, revision, value, patch = {}) =>
  asOwner(() =>
    engagement.writeEventEngagement(eventId, {
      action,
      requestId: crypto.randomUUID(),
      revision,
      draft: value,
      ...patch,
    }),
  );
async function ready(t) {
  const fixture = await setup(t);
  const page = await publish({ capacity: 100 });
  const a = rsvp({ email: 'alpha@example.test' }),
    b = rsvp({ email: 'beta@example.test' });
  const receipt = await registration.registerEventGuest(page.slug, a);
  await registration.registerEventGuest(page.slug, b);
  const value = draft();
  await host('save', 0, value);
  await host('publish', 1, value);
  return {
    ...fixture,
    page,
    a,
    b,
    receipt,
    value,
    cap: { kind: 'rsvp', manageToken: a.manageToken },
    other: { kind: 'rsvp', manageToken: b.manageToken },
  };
}
test('exact reviewed publication, private responses, approved wording and retained response rounds', async (t) => {
  const f = await ready(t);
  const answer = {
    action: 'respond',
    ...f.cap,
    requestId: crypto.randomUUID(),
    round: 1,
    pollId: f.value.polls[0].id,
    answer: f.value.polls[0].options[0].id,
  };
  const accepted = await engagement.handleAttendeeHub(f.page.slug, answer);
  assert.deepEqual(
    (await engagement.handleAttendeeHub(f.page.slug, answer)).accepted,
    accepted.accepted,
  );
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      ...answer,
      answer: f.value.polls[0].options[1].id,
    }),
    /original request/,
  );
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      ...answer,
      requestId: crypto.randomUUID(),
    }),
    /already responded/,
  );
  await engagement.handleAttendeeHub(f.page.slug, {
    ...answer,
    requestId: crypto.randomUUID(),
    pollId: f.value.polls[1].id,
    answer: 'Private survey alpha only',
  });
  const submitted = await engagement.handleAttendeeHub(f.page.slug, {
    action: 'question',
    ...f.cap,
    requestId: crypto.randomUUID(),
    round: 1,
    question: 'Private original includes my name Alpha',
  });
  let publicData = await engagement.readAttendeeHub(f.page.slug, f.other);
  assert.equal(publicData.polls[0].results[0].count, 1);
  assert.equal(publicData.polls[0].response, null);
  assert.equal(publicData.polls[1].results, null);
  assert.equal(publicData.ownQuestions.length, 0);
  assert(
    !JSON.stringify(publicData).match(
      /Private survey alpha only|Private original/,
    ),
  );
  const moderation = {
    action: 'moderate',
    requestId: crypto.randomUUID(),
    questionId: submitted.accepted.id,
    revision: 1,
    decision: 'approve',
    publicQuestion: 'Is there step-free access?',
    answer: 'Yes, use the east entrance.',
  };
  await asOwner(() => engagement.writeEventEngagement(eventId, moderation));
  await asOwner(() => engagement.writeEventEngagement(eventId, moderation));
  publicData = await engagement.readAttendeeHub(f.page.slug, f.other);
  assert.deepEqual(
    publicData.questions.map((q) => [q.question, q.answer]),
    [['Is there step-free access?', 'Yes, use the east entrance.']],
  );
  assert(
    !JSON.stringify(publicData).match(
      /Alpha|alpha@example|manage|subject_key|Private survey/,
    ),
  );
  const changed = {
    ...f.value,
    resources: [{ ...f.value.resources[0], body: 'Private new draft' }],
  };
  await host('save', 2, changed);
  assert.equal(
    (await engagement.readAttendeeHub(f.page.slug, f.cap)).resources[0].body,
    'Use the east entrance.',
  );
  await assert.rejects(host('publish', 3, f.value), /exact details/);
  const operation = {
    action: 'publish',
    requestId: crypto.randomUUID(),
    revision: 3,
    draft: changed,
  };
  await asOwner(() => engagement.writeEventEngagement(eventId, operation));
  await asOwner(() => engagement.writeEventEngagement(eventId, operation));
  const current = await asOwner(() => engagement.readEventEngagement(eventId));
  assert.equal(current.publishedRevision, 2);
  assert.equal(current.rounds.length, 2);
  assert.equal(current.responseCount, 0);
  assert.equal(
    (await asOwner(() => engagement.readEventEngagement(eventId, 1)))
      .responseCount,
    2,
  );
  assert.equal(
    (await engagement.readAttendeeHub(f.page.slug, f.cap)).polls[0].response,
    null,
  );
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      ...answer,
      requestId: crypto.randomUUID(),
    }),
    /changed or expired/,
  );
  assert.deepEqual(
    (await engagement.handleAttendeeHub(f.page.slug, answer)).accepted,
    accepted.accepted,
  );
  await assert.rejects(
    asOwner(() =>
      engagement.writeEventEngagement(eventId, {
        ...operation,
        draft: f.value,
      }),
    ),
    /original request/,
  );
});
test('capabilities do not grant host access and cancellation, revocation, archive and expiry close the hub', async (t) => {
  const f = await ready(t);
  await assert.rejects(
    engagement.readAttendeeHub(f.page.slug, {
      ...f.cap,
      manageToken: 'd'.repeat(64),
    }),
    /unavailable/,
  );
  await assert.rejects(
    engagement.readAttendeeHub(f.page.slug, { ...f.cap, kind: 'order' }),
    /unavailable/,
  );
  await assert.rejects(
    runAsUser(foreign, () => engagement.readEventEngagement(eventId)),
    /not found/,
  );
  await assert.rejects(
    runAsUser(foreign, () =>
      engagement.writeEventEngagement(eventId, {
        action: 'save',
        requestId: crypto.randomUUID(),
        revision: 2,
        draft: f.value,
      }),
    ),
    /not found/,
  );
  await f.pg.query("UPDATE event_guests SET status='cancelled' WHERE id=$1", [
    (
      await f.pg.query('SELECT id FROM event_guests WHERE manage_hash=$1', [
        await registration.hashEventValue(f.a.manageToken),
      ])
    ).rows[0].id,
  ]);
  await assert.rejects(
    engagement.readAttendeeHub(f.page.slug, f.cap),
    /unavailable/,
  );
  await f.pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  await assert.rejects(
    engagement.readAttendeeHub(f.page.slug, f.other),
    /unavailable/,
  );
  await assert.rejects(host('save', 2, f.value), /unavailable/);
  await f.pg.query("UPDATE studio_users SET enabled=1 WHERE id='owner'");
  await f.pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    groupId,
  ]);
  await assert.rejects(
    engagement.readAttendeeHub(f.page.slug, f.other),
    /unavailable/,
  );
  await f.pg.query('UPDATE campaign_groups SET archived=0 WHERE id=$1', [
    groupId,
  ]);
  await f.pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true') WHERE id=$1",
    [eventId],
  );
  await assert.rejects(
    engagement.readAttendeeHub(f.page.slug, f.other),
    /unavailable/,
  );
  await f.pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','false') WHERE id=$1",
    [eventId],
  );
  await f.pg.query(
    "UPDATE event_engagement SET published=jsonb_set(published,'{expiresAt}','\"2020-01-01T00:00:00.000Z\"') WHERE event_id=$1",
    [eventId],
  );
  assert.equal(
    (await engagement.readAttendeeHub(f.page.slug, f.other)).available,
    false,
  );
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      ...f.other,
      action: 'question',
      round: 1,
      requestId: crypto.randomUUID(),
      question: 'After expiry',
    }),
    /expired/,
  );
  await f.pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  for (const table of [
    'event_engagement',
    'event_engagement_publications',
    'event_engagement_questions',
    'event_engagement_responses',
    'event_engagement_requests',
    'event_engagement_host_requests',
  ])
    assert.equal(
      (await f.pg.query('SELECT count(*)::integer AS n FROM ' + table)).rows[0]
        .n,
      0,
    );
});
test('real public and host routes enforce authentication, origin, body bounds and schema', async (t) => {
  const f = await ready(t);
  const context = { params: Promise.resolve({ slug: f.page.slug }) };
  const body = { ...f.cap, action: 'read' };
  const read = await hubRoute.POST(req(body), context);
  assert.equal(read.status, 200);
  assert.match(read.headers.get('cache-control'), /no-store/);
  assert.equal((await read.json()).hub.available, true);
  assert.equal(
    (await hubRoute.POST(req(body, 'https://hostile.test'), context)).status,
    403,
  );
  assert.equal(
    (
      await hubRoute.POST(
        new Request('https://studio.example/api/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        context,
      )
    ).status,
    403,
  );
  assert.equal(
    (await hubRoute.POST(req({ ...body, email: 'leak@example.test' }), context))
      .status,
    400,
  );
  assert.equal(
    (await hubRoute.POST(req({ ...body, extra: 'x'.repeat(12000) }), context))
      .status,
    413,
  );
  assert.equal(
    (await hostRoute.GET(req({}), { params: Promise.resolve({ id: eventId }) }))
      .status,
    401,
  );
  const invalid = await asOwner(() =>
    hostRoute.PUT(
      new Request('https://studio.example/api/event', {
        method: 'PUT',
        headers: {
          Origin: 'https://studio.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'save',
          requestId: crypto.randomUUID(),
          revision: 2,
          draft: {
            ...f.value,
            resources: [
              { ...f.value.resources[0], url: 'javascript:alert(1)' },
            ],
          },
        }),
      }),
      { params: Promise.resolve({ id: eventId }) },
    ),
  );
  assert.equal(invalid.status, 400);
});

test('one confirmed group order has one response and cancellation or waitlisting removes eligibility', async (t) => {
  const { pg } = await setup(t),
    page = await publish({ capacity: 100 });
  const orders = await import('../lib/event-order-store.ts');
  const value = draft();
  await host('save', 0, value);
  await host('publish', 1, value);
  const buyer = rsvp({ email: 'group@example.test' });
  const order = await orders.registerEventOrder(page.slug, {
    requestId: buyer.requestId,
    manageToken: buyer.manageToken,
    name: buyer.name,
    email: buyer.email,
    website: '',
    items: [{ ticketId: null, quantity: 3, answers: {}, attendees: [] }],
  });
  const cap = { kind: 'order', manageToken: buyer.manageToken };
  const input = {
    action: 'respond',
    ...cap,
    requestId: crypto.randomUUID(),
    round: 1,
    pollId: value.polls[0].id,
    answer: value.polls[0].options[0].id,
  };
  await engagement.handleAttendeeHub(page.slug, input);
  assert.equal(
    (await engagement.readAttendeeHub(page.slug, cap)).polls[0].results[0]
      .count,
    1,
  );
  await assert.rejects(
    engagement.handleAttendeeHub(page.slug, {
      ...input,
      requestId: crypto.randomUUID(),
    }),
    /already responded/,
  );
  await pg.query(
    "UPDATE event_guests SET status='waitlist' WHERE order_id=$1",
    [order.id],
  );
  await assert.rejects(
    engagement.readAttendeeHub(page.slug, cap),
    /unavailable/,
  );
  await pg.query("UPDATE event_guests SET status='going' WHERE order_id=$1", [
    order.id,
  ]);
  await orders.manageEventOrder(page.slug, {
    action: 'cancel',
    manageToken: buyer.manageToken,
    revision: (
      await orders.manageEventOrder(page.slug, {
        action: 'read',
        manageToken: buyer.manageToken,
      })
    ).revision,
  });
  await assert.rejects(
    engagement.readAttendeeHub(page.slug, cap),
    /unavailable/,
  );
});
test('question limits, closed polls, hidden totals and rate limiting are enforced by real operations', async (t) => {
  const f = await ready(t);
  const input = {
    action: 'question',
    ...f.cap,
    requestId: crypto.randomUUID(),
    round: 1,
    question: 'Private question 0',
  };
  await engagement.handleAttendeeHub(f.page.slug, input);
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      ...input,
      requestId: crypto.randomUUID(),
    }),
    /already submitted/,
  );
  for (let i = 1; i < 5; i++)
    await engagement.handleAttendeeHub(f.page.slug, {
      ...input,
      requestId: crypto.randomUUID(),
      question: 'Private question ' + i,
    });
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      ...input,
      requestId: crypto.randomUUID(),
      question: 'Question six',
    }),
    /five-question limit/,
  );
  const closed = {
    ...f.value,
    polls: f.value.polls.map((poll) =>
      poll.kind === 'choice'
        ? { ...poll, open: false, showResults: false }
        : poll,
    ),
  };
  await host('save', 2, closed);
  await host('publish', 3, closed);
  assert.equal(
    (await engagement.readAttendeeHub(f.page.slug, f.other)).polls[0].results,
    null,
  );
  await assert.rejects(
    engagement.handleAttendeeHub(f.page.slug, {
      action: 'respond',
      ...f.other,
      requestId: crypto.randomUUID(),
      round: 2,
      pollId: closed.polls[0].id,
      answer: closed.polls[0].options[0].id,
    }),
    /not accepting/,
  );
  let last;
  for (let i = 0; i < 241; i++)
    last = await hubRoute.POST(req({ ...f.other, action: 'read' }), {
      params: Promise.resolve({ slug: f.page.slug }),
    });
  assert.equal(last.status, 429);
});
