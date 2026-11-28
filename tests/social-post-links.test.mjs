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
const { campaignSchema } = await import('../lib/validation.ts');
const { eventFingerprint } = await import('../lib/event-content.ts');
const contract = await import('../lib/social-contract.ts');
const publishing = await import('../lib/social-publishing.ts');
const ops = await import('../lib/event-operations-store.ts');
const registration = await import('../lib/event-registration-store.ts');
const ticketing = await import('../lib/event-ticketing.ts');
const ticketStore = await import('../lib/event-ticketing-store.ts');
const orders = await import('../lib/event-order-store.ts');
const links = await import('../lib/event-link-store.ts');
const webhookRoute =
  await import('../app/api/payments/stripe/webhook/route.ts');
const {
  postText,
  postLinkFromSearch,
  newPostLinkToken,
  postLinkLimit,
  eventPagePath,
  trackedPostLink,
  reviewPostText,
} = await import('../lib/social-post-links.ts');

const users = {
  owner: { id: 'owner', email: 'owner@example.test', workosId: 'workos_owner' },
  team: { id: 'team', email: 'team@example.test', workosId: 'workos_team' },
};
const as = (user, fn) => runAsUser(users[user], fn);
const ORIGIN = 'https://irsal.test';
const TOKEN = /^[A-Za-z0-9]{16}$/;
const originalFetch = globalThis.fetch;
const viaOf = (link) => new URL(link).searchParams.get('via');
const count = async (pg, table) =>
  (await pg.query(`SELECT count(*)::integer AS n FROM ${table}`)).rows[0].n;

/**
 * An isolated world: PGlite, a sandbox Postproxy, an optional mocked Stripe,
 * and helpers that create events, connected accounts and shared posts through
 * the same store functions the routes call.
 */
async function world(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  const queued = [];
  state.env = {
    POSTPROXY_API_KEY: 't_test',
    POSTPROXY_ENVIRONMENT: 'sandbox',
    SOCIAL_MEDIA_SIGNING_KEY: 'test-media-key-'.repeat(4),
    PUBLISH_QUEUE: { send: async (message) => void queued.push(message) },
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    await pg.close();
  });
  const sent = [],
    posts = new Map(),
    stripe = { sessions: new Map(), keys: new Map(), number: 0 };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.origin === 'https://api.postproxy.dev') {
      if (init.method === 'POST' && url.pathname === '/api/posts') {
        const body = JSON.parse(init.body);
        sent.push(body);
        const post = {
          id: 'post' + (posts.size + 1),
          body: body.post.body,
          status: body.post.scheduled_at ? 'scheduled' : 'processed',
          media: body.media.map((source_url) => ({
            source_url,
            status: 'processed',
          })),
          platforms: [
            {
              profile_id: body.profiles[0],
              platform: Object.keys(body.platforms)[0],
              status: 'pending',
              permalink: null,
            },
          ],
        };
        posts.set(post.id, post);
        return Response.json(post, { status: 201 });
      }
      const id = url.pathname.split('/').at(-1);
      if (url.pathname.startsWith('/api/posts/') && posts.has(id))
        return Response.json(posts.get(id));
      throw Error('Unexpected Postproxy route ' + url.pathname);
    }
    if (url.origin === 'https://api.stripe.com') return stripeFetch(url, init);
    throw Error('No network in post link tests: ' + url.href);
  };
  function stripeFetch(url, init) {
    const method = init.method ?? 'GET',
      body = init.body ?? '';
    if (url.pathname === '/v1/accounts/acct_Organizer')
      return Response.json({
        id: 'acct_Organizer',
        type: 'standard',
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
      });
    const key = new Headers(init.headers).get('Idempotency-Key');
    if (method === 'POST' && key && stripe.keys.has(key))
      return Response.json(stripe.keys.get(key));
    if (url.pathname === '/v1/checkout/sessions' && method === 'POST') {
      const params = new URLSearchParams(body),
        id = 'cs_test_' + ++stripe.number;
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
      stripe.sessions.set(id, session);
      stripe.keys.set(key, structuredClone(session));
      return Response.json(session);
    }
    if (url.pathname.startsWith('/v1/checkout/sessions/'))
      return Response.json(stripe.sessions.get(url.pathname.split('/').at(-1)));
    if (url.pathname.startsWith('/v1/payment_intents/'))
      return Response.json(stripe.intent);
    if (url.pathname.startsWith('/v1/charges/'))
      return Response.json(stripe.charge);
    if (url.pathname === '/v1/refunds' && method === 'GET')
      return Response.json({ has_more: false, data: [] });
    throw Error('Unexpected Stripe call ' + method + ' ' + url.pathname);
  }

  /** An owned organization, saved event and its first revision. */
  async function event(ownerId = 'owner', name = 'Long Table') {
    const id = crypto.randomUUID(),
      groupId = crypto.randomUUID();
    await pg.query(
      'INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,$2,$3,now())',
      [groupId, ownerId, 'Org of ' + ownerId],
    );
    const payload = {
      ...blankCampaign(name, groupId),
      id,
      revision: 1,
      event: {
        ...blankCampaign().event,
        title: name,
        organizer: 'Northstar',
        description: 'Dinner with neighbours.',
        date: '24 October 2036',
        time: '6 PM',
        venue: 'Garden Hall',
        website: '',
      },
    };
    await pg.query(
      'INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,1,now())',
      [id, ownerId, name, groupId, payload],
    );
    await pg.query(
      'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES($1,$2,1,$3,now())',
      [crypto.randomUUID(), id, payload],
    );
    const basis = eventFingerprint(campaignSchema.parse(payload));
    return { id, ownerId, groupId, name, basis };
  }
  const saveTickets = (ev, tickets) =>
    as(ev.ownerId, () =>
      ticketStore.saveEventTicketing(ev.id, {
        revision: 0,
        settings: {
          ...ticketing.emptyTicketing(),
          contactEmail: ev.ownerId + '@example.test',
          tickets,
        },
      }),
    );
  const setPage = (ev, state = 'open', capacity = 50) =>
    as(ev.ownerId, async () =>
      registration.saveEventRegistration(ev.id, {
        revision: (await ops.readEventRegistration(ev.id)).revision,
        designRevision: 1,
        state,
        capacity,
        canvasId: null,
      }),
    );
  const accounts = new Map();
  /** A connected sandbox account plus one prepared poster for its owner. */
  async function account(ownerId, platform) {
    const groupProvider = 'group-' + ownerId;
    if (
      !(
        await pg.query('SELECT 1 FROM social_groups WHERE owner_id=$1', [
          ownerId,
        ])
      ).rows.length
    )
      await pg.query(
        'INSERT INTO social_groups(id,owner_id,provider_id) VALUES($1,$2,$3)',
        ['g-' + ownerId, ownerId, groupProvider],
      );
    const id = ownerId + '-' + platform;
    const value = {
      id,
      profileId: id,
      groupId: groupProvider,
      platform,
      name: platform + ' of ' + ownerId,
      connectionName: platform + ' of ' + ownerId,
      status: 'active',
      placementId: null,
    };
    await pg.query(
      'INSERT INTO social_accounts(id,owner_id,group_id,payload) VALUES($1,$2,$3,$4)',
      [id, ownerId, groupProvider, JSON.stringify(value)],
    );
    accounts.set(id, value);
    return value;
  }
  const medias = new Map();
  async function media(ownerId, height = 1350) {
    const key = ownerId + ':' + height;
    if (medias.has(key)) return medias.get(key);
    const value = contract.socialMediaSchema.parse({
      id: crypto.randomUUID(),
      name: 'Poster.jpg',
      kind: 'image',
      contentType: 'image/jpeg',
      bytes: 1000,
      width: 1080,
      height,
    });
    await pg.query(
      "INSERT INTO stored_assets(key,owner_id,bytes,state,lease_until) VALUES($1,$2,1000,'ready',now())",
      [value.id, ownerId],
    );
    state.files.set(value.id, {
      size: 1000,
      httpMetadata: { contentType: 'image/jpeg' },
      customMetadata: { ownerId, socialMedia: JSON.stringify(value) },
    });
    medias.set(key, value);
    return value;
  }
  /** A Share request for one event, exactly as the review UI submits it. */
  async function share(ev, targets, schedules) {
    const list = [];
    for (const target of targets) {
      const acct = await account.get(ev.ownerId, target.platform);
      const format = target.format ?? 'post';
      list.push({
        id: crypto.randomUUID(),
        accountId: acct.id,
        format,
        caption: target.caption ?? 'The Long Table. 24 October at Garden Hall.',
        captionBasis: ev.basis,
        media: [await media(ev.ownerId, format === 'story' ? 1920 : 1350)],
        options: target.options ?? {},
        ...(target.link === undefined ? {} : { link: target.link }),
      });
    }
    return {
      requestId: crypto.randomUUID(),
      designId: ev.id,
      sourceRevision: 1,
      targets: list,
      schedules: schedules ?? [
        { id: 'announcement', label: 'Announcement', at: null },
      ],
    };
  }
  account.get = async (ownerId, platform) =>
    accounts.get(ownerId + '-' + platform) ?? account(ownerId, platform);
  const enqueue = (ev, input) =>
    as(ev.ownerId, () => publishing.enqueuePublishing(input, ORIGIN));
  const review = (ev, input) =>
    as(ev.ownerId, () => publishing.reviewPublishing(input, ORIGIN));
  async function dispatch(id) {
    await pg.query(
      "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second' WHERE id=$1",
      [id],
    );
    const before = sent.length;
    await publishing.processSocialDelivery(id);
    return sent.slice(before);
  }
  /** One published page plus one X post carrying its own link. */
  async function linkedPost(ownerId = 'owner', name = 'Long Table') {
    const ev = await event(ownerId, name);
    const page = await setPage(ev);
    const link = `${ORIGIN}/e/${page.slug}`;
    const batch = await enqueue(ev, await share(ev, [{ platform: 'x', link }]));
    const post = batch.deliveries[0];
    return { ev, page, link, post, token: viaOf(post.link) };
  }
  const report = (ev, options) =>
    as(ev.ownerId, () => ticketStore.eventRegistrationReport(ev.id, options));
  const analytics = (ownerId, scope = {}) =>
    as(ownerId, () =>
      publishing.socialAnalytics(
        new Date(Date.now() - 86400_000).toISOString(),
        new Date(Date.now() + 86400_000).toISOString(),
        undefined,
        undefined,
        undefined,
        scope,
      ),
    );
  return {
    pg,
    sent,
    queued,
    stripe,
    event,
    saveTickets,
    setPage,
    account,
    share,
    enqueue,
    review,
    dispatch,
    linkedPost,
    report,
    analytics,
  };
}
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
const ticket = (patch = {}) => ({
  id: crypto.randomUUID(),
  name: 'General admission',
  description: 'A place at the table.',
  capacity: 20,
  minPerOrder: 1,
  maxPerOrder: 4,
  opensAt: null,
  closesAt: null,
  hidden: false,
  accessCode: '',
  checkInOpensAt: null,
  checkInClosesAt: null,
  ...patch,
});
const orderInput = (items, patch = {}) => ({
  requestId: crypto.randomUUID(),
  manageToken: rsvp().manageToken,
  name: 'Buyer',
  email: crypto.randomUUID() + '@example.test',
  website: '',
  accessCode: '',
  trackingSource: '',
  items: items.map(([ticketId, quantity]) => ({
    ticketId,
    quantity,
    answers: {},
    attendees: [],
  })),
  ...patch,
});
const postRow = (report, id) => report.posts.find((p) => p.id === id);

// ---------------------------------------------------------------------------
// Pure helpers

test('postText appends the tracked link once, or takes over the page link already in the caption', () => {
  const page = 'https://irsal.test/e/long-table';
  const tracked = page + '?via=Abcdefgh12345678';
  assert.equal(postText('Join us', undefined), 'Join us');
  assert.equal(postText('Join us  \n', tracked), 'Join us\n\n' + tracked);
  assert.equal(postText('', tracked), tracked);
  assert.equal(
    postText(`RSVP at ${page}. See you!`, tracked),
    `RSVP at ${tracked}. See you!`,
  );
  for (const [before, after] of [
    [`(${page})`, `(${tracked})`],
    [`${page}!`, `${tracked}!`],
    [`${page},`, `${tracked},`],
    [`${page}\nDoors at 6`, `${tracked}\nDoors at 6`],
  ])
    assert.equal(postText(before, tracked), after);
  const inline = postText(`Tickets: ${page}`, tracked);
  assert.equal(inline.split(page).length - 1, 1, 'no duplicate link');
  // A different page that merely shares the prefix is not this event's link.
  for (const other of [
    page + '-2',
    page + '/extra',
    page + '.html',
    'https://irsal.test.evil/e/long-table',
  ])
    assert.equal(
      postText(`See ${other}`, tracked),
      `See ${other}\n\n${tracked}`,
      other,
    );
});

test('review text has exactly the length of the text a real post sends', () => {
  const page = 'https://irsal.test/e/long-table';
  for (const caption of ['', 'Join us', `RSVP ${page} now`]) {
    assert.equal(
      reviewPostText(caption, page).length,
      postText(caption, trackedPostLink(page, newPostLinkToken())).length,
    );
    assert.equal(reviewPostText(caption, undefined), caption);
  }
});

test('page tokens are opaque 16-character alphanumerics and only well-formed ones are read back', () => {
  const tokens = new Set();
  for (let i = 0; i < 500; i++) {
    const token = newPostLinkToken();
    assert.match(token, TOKEN);
    tokens.add(token);
  }
  assert.equal(tokens.size, 500);
  assert.equal(postLinkFromSearch('?via=Abcdefgh12345678'), 'Abcdefgh12345678');
  assert.equal(
    postLinkFromSearch('?ref=a&via=Abcdefgh12345678'),
    'Abcdefgh12345678',
  );
  for (const search of [
    '',
    '?via=',
    '?via=short',
    '?via=Abcdefgh123456789',
    '?via=Abcdefgh1234567!',
    '?via=Abcdefgh-2345678',
    '?other=Abcdefgh12345678',
  ])
    assert.equal(postLinkFromSearch(search), undefined, search);
});

test('only clickable post captions can carry an event link, and only published pages have one', () => {
  for (const platform of ['x', 'linkedin', 'whatsapp', 'discord', 'slack'])
    assert.equal(postLinkLimit(platform, 'post'), null, platform);
  assert.match(postLinkLimit('instagram', 'post'), /Instagram/);
  assert.match(postLinkLimit('tiktok', 'post'), /TikTok/);
  assert.match(postLinkLimit('instagram', 'story', 'story'), /Stories/);
  assert.match(postLinkLimit('youtube', 'post', 'thumbnail'), /thumbnail/i);
  assert.equal(eventPagePath({ state: 'draft', slug: 'abc' }), null);
  assert.equal(eventPagePath({ state: 'open', slug: null }), null);
  assert.equal(
    eventPagePath({ state: 'open', slug: 'abc', publicSlug: null }),
    '/e/abc',
  );
  // A closed page keeps its link, and the custom alias wins (the QR rule).
  assert.equal(
    eventPagePath({ state: 'closed', slug: 'abc', publicSlug: 'dinner' }),
    '/e/dinner',
  );
});

// ---------------------------------------------------------------------------
// Receipts and dispatch

test('each accepted post gets its own tracked link, sends it to the provider, and replays without a new token', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  const page = await w.setPage(ev);
  const link = `${ORIGIN}/e/${page.slug}`;
  const caption = 'The Long Table. 24 October at Garden Hall.';
  const later = new Date(Date.now() + 2 * 86400_000).toISOString();
  const input = await w.share(
    ev,
    [
      { platform: 'x', link, caption },
      {
        platform: 'linkedin',
        link,
        caption: `Save your seat: ${link}. Doors at 6.`,
      },
    ],
    [
      { id: 'now', label: 'Announcement', at: null },
      { id: 'later', label: 'Reminder', at: later },
    ],
  );
  assert.deepEqual(await w.review(ev, input).then((r) => r.valid), true);
  const batch = await w.enqueue(ev, input);
  assert.equal(batch.deliveries.length, 4);
  const tokens = batch.deliveries.map((d) => {
    assert.match(
      d.link,
      new RegExp(`^${link.replace(/[.?/]/g, '\\$&')}\\?via=[A-Za-z0-9]{16}$`),
    );
    return viaOf(d.link);
  });
  assert.equal(new Set(tokens).size, 4, 'every post and schedule is distinct');

  const x = batch.deliveries.find(
    (d) => d.account.platform === 'x' && !d.scheduledAt,
  );
  const [xRequest] = await w.dispatch(x.id);
  assert.equal(xRequest.post.body, `${caption}\n\n${x.link}`);
  const linkedin = batch.deliveries.find(
    (d) => d.account.platform === 'linkedin' && !d.scheduledAt,
  );
  const [liRequest] = await w.dispatch(linkedin.id);
  assert.equal(
    liRequest.post.body,
    `Save your seat: ${linkedin.link}. Doors at 6.`,
  );
  // The saved caption stays the organizer's own text.
  assert.equal(
    (
      await as('owner', () => publishing.readSocialBatch(batch.id))
    ).deliveries.find((d) => d.id === linkedin.id).caption,
    `Save your seat: ${link}. Doors at 6.`,
  );

  const links = await count(w.pg, 'social_post_links');
  const replay = await w.enqueue(ev, input);
  assert.equal(replay.id, batch.id);
  assert.deepEqual(
    replay.deliveries.map((d) => [d.id, d.link]).sort(),
    batch.deliveries.map((d) => [d.id, d.link]).sort(),
  );
  assert.equal(await count(w.pg, 'social_post_links'), links);

  // A post without a link sends its caption untouched and has no tracked link.
  const plain = await w.enqueue(
    ev,
    await w.share(ev, [{ platform: 'x', caption }]),
  );
  assert.equal(plain.deliveries[0].link, null);
  const [plainRequest] = await w.dispatch(plain.deliveries[0].id);
  assert.equal(plainRequest.post.body, caption);
});

test('posts that cannot carry a clickable link are rejected at review and create no receipts', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  const page = await w.setPage(ev);
  const link = `${ORIGIN}/e/${page.slug}`;
  const cases = [
    [
      { platform: 'instagram', link },
      /Instagram captions can.t hold a clickable link/,
    ],
    [
      {
        platform: 'instagram',
        link,
        format: 'story',
        caption: '',
        options: { postType: 'story' },
      },
      /Stories carry no caption or link/,
    ],
    [
      { platform: 'tiktok', link },
      /TikTok captions can.t hold a clickable link/,
    ],
  ];
  for (const [target, reason] of cases) {
    const input = await w.share(ev, [target]);
    await assert.rejects(w.review(ev, input), { status: 400, message: reason });
    await assert.rejects(w.enqueue(ev, input), {
      status: 400,
      message: reason,
    });
    // The same post without a link is not refused for a link reason.
    const { link: _omit, ...plain } = target;
    await w.review(ev, await w.share(ev, [plain])).then(
      () => {},
      (error) => assert.doesNotMatch(error.message, reason),
    );
  }
  assert.equal(await count(w.pg, 'social_batches'), 0);
  assert.equal(await count(w.pg, 'social_post_links'), 0);
});

test('the posted text, link included, must fit the platform caption limit', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  const page = await w.setPage(ev);
  const link = `${ORIGIN}/e/${page.slug}`;
  const added = postText('a', trackedPostLink(link, 'x'.repeat(16))).length - 1;
  const words = (n) =>
    'Long table night '.repeat(400).slice(0, n).trimEnd().padEnd(n, 'x');
  const full = await w.share(ev, [
    { platform: 'linkedin', link, caption: words(3000) },
  ]);
  await assert.rejects(w.review(ev, full), {
    status: 400,
    message: /Shorten this caption/,
  });
  assert.equal(
    (
      await w.review(
        ev,
        await w.share(ev, [{ platform: 'linkedin', caption: words(3000) }]),
      )
    ).valid,
    true,
  );
  assert.equal(
    (
      await w.review(
        ev,
        await w.share(ev, [
          { platform: 'linkedin', link, caption: words(3000 - added) },
        ]),
      )
    ).valid,
    true,
  );
});

test('a link that is not the current public page is refused with 409 and nothing is queued', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  await as('owner', () => ops.ensureEventRegistration(ev.id));
  const draft = await as('owner', () => ops.readEventRegistration(ev.id));
  assert.equal(draft.state, 'draft');
  const draftLink = `${ORIGIN}/e/${draft.slug}`;
  const conflict = { status: 409, message: /event page link changed/ };
  await assert.rejects(
    w.enqueue(ev, await w.share(ev, [{ platform: 'x', link: draftLink }])),
    conflict,
  );
  const page = await w.setPage(ev);
  for (const wrong of [
    `${ORIGIN}/e/another-event`,
    `https://elsewhere.test/e/${page.slug}`,
    `${ORIGIN}/e/${page.slug}?via=Abcdefgh12345678`,
  ])
    await assert.rejects(
      w.enqueue(ev, await w.share(ev, [{ platform: 'x', link: wrong }])),
      conflict,
      wrong,
    );
  // Another event's page is never this event's link.
  const other = await w.event('owner', 'Other');
  const otherPage = await w.setPage(other);
  await assert.rejects(
    w.enqueue(
      ev,
      await w.share(ev, [
        { platform: 'x', link: `${ORIGIN}/e/${otherPage.slug}` },
      ]),
    ),
    conflict,
  );
  assert.equal(await count(w.pg, 'social_batches'), 0);
  assert.equal(await count(w.pg, 'social_post_links'), 0);

  // With a custom alias, the alias is the page link (the QR rule).
  const current = await as('owner', () => ops.readEventRegistration(ev.id));
  await as('owner', () =>
    links.saveEventLink(ev.id, {
      slug: 'long-table-dinner',
      revision: current.revision,
    }),
  );
  await assert.rejects(
    w.enqueue(
      ev,
      await w.share(ev, [{ platform: 'x', link: `${ORIGIN}/e/${page.slug}` }]),
    ),
    conflict,
  );
  const batch = await w.enqueue(
    ev,
    await w.share(ev, [
      { platform: 'x', link: `${ORIGIN}/e/long-table-dinner` },
    ]),
  );
  assert.match(
    batch.deliveries[0].link,
    /\/e\/long-table-dinner\?via=[A-Za-z0-9]{16}$/,
  );
});

// ---------------------------------------------------------------------------
// Attribution

test('RSVPs through a post link count as going and checked in for that post, in the report and analytics', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  const general = ticket();
  await w.saveTickets(ev, [general]);
  const page = await w.setPage(ev);
  const link = `${ORIGIN}/e/${page.slug}`;
  const batch = await w.enqueue(
    ev,
    await w.share(ev, [
      { platform: 'x', link },
      { platform: 'linkedin', link },
    ]),
  );
  const [xPost, liPost] = ['x', 'linkedin'].map((p) =>
    batch.deliveries.find((d) => d.account.platform === p),
  );
  const unlinked = await w.enqueue(
    ev,
    await w.share(ev, [{ platform: 'discord' }]),
  );
  const via = viaOf(xPost.link);
  const first = await registration.registerEventGuest(
    page.slug,
    rsvp({ ticketId: general.id, via }),
  );
  await registration.registerEventGuest(
    page.slug,
    rsvp({ ticketId: general.id, via, partySize: 2 }),
  );
  await registration.registerEventGuest(
    page.slug,
    rsvp({ ticketId: general.id }),
  );

  let report = await w.report(ev);
  assert.equal(
    report.posts.length,
    1,
    'posts with nobody registered are omitted',
  );
  assert.deepEqual(
    {
      ...postRow(report, xPost.id),
      posted_at: undefined,
    },
    {
      id: xPost.id,
      event: 'Long Table',
      platform: 'x',
      account: 'x of owner',
      post_type: 'post',
      posted_at: undefined,
      going: 3,
      checked_in: 0,
    },
  );

  await as('owner', () =>
    ticketStore.checkInEventTicket(ev.id, {
      code: first.checkInCode,
      checkIn: true,
      revision: first.revision,
    }),
  );
  report = await w.report(ev);
  assert.equal(postRow(report, xPost.id).going, 3);
  assert.equal(postRow(report, xPost.id).checked_in, 1);
  assert.equal(postRow(report, liPost.id), undefined);

  const { posts } = await w.analytics('owner', { eventId: ev.id });
  const byId = new Map(posts.map((p) => [p.id, p]));
  assert.deepEqual(byId.get(xPost.id).guests, { going: 3, checkedIn: 1 });
  assert.deepEqual(byId.get(liPost.id).guests, { going: 0, checkedIn: 0 });
  assert.equal(byId.get(unlinked.deliveries[0].id).guests, null);
});

test('free orders through a post link attribute every admission on the order', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  const a = ticket(),
    b = ticket({ name: 'Workshop' });
  await w.saveTickets(ev, [a, b]);
  const page = await w.setPage(ev);
  const link = `${ORIGIN}/e/${page.slug}`;
  const batch = await w.enqueue(
    ev,
    await w.share(ev, [{ platform: 'linkedin', link }]),
  );
  const post = batch.deliveries[0];
  const input = orderInput(
    [
      [a.id, 2],
      [b.id, 1],
    ],
    { via: viaOf(post.link) },
  );
  const order = await orders.registerEventOrder(page.slug, input);
  assert.equal(order.status, 'going');
  await orders.registerEventOrder(page.slug, orderInput([[a.id, 1]]));
  const report = await w.report(ev);
  assert.equal(report.posts.length, 1);
  assert.equal(postRow(report, post.id).going, 3);
  assert.equal(postRow(report, post.id).checked_in, 0);
  // The exact retry is the same order and does not count twice.
  await orders.registerEventOrder(page.slug, input);
  assert.equal(postRow(await w.report(ev), post.id).going, 3);
  const { posts } = await w.analytics('owner');
  assert.deepEqual(posts.find((p) => p.id === post.id).guests, {
    going: 3,
    checkedIn: 0,
  });
});

test('a paid order through a post link counts only after payment succeeds', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  Object.assign(state.env, {
    STRIPE_SECRET_KEY: 'sk_test_' + 'isolatedfixtureonly',
    STRIPE_CONNECT_CLIENT_ID: 'ca_fixture',
    STRIPE_MODE: 'test',
    STRIPE_PUBLIC_BASE_URL: 'https://studio.example',
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'isolatedfixtureonly',
    STRIPE_TICKETS_ENABLED: 'true',
  });
  await w.pg.query(
    "INSERT INTO organizer_payment_accounts(organization_id,owner_id,account_id,mode,state,charges_enabled,payouts_enabled,details_submitted) VALUES($1,'owner','acct_Organizer','test','connected',true,true,true)",
    [ev.groupId],
  );
  const paid = ticket({ price: 2500 });
  await w.saveTickets(ev, [paid]);
  const page = await w.setPage(ev);
  const batch = await w.enqueue(
    ev,
    await w.share(ev, [{ platform: 'x', link: `${ORIGIN}/e/${page.slug}` }]),
  );
  const post = batch.deliveries[0];
  const input = orderInput([[paid.id, 2]], {
    via: viaOf(post.link),
    acceptedTotal: 5000,
    acceptedCurrency: 'cad',
  });
  const pending = await orders.registerEventOrder(page.slug, input);
  assert.equal(pending.status, 'pending');
  assert.equal(postRow(await w.report(ev), post.id), undefined);

  const session = [...w.stripe.sessions.values()].at(-1);
  Object.assign(session, {
    status: 'complete',
    payment_status: 'paid',
    payment_intent: 'pi_test1',
    url: null,
  });
  w.stripe.intent = {
    id: 'pi_test1',
    livemode: false,
    amount: session.amount_total,
    currency: session.currency,
    status: 'succeeded',
    metadata: session.metadata,
    latest_charge: 'ch_test1',
  };
  w.stripe.charge = {
    id: 'ch_test1',
    livemode: false,
    paid: true,
    amount: session.amount_total,
    amount_refunded: 0,
    currency: session.currency,
    payment_intent: 'pi_test1',
    disputed: false,
  };
  const raw = JSON.stringify({
    id: 'evt_' + crypto.randomUUID().replaceAll('-', ''),
    account: 'acct_Organizer',
    livemode: false,
    type: 'checkout.session.completed',
    data: { object: session },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(state.env.STRIPE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = Buffer.from(
    await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(timestamp + '.' + raw),
    ),
  ).toString('hex');
  const delivered = await webhookRoute.POST(
    new Request('https://studio.example/api/payments/stripe/webhook', {
      method: 'POST',
      headers: { 'Stripe-Signature': `t=${timestamp},v1=${digest}` },
      body: raw,
    }),
  );
  assert.equal(delivered.status, 200, await delivered.text());
  const settled = await orders.manageEventOrder(page.slug, {
    manageToken: input.manageToken,
    action: 'read',
  });
  assert.equal(settled.status, 'going');
  const row = postRow(await w.report(ev), post.id);
  assert.equal(row.going, 2);
});

test('malformed, unknown, other-event and other-owner tokens register the guest without attribution', async (t) => {
  const w = await world(t);
  const a = await w.linkedPost('owner', 'Event A');
  const b = await w.linkedPost('owner', 'Event B');
  const foreign = await w.linkedPost('team', 'Team event');
  const tokens = [
    'abc!',
    'Abcdefgh123456789',
    'short',
    'AAAAAAAAAAAAAAAA',
    b.token,
    foreign.token,
  ];
  for (const via of tokens) {
    const receipt = await registration.registerEventGuest(
      a.page.slug,
      rsvp({ via }),
    );
    assert.equal(receipt.status, 'going', via);
  }
  const guests = await as('owner', () => ops.readEventGuests(a.ev.id));
  assert.equal(guests.guests.length, tokens.length);
  for (const ev of [a.ev, b.ev, foreign.ev])
    assert.deepEqual((await w.report(ev)).posts, [], ev.name);
  const owned = (await w.analytics('owner')).posts;
  for (const post of owned)
    assert.deepEqual(post.guests, { going: 0, checkedIn: 0 });
  assert.deepEqual(
    (await w.analytics('team')).posts.map((p) => p.guests),
    [{ going: 0, checkedIn: 0 }],
  );
});

test('free orders ignore tokens from another event or owner', async (t) => {
  const w = await world(t);
  const a = await w.event('owner', 'Event A');
  const general = ticket();
  await w.saveTickets(a, [general]);
  const page = await w.setPage(a);
  const b = await w.linkedPost('owner', 'Event B');
  const foreign = await w.linkedPost('team', 'Team event');
  for (const via of [b.token, foreign.token, 'AAAAAAAAAAAAAAAA', 'bad token'])
    assert.equal(
      (
        await orders.registerEventOrder(
          page.slug,
          orderInput([[general.id, 1]], { via }),
        )
      ).status,
      'going',
    );
  for (const ev of [a, b.ev, foreign.ev])
    assert.deepEqual((await w.report(ev)).posts, []);
});

test('owners never see each other’s posts, links or guest counts', async (t) => {
  const w = await world(t);
  const mine = await w.linkedPost('owner', 'Mine');
  const theirs = await w.linkedPost('team', 'Theirs');
  await registration.registerEventGuest(
    mine.page.slug,
    rsvp({ via: mine.token, partySize: 2 }),
  );
  await registration.registerEventGuest(
    theirs.page.slug,
    rsvp({ via: theirs.token, partySize: 1 }),
  );
  for (const { user, own, other } of [
    { user: 'owner', own: mine, other: theirs },
    { user: 'team', own: theirs, other: mine },
  ]) {
    for (const scope of ['event', 'organization', 'workspace']) {
      const report = await w.report(own.ev, { scope });
      assert.deepEqual(
        report.posts.map((p) => p.id),
        [own.post.id],
        user + ' ' + scope,
      );
      const text = JSON.stringify(report);
      assert(!text.includes(other.post.id));
      assert(!text.includes(other.ev.name));
    }
    const { posts } = await w.analytics(user);
    assert.deepEqual(
      posts.map((p) => [p.id, p.guests]),
      [[own.post.id, { going: own === mine ? 2 : 1, checkedIn: 0 }]],
    );
    const text = JSON.stringify(posts);
    assert(!text.includes(other.token));
    assert(!text.includes(other.post.id));
    await assert.rejects(
      as(user, () => ticketStore.eventRegistrationReport(other.ev.id)),
      { status: 404 },
    );
    await assert.rejects(
      as(user, () => publishing.readSocialDelivery(other.post.id)),
    );
  }
});

test('a post link cannot be rewritten once its receipt exists', async (t) => {
  const w = await world(t);
  const a = await w.linkedPost('owner', 'Event A');
  const b = await w.linkedPost('owner', 'Event B');
  for (const sql of [
    'UPDATE social_post_links SET event_id=$2 WHERE token=$1',
    "UPDATE social_post_links SET token='ZZZZZZZZZZZZZZZZ' WHERE token=$1",
    'UPDATE social_post_links SET created_at=now() WHERE token=$1',
  ])
    await assert.rejects(
      w.pg.query(sql, sql.includes('$2') ? [a.token, b.ev.id] : [a.token]),
      (error) => error.code === '23514',
    );
  await registration.registerEventGuest(a.page.slug, rsvp({ via: a.token }));
  assert.equal(postRow(await w.report(a.ev), a.post.id).going, 1);
});

test('public pages and guest receipts never expose the post behind a link', async (t) => {
  const w = await world(t);
  const ev = await w.event();
  const general = ticket();
  await w.saveTickets(ev, [general]);
  const page = await w.setPage(ev);
  const link = `${ORIGIN}/e/${page.slug}`;
  const batch = await w.enqueue(
    ev,
    await w.share(ev, [{ platform: 'x', link }]),
  );
  const post = batch.deliveries[0],
    token = viaOf(post.link);
  const secrets = [post.id, batch.id, 'x of owner', post.account.profileId];
  const attempt = rsvp({ ticketId: general.id, via: token });
  const order = orderInput([[general.id, 1]], { via: token });
  const surfaces = [
    await registration.readPublicEvent(page.slug),
    await registration.registerEventGuest(page.slug, attempt),
    await registration.manageEventRsvp(page.slug, {
      manageToken: attempt.manageToken,
    }),
    await orders.registerEventOrder(page.slug, order),
    await orders.manageEventOrder(page.slug, {
      manageToken: order.manageToken,
      action: 'read',
    }),
  ];
  for (const surface of surfaces) {
    const text = JSON.stringify(surface);
    for (const secret of secrets) assert(!text.includes(secret), secret);
  }
  assert(!JSON.stringify(surfaces[0]).includes(token));
});

test('a queued post is not sent once its event page stops being public', async (t) => {
  const w = await world(t);
  const { ev, post } = await w.linkedPost();
  await w.setPage(ev, 'draft');
  assert.deepEqual(await w.dispatch(post.id), [], 'nothing reaches the provider');
  const saved = (
    await as(ev.ownerId, () => publishing.readSocialDelivery(post.id))
  );
  assert.equal(saved.status, 'failed');
  assert.match(saved.error, /no longer public/);
  assert.equal(saved.canRetry, true);
});
