import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/social-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (url.pathname.endsWith('/lib/server.ts'))
        return {
          url: new URL('./fixtures/social-transport.mjs', import.meta.url).href,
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
const { eventFingerprint } = await import('../lib/event-content.ts');
const publishing = await import('../lib/social-publishing.ts');
const social = await import('../lib/social.ts');
const inbox = await import('../lib/social-inbox.ts');
const { executeSocialOperation } = await import('../lib/zernio-operation.ts');
const { verifyZernioWebhook, receivePostproxyWebhook } =
  await import('../lib/social-webhook.ts');
const { normalizeZernioPost } = await import('../lib/zernio-publishing.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const team = {
  id: 'team',
  email: 'team@example.test',
  workosId: 'workos_team',
};
const asOwner = (fn) => runAsUser(owner, fn);
const profile = 'a'.repeat(24),
  accountId = 'b'.repeat(24),
  otherId = 'c'.repeat(24),
  postId = 'd'.repeat(24);
const realFetch = globalThis.fetch;
const json = (value, status = 200) => Response.json(value, { status });
async function fixture(t) {
  const { db, pg } = await testDatabase();
  state.db = db;
  const calls = [],
    queue = [],
    posts = new Map();
  state.env = {
    SOCIAL_PROVIDER: 'zernio',
    ZERNIO_API_KEY: 'zernio-secret',
    ZERNIO_WEBHOOK_SECRET: 'webhook-secret',
    SOCIAL_MEDIA_SIGNING_KEY: 'signing-secret'.repeat(4),
    PUBLISH_QUEUE: { send: async (...args) => queue.push(args) },
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    state.db = null;
    state.env = {};
    await pg.close();
  });
  await pg.query(
    "INSERT INTO social_groups(id,owner_id,provider_id,provider) VALUES('z-owner','owner',$1,'zernio')",
    ['zernio:' + profile],
  );
  const account = {
    id: 'zernio:' + accountId,
    profileId: accountId,
    groupId: 'zernio:' + profile,
    provider: 'zernio',
    platform: 'instagram',
    name: 'Event account',
    connectionName: 'Event account',
    status: 'active',
    placementId: null,
  };
  await pg.query(
    "INSERT INTO social_accounts(id,owner_id,group_id,payload) VALUES($1,'owner',$2,$3)",
    [account.id, account.groupId, JSON.stringify(account)],
  );
  /** @type {(url: URL, init: RequestInit) => Response | null | Promise<Response | null>} */
  let handler = () => null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url),
      method = init.method ?? 'GET';
    assert.equal(url.origin, 'https://zernio.com');
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer zernio-secret',
    );
    calls.push({
      path: url.pathname,
      query: url.searchParams,
      method,
      body: init.body,
      headers: new Headers(init.headers),
    });
    const custom = await handler(url, init);
    if (custom) return custom;
    if (url.pathname === '/api/v1/accounts')
      return json({
        accounts: [
          {
            _id: accountId,
            platform: 'instagram',
            profileId: profile,
            isActive: true,
            displayName: 'Event account',
          },
          {
            _id: otherId,
            platform: 'instagram',
            profileId: 'f'.repeat(24),
            isActive: true,
          },
        ],
      });
    if (url.pathname === '/api/v1/posts' && method === 'POST') {
      const body = JSON.parse(init.body),
        id = (posts.size + 1).toString(16).padStart(24, '0');
      const post = {
        _id: id,
        content: body.content,
        status: 'published',
        platforms: body.platforms.map((p) => ({
          ...p,
          status: 'published',
          publishedAt: new Date().toISOString(),
          platformPostUrl: 'https://instagram.com/p/test',
        })),
      };
      posts.set(id, post);
      return json({ post }, 201);
    }
    if (url.pathname.startsWith('/api/v1/posts/') && method === 'GET') {
      const id = url.pathname.split('/').at(-1);
      return posts.has(id)
        ? json({ post: posts.get(id) })
        : json({ error: 'Not found' }, 404);
    }
    if (url.pathname === '/api/v1/analytics')
      return json({ platformAnalytics: [] });
    throw Error('Unexpected fixture request: ' + method + ' ' + url.pathname);
  };
  const design = {
    ...blankCampaign(),
    id: crypto.randomUUID(),
    revision: 1,
    name: 'Event',
    event: { ...blankCampaign().event, title: 'Event', venue: 'Library' },
  };
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) VALUES($1,'owner','Event',$2,1,now())",
    [design.id, JSON.stringify(design)],
  );
  await pg.query(
    'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES($1,$2,1,$3,now())',
    [crypto.randomUUID(), design.id, JSON.stringify(design)],
  );
  const media = {
    id: crypto.randomUUID(),
    name: 'Poster.jpg',
    kind: 'image',
    contentType: 'image/jpeg',
    bytes: 1000,
    width: 1080,
    height: 1350,
  };
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,bytes,state,lease_until) VALUES($1,'owner',1000,'ready',now())",
    [media.id],
  );
  state.env.FILES = {
    head: async (id) =>
      id === media.id
        ? {
            size: 1000,
            httpMetadata: { contentType: 'image/jpeg' },
            customMetadata: {
              ownerId: 'owner',
              socialMedia: JSON.stringify(media),
            },
          }
        : null,
  };
  const input = () => ({
    requestId: crypto.randomUUID(),
    designId: design.id,
    sourceRevision: 1,
    targets: [
      {
        id: account.id,
        accountId: account.id,
        format: 'post',
        caption: 'Event at Library.',
        captionBasis: eventFingerprint(design),
        media: [media],
        options: {},
      },
    ],
    schedules: [{ id: 'announcement', label: 'Announcement', at: null }],
  });
  return {
    db,
    pg,
    calls,
    queue,
    posts,
    account,
    input,
    handle: (fn) => {
      handler = fn;
    },
  };
}

test('Zernio accounts never adopt another profile and inbox account IDs are owner scoped', async (t) => {
  const f = await fixture(t);
  const listed = await asOwner(() => social.listSocialAccounts(true));
  assert.equal(listed.accounts.length, 1);
  assert.equal(listed.accounts[0].provider, 'zernio');
  await assert.rejects(
    runAsUser(team, () => inbox.inboxThread(accountId, 'conversation')),
    /not found/,
  );
  assert.equal(f.calls.length, 1);
});

test('Zernio concurrent consumers submit one immutable post and keep per-destination receipts', async (t) => {
  const f = await fixture(t);
  const input = f.input();
  const batch = await asOwner(() =>
    publishing.enqueuePublishing(input, 'https://irsal.test'),
  );
  const id = batch.deliveries[0].id;
  await Promise.all([
    publishing.processSocialDelivery(id),
    publishing.processSocialDelivery(id),
  ]);
  const writes = f.calls.filter(
    (c) => c.path === '/api/v1/posts' && c.method === 'POST',
  );
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(writes[0].body).publishNow, true);
  assert.equal(
    (await asOwner(() => publishing.readSocialBatch(batch.id))).deliveries[0]
      .status,
    'published',
  );
  assert.equal(
    (
      await asOwner(() =>
        publishing.enqueuePublishing(input, 'https://irsal.test'),
      )
    ).id,
    batch.id,
  );
});

test('Zernio schedules remain local and cancellation makes zero provider writes', async (t) => {
  const f = await fixture(t);
  const input = f.input();
  input.schedules[0].at = new Date(Date.now() + 3600000).toISOString();
  const batch = await asOwner(() =>
    publishing.enqueuePublishing(input, 'https://irsal.test'),
  );
  const id = batch.deliveries[0].id;
  assert.equal(batch.deliveries[0].status, 'scheduled');
  await publishing.processSocialDelivery(id);
  assert.equal(f.calls.filter((c) => c.method !== 'GET').length, 0);
  await asOwner(() =>
    publishing.actOnSocialDelivery(id, 'cancel', crypto.randomUUID()),
  );
  await publishing.processSocialDelivery(id);
  assert.equal(f.calls.filter((c) => c.method !== 'GET').length, 0);
  assert.equal(
    (await asOwner(() => publishing.readSocialBatch(batch.id))).deliveries[0]
      .status,
    'cancelled',
  );
});

test('a due local schedule publishes now and 207 with a failed target is not published', async (t) => {
  const f = await fixture(t);
  const input = f.input();
  input.schedules[0].at = new Date(Date.now() + 120000).toISOString();
  const batch = await asOwner(() =>
    publishing.enqueuePublishing(input, 'https://irsal.test'),
  );
  await f.pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second',scheduled_at=now()-interval '1 second' WHERE id=$1",
    [batch.deliveries[0].id],
  );
  f.handle((u, i) =>
    u.pathname === '/api/v1/posts' && i.method === 'POST'
      ? json(
          {
            post: {
              _id: postId,
              status: 'failed',
              platforms: [
                {
                  accountId,
                  platform: 'instagram',
                  status: 'failed',
                  errorMessage: 'Unsupported media',
                },
              ],
            },
          },
          207,
        )
      : null,
  );
  await publishing.processSocialDelivery(batch.deliveries[0].id);
  const receipt = (await asOwner(() => publishing.readSocialBatch(batch.id)))
    .deliveries[0];
  assert.equal(receipt.status, 'failed');
  assert.equal(receipt.permalink, null);
  assert.equal(
    JSON.parse(f.calls.find((c) => c.method === 'POST').body).publishNow,
    true,
  );
});

test('Zernio normalization refuses extra or wrong destinations', async (t) => {
  const f = await fixture(t);
  assert.throws(
    () =>
      normalizeZernioPost(
        {
          _id: postId,
          platforms: [
            { accountId: otherId, platform: 'instagram', status: 'published' },
          ],
        },
        f.account,
      ),
    /not confirmed/,
  );
  assert.throws(
    () =>
      normalizeZernioPost(
        {
          _id: postId,
          platforms: [
            { accountId, platform: 'instagram' },
            { accountId: otherId, platform: 'instagram' },
          ],
        },
        f.account,
      ),
    /not confirmed/,
  );
});

test('inbox operation concurrent replay sends once and changed content cannot reuse its request', async (t) => {
  const f = await fixture(t);
  f.handle((u, i) =>
    u.pathname === '/api/v1/inbox/conversations/thread/messages' &&
    i.method === 'POST'
      ? json({ success: true, messageId: 'sent-1' })
      : null,
  );
  const input = {
    requestId: crypto.randomUUID(),
    accountId,
    resourceId: 'thread',
    kind: 'inbox.message',
    path: 'inbox/conversations/thread/messages',
    body: { accountId, message: 'Event details' },
  };
  const results = await Promise.all([
    asOwner(() => executeSocialOperation(input)),
    asOwner(() => executeSocialOperation(input)),
  ]);
  assert.ok(results.some((r) => r.status === 'accepted'));
  assert.equal(f.calls.length, 1);
  assert.equal(
    (await asOwner(() => executeSocialOperation(input))).status,
    'accepted',
  );
  assert.equal(f.calls.length, 1);
  await assert.rejects(
    asOwner(() =>
      executeSocialOperation({
        ...input,
        body: { accountId, message: 'Changed' },
      }),
    ),
    /different content/,
  );
});

test('inbox timeout remains unconfirmed and neither same-key replay nor other-owner reads resend it', async (t) => {
  const f = await fixture(t);
  f.handle(() => {
    throw Error('connection closed');
  });
  const input = {
    requestId: crypto.randomUUID(),
    accountId,
    resourceId: 'thread',
    kind: 'inbox.message',
    path: 'inbox/conversations/thread/messages',
    body: { accountId, message: 'One message' },
  };
  assert.equal(
    (await asOwner(() => executeSocialOperation(input))).status,
    'unconfirmed',
  );
  assert.equal(
    (await asOwner(() => executeSocialOperation(input))).status,
    'unconfirmed',
  );
  assert.equal(f.calls.length, 1);
  await assert.rejects(
    runAsUser(team, () => inbox.inboxThread(accountId, 'thread')),
    /not found/,
  );
});

test('sandbox conversation discovery filters both shared account and activated recipient', async (t) => {
  const f = await fixture(t);
  state.env.ZERNIO_SANDBOX_OWNER_ID = 'owner';
  const shared = 'e'.repeat(24);
  f.handle((u) => {
    if (u.pathname === '/api/v1/phone-numbers')
      return json({ sandbox: { isSandbox: true, accountId: shared } });
    if (u.pathname === '/api/v1/whatsapp/sandbox/sessions')
      return json({
        sessions: [
          {
            status: 'active',
            phoneE164: '15550001234',
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
          },
        ],
      });
    if (u.pathname === '/api/v1/inbox/conversations') {
      assert.equal(u.searchParams.has('accountId'), false);
      return json({
        data: [
          {
            id: 'mine',
            accountId: shared,
            platform: 'whatsapp',
            participantId: '15550001234',
          },
          {
            id: 'other',
            accountId: shared,
            platform: 'whatsapp',
            participantId: '15550009999',
          },
          {
            id: 'wrong',
            accountId,
            platform: 'whatsapp',
            participantId: '15550001234',
          },
        ],
      });
    }
    return null;
  });
  const result = await asOwner(() => inbox.listInbox(shared));
  assert.deepEqual(
    result.conversations.map((c) => c.id),
    ['mine'],
  );
  assert.equal(JSON.stringify(result.accounts).includes('15550001234'), false);
});

test('reply window rejects expired WhatsApp sends before a write and deleted messages hide original contents', async (t) => {
  const f = await fixture(t);
  f.handle((u) => {
    if (u.pathname === '/api/v1/accounts')
      return json({
        accounts: [
          {
            _id: accountId,
            profileId: profile,
            platform: 'whatsapp',
            isActive: true,
          },
        ],
      });
    if (u.pathname === '/api/v1/inbox/conversations/thread')
      return json({
        data: {
          id: 'thread',
          accountId,
          platform: 'whatsapp',
          participantId: '15550001234',
        },
      });
    if (u.pathname === '/api/v1/inbox/conversations/thread/messages')
      return json({
        messages: [
          {
            id: 'old',
            direction: 'incoming',
            createdAt: new Date(Date.now() - 25 * 3600000).toISOString(),
            message: 'removed original',
            isDeleted: true,
            attachments: [{ url: 'https://example.test/private.jpg' }],
          },
        ],
      });
    return null;
  });
  const thread = await asOwner(() => inbox.inboxThread(accountId, 'thread'));
  assert.equal(thread.canReply, false);
  assert.equal(thread.messages[0].text, 'Message removed');
  assert.deepEqual(thread.messages[0].attachments, []);
  await assert.rejects(
    asOwner(() =>
      inbox.sendInboxMessage({
        requestId: crypto.randomUUID(),
        accountId,
        conversationId: 'thread',
        message: 'No send',
      }),
    ),
    /reply window/,
  );
  assert.equal(f.calls.filter((c) => c.method !== 'GET').length, 0);
});

test('Zernio webhook verifies exact body and records each signed event once', async (t) => {
  const f = await fixture(t);
  const batch = await asOwner(() =>
    publishing.enqueuePublishing(f.input(), 'https://irsal.test'),
  );
  await publishing.processSocialDelivery(batch.deliveries[0].id);
  await f.pg.query(
    "UPDATE social_deliveries SET provider_post_id=$1,next_attempt_at=now()+interval '1 hour',stats_synced_at=now() WHERE id=$2",
    [postId, batch.deliveries[0].id],
  );

  const raw = JSON.stringify({
    id: 'event-1',
    event: 'post.published',
    post: { id: postId },
  });
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('webhook-secret'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)),
  );
  const signature = Array.from(bytes, (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  assert.equal(
    await verifyZernioWebhook(raw, signature, 'webhook-secret'),
    true,
  );
  assert.equal(
    await verifyZernioWebhook(raw + ' ', signature, 'webhook-secret'),
    false,
  );
  for (let i = 0; i < 2; i++)
    await receivePostproxyWebhook(
      new Request('https://irsal.test/api/social/webhook', {
        method: 'POST',
        body: raw,
        headers: {
          'x-zernio-signature': signature,
          'x-zernio-event-id': 'event-1',
        },
      }),
    );
  assert.equal(
    (await f.pg.query('SELECT * FROM social_webhook_events')).rows.length,
    1,
  );
  const hinted = (
    await f.pg.query(
      'SELECT next_attempt_at,stats_synced_at FROM social_deliveries WHERE id=$1',
      [batch.deliveries[0].id],
    )
  ).rows[0];
  assert.equal(hinted.stats_synced_at, null);
  assert.ok(new Date(hinted.next_attempt_at).getTime() <= Date.now());
});

test('message media grants bind owner, exact operation and asset, and revoke on failure', async (t) => {
  const f = await fixture(t);
  const { signedInboxMediaUrl, serveSocialMedia } =
    await import('../lib/social-media.ts');
  const media = f.input().targets[0].media[0],
    requestId = crypto.randomUUID();
  const url = await asOwner(() =>
    signedInboxMediaUrl(
      'https://irsal.test',
      requestId,
      media.id,
      Math.floor(Date.now() / 1000) + 3600,
    ),
  );
  await assert.rejects(
    serveSocialMedia(new Request(url, { method: 'HEAD' }), media.id),
    /not found/,
  );
  f.handle(() => json({ success: true, messageId: 'media-message' }));
  await asOwner(() =>
    executeSocialOperation({
      requestId,
      accountId,
      resourceId: 'thread',
      kind: 'inbox.message',
      path: 'inbox/conversations/thread/messages',
      body: { accountId, message: 'Poster' },
      media,
    }),
  );
  assert.equal(
    (await serveSocialMedia(new Request(url, { method: 'HEAD' }), media.id))
      .status,
    200,
  );
  const forged = new URL(url);
  forged.searchParams.set('owner', 'team');
  await assert.rejects(
    serveSocialMedia(new Request(forged, { method: 'HEAD' }), media.id),
    /not found/,
  );
  await f.pg.query(
    "UPDATE social_operations SET status='failed' WHERE request_id=$1",
    [requestId],
  );
  await assert.rejects(
    serveSocialMedia(new Request(url, { method: 'HEAD' }), media.id),
    /not found/,
  );
});

test('comment action grants reject forgery, expiration and a different owner', async (t) => {
  await fixture(t);
  const { signCommentGrant, verifyCommentGrant } =
    await import('../lib/social-comment-token.ts');
  const grant = {
    owner: 'owner',
    delivery: crypto.randomUUID(),
    post: postId,
    account: accountId,
    id: 'comment',
    expires: Date.now() + 60000,
    reply: true,
    remove: false,
    hide: false,
    like: true,
  };
  const signed = await signCommentGrant(grant);
  assert.deepEqual(await verifyCommentGrant(signed), grant);
  const [payload, signature] = signed.split('.');
  const forged =
    btoa(JSON.stringify({ ...grant, remove: true })) + '.' + signature;
  await assert.rejects(verifyCommentGrant(forged), /Invalid/);
  await assert.rejects(
    verifyCommentGrant(
      await signCommentGrant({ ...grant, expires: Date.now() - 1 }),
    ),
    /Refresh/,
  );
  await assert.rejects(
    runAsUser(team, () =>
      publishing.actOnSocialComment(grant.delivery, {
        requestId: crypto.randomUUID(),
        token: signed,
        action: 'reply',
        message: 'Reply',
      }),
    ),
  );
  assert.ok(payload);
});

test('audience resources cannot be adopted from another account or read by another owner', async (t) => {
  const f = await fixture(t);
  const { listAudience, audienceDetail } =
    await import('../lib/social-audience.ts');
  f.handle((u) =>
    u.pathname === '/api/v1/broadcasts'
      ? json({
          broadcasts: [
            { id: 'mine', accountId, name: 'My event', status: 'draft' },
            {
              id: 'other',
              accountId: otherId,
              name: 'Other event',
              status: 'draft',
            },
          ],
          pagination: { hasMore: false },
        })
      : null,
  );
  assert.deepEqual(
    (await asOwner(() => listAudience('broadcasts', f.account.id))).items.map(
      (i) => i.id,
    ),
    ['mine'],
  );
  const before = f.calls.length;
  await assert.rejects(
    runAsUser(team, () => audienceDetail('broadcasts', 'mine', f.account.id)),
    /not found/,
  );
  await assert.rejects(
    asOwner(() => audienceDetail('broadcasts', 'other', f.account.id)),
    /workspace/,
  );
  assert.equal(f.calls.length, before);
});

test('simultaneous independent batches on the same account keep their captions and receipts separate', async (t) => {
  const f = await fixture(t);
  const first = f.input(),
    second = f.input();
  first.targets[0].caption = 'First event at Library.';
  second.targets[0].caption = 'Second event at Library.';
  const batches = await Promise.all([
    asOwner(() => publishing.enqueuePublishing(first, 'https://irsal.test')),
    asOwner(() => publishing.enqueuePublishing(second, 'https://irsal.test')),
  ]);
  assert.notEqual(batches[0].id, batches[1].id);
  await Promise.all(
    batches.flatMap((b) => [
      publishing.processSocialDelivery(b.deliveries[0].id),
      publishing.processSocialDelivery(b.deliveries[0].id),
    ]),
  );
  const writes = f.calls.filter(
    (c) => c.path === '/api/v1/posts' && c.method === 'POST',
  );
  assert.equal(writes.length, 2);
  assert.deepEqual(
    writes
      .map((c) => JSON.parse(c.body).content)
      .sort((a, b) => a.localeCompare(b)),
    ['First event at Library.', 'Second event at Library.'],
  );
  assert.equal(
    new Set(writes.map((c) => c.headers.get('Idempotency-Key'))).size,
    2,
  );
  for (const [i, b] of batches.entries()) {
    const read = await asOwner(() => publishing.readSocialBatch(b.id));
    assert.equal(read.deliveries[0].status, 'published');
    assert.equal(
      read.deliveries[0].caption,
      [first, second][i].targets[0].caption,
    );
  }
});

async function messagingFixture(t) {
  const f = await fixture(t);
  f.account.platform = 'whatsapp';
  await f.pg.query('UPDATE social_accounts SET payload=$1 WHERE id=$2', [
    JSON.stringify(f.account),
    f.account.id,
  ]);
  const thread = 'whatsapp-conversation',
    messageId = 'wamid.HBgTEST-123=';
  let deliveryStatus = 'sent',
    sendMode = 'success',
    incomingAt = new Date().toISOString(),
    foreignThread = false;
  const messageWrites = [];
  f.handle((url, init) => {
    if (url.pathname === '/api/v1/inbox/conversations')
      return json({
        data: [
          {
            id: thread,
            accountId,
            platform: 'whatsapp',
            participantName: 'Event group',
          },
          {
            id: 'foreign',
            accountId: otherId,
            platform: 'whatsapp',
            participantName: 'Foreign',
          },
        ],
        pagination: { hasMore: false },
      });
    if (url.pathname === `/api/v1/inbox/conversations/${thread}`)
      return json({
        data: {
          id: thread,
          accountId: foreignThread ? otherId : accountId,
          platform: 'whatsapp',
        },
      });
    if (url.pathname === `/api/v1/inbox/conversations/${thread}/messages`) {
      if (init.method === 'POST') {
        messageWrites.push({
          body: JSON.parse(init.body),
          key: new Headers(init.headers).get('Idempotency-Key'),
        });
        if (sendMode === 'timeout') throw Error('Simulated lost response');
        if (sendMode === '408')
          return json({ error: 'Request timed out' }, 408);
        return json({
          success: true,
          data: { messageId, conversationId: thread },
        });
      }
      return json({
        messages: [
          {
            id: 'incoming',
            accountId,
            conversationId: thread,
            platform: 'whatsapp',
            direction: 'incoming',
            createdAt: incomingAt,
          },
          {
            id: messageId,
            accountId,
            conversationId: thread,
            platform: 'whatsapp',
            direction: 'outgoing',
            deliveryStatus,
            deliveryError:
              deliveryStatus === 'failed'
                ? { message: 'Delivery failed' }
                : null,
          },
        ],
        pagination: { hasMore: false },
      });
    }
    return null;
  });
  const input = () => {
    const request = f.input();
    request.targets[0].options = {
      postType: 'message',
      conversationId: thread,
      recipientName: 'Event group',
    };
    return request;
  };
  return {
    ...f,
    input,
    thread,
    messageId,
    messageWrites,
    status: (value) => (deliveryStatus = value),
    mode: (value) => (sendMode = value),
    incoming: (value) => (incomingAt = value),
    foreign: () => (foreignThread = true),
  };
}

test('Share WhatsApp contact/group choices are owner scoped and require the exact open conversation', async (t) => {
  const f = await messagingFixture(t);
  const { shareRecipients } = await import('../lib/zernio-whatsapp-share.ts');
  assert.deepEqual(
    (await asOwner(() => shareRecipients(f.account.id))).choices,
    [{ id: f.thread, name: 'Event group' }],
  );
  await assert.rejects(
    runAsUser(team, () => shareRecipients(f.account.id)),
    /not found/,
  );
  f.foreign();
  await assert.rejects(
    asOwner(() =>
      publishing.enqueuePublishing(f.input(), 'https://irsal.test'),
    ),
    /not found/,
  );
  assert.equal(f.messageWrites.length, 0);
});

test('Share WhatsApp persists one immutable message receipt; acceptance is not delivery and replay never resends', async (t) => {
  const f = await messagingFixture(t),
    input = f.input();
  const batch = await asOwner(() =>
    publishing.enqueuePublishing(input, 'https://irsal.test'),
  );
  const id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  let receipt = await asOwner(() => publishing.readSocialDelivery(id));
  assert.equal(receipt.status, 'publishing');
  assert.equal(receipt.canRetry, false);
  assert.equal(receipt.canDelete, false);
  assert.equal(f.messageWrites.length, 1);
  assert.equal(f.messageWrites[0].body.accountId, accountId);
  assert.equal(f.messageWrites[0].body.message, input.targets[0].caption);
  assert.equal(f.messageWrites[0].body.attachmentType, 'image');
  assert.match(f.messageWrites[0].body.attachmentUrl, /token=/);
  const replay = await asOwner(() =>
    publishing.enqueuePublishing(input, 'https://irsal.test'),
  );
  assert.equal(replay.id, batch.id);
  assert.equal(f.messageWrites.length, 1);
  f.status('delivered');
  await f.pg.query(
    'UPDATE social_deliveries SET next_attempt_at=now() WHERE id=$1',
    [id],
  );
  await publishing.processSocialDelivery(id);
  receipt = await asOwner(() => publishing.readSocialDelivery(id));
  assert.equal(receipt.status, 'published');
  assert.equal(
    f.calls.some((c) => c.path === '/api/v1/posts' && c.method === 'POST'),
    false,
  );
  assert.equal(
    f.calls.some((c) => c.path.startsWith('/api/v1/analytics')),
    false,
  );
});

test('Share WhatsApp ambiguous network outcome never replays a message or permits failed-only retry', async (t) => {
  const f = await messagingFixture(t);
  f.mode('timeout');
  const batch = await asOwner(() =>
      publishing.enqueuePublishing(f.input(), 'https://irsal.test'),
    ),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(id))).status,
    'unconfirmed',
  );
  await publishing.processSocialDelivery(id);
  await f.pg.query(
    "UPDATE social_deliveries SET first_attempt_at=now()-interval '24 hours',next_attempt_at=now() WHERE id=$1",
    [id],
  );
  await publishing.processSocialDelivery(id);
  assert.equal(f.messageWrites.length, 1);
  await assert.rejects(
    asOwner(() =>
      publishing.actOnSocialDelivery(id, 'retry', crypto.randomUUID()),
    ),
    /Only confirmed failed/,
  );
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(id))).canRetry,
    false,
  );
});

test('Share WhatsApp HTTP timeout stays ambiguous instead of becoming a retryable failure', async (t) => {
  const f = await messagingFixture(t);
  f.mode('408');
  const batch = await asOwner(() =>
      publishing.enqueuePublishing(f.input(), 'https://irsal.test'),
    ),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  await f.pg.query(
    'UPDATE social_deliveries SET next_attempt_at=now() WHERE id=$1',
    [id],
  );
  await publishing.processSocialDelivery(id);
  const receipt = await asOwner(() => publishing.readSocialDelivery(id));
  assert.equal(receipt.status, 'unconfirmed');
  assert.equal(receipt.canRetry, false);
  assert.equal(f.messageWrites.length, 1);
});

test('Share WhatsApp retry rechecks a confirmed failure and sends only that failed message with a fresh key', async (t) => {
  const f = await messagingFixture(t),
    batch = await asOwner(() =>
      publishing.enqueuePublishing(f.input(), 'https://irsal.test'),
    ),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  f.status('failed');
  await f.pg.query(
    'UPDATE social_deliveries SET next_attempt_at=now() WHERE id=$1',
    [id],
  );
  await publishing.processSocialDelivery(id);
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(id))).canRetry,
    true,
  );
  const retry = crypto.randomUUID();
  await asOwner(() => publishing.actOnSocialDelivery(id, 'retry', retry));
  await asOwner(() => publishing.actOnSocialDelivery(id, 'retry', retry));
  f.status('sent');
  await publishing.processSocialDelivery(id);
  assert.equal(f.messageWrites.length, 2);
  assert.notEqual(f.messageWrites[0].key, f.messageWrites[1].key);
  assert.equal(
    f.messageWrites[1].body.message,
    f.messageWrites[0].body.message,
  );
  assert.equal(
    f.calls.some((c) => /posts\/.*\/retry/.test(c.path)),
    false,
  );
});

test('Share WhatsApp schedules stay local, validate their window and fail safely if the due-time window closes', async (t) => {
  const f = await messagingFixture(t),
    input = f.input();
  input.schedules[0].at = new Date(Date.now() + 3600_000).toISOString();
  const batch = await asOwner(() =>
      publishing.enqueuePublishing(input, 'https://irsal.test'),
    ),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  assert.equal(f.messageWrites.length, 0);
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(id))).status,
    'scheduled',
  );
  f.incoming(new Date(Date.now() - 25 * 3600_000).toISOString());
  await f.pg.query(
    "UPDATE social_deliveries SET scheduled_at=now()-interval '1 second',next_attempt_at=now() WHERE id=$1",
    [id],
  );
  await publishing.processSocialDelivery(id);
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(id))).status,
    'failed',
  );
  assert.equal(f.messageWrites.length, 0);
  await assert.rejects(
    asOwner(() =>
      publishing.enqueuePublishing(f.input(), 'https://irsal.test'),
    ),
    /24-hour/,
  );
});

test('TikTok photo payload uses nested settings and publishable music IDs; Instagram tags are per-image', async (t) => {
  const f = await fixture(t),
    { zernioPostRequest } = await import('../lib/zernio-publishing.ts');
  const target = f.input().targets[0];
  target.options = {
    postType: 'carousel',
    privacy: 'PUBLIC_TO_EVERYONE',
    allowComment: false,
    commercialContentType: 'none',
    expressConsentGiven: true,
    contentPreviewConfirmed: true,
    musicSoundId: '7212345678901234567',
    title: 'Library gathering',
  };
  const payload = zernioPostRequest(
    target,
    { ...f.account, platform: 'tiktok' },
    ['https://irsal.test/media.jpg'],
    null,
  );
  const settings = payload.platforms[0].platformSpecificData.tiktokSettings;
  assert.equal(payload.content, 'Library gathering');
  assert.equal(settings.mediaType, 'photo');
  assert.equal(settings.description, target.caption);
  assert.equal(settings.allowComment, false);
  assert.deepEqual(settings.musicSoundInfo, {
    musicSoundId: '7212345678901234567',
  });
  assert.equal(settings.autoAddMusic, false);
  assert.equal(settings.musicSoundStart, undefined);
  assert.equal(settings.locationId, undefined);
  const tags = [{ username: 'guest', x: 0.25, y: 0.75, mediaIndex: 0 }];
  target.options = {
    postType: 'post',
    collaborators: ['host'],
    userTags: tags,
  };
  const ig = zernioPostRequest(
    target,
    f.account,
    ['https://irsal.test/media.jpg'],
    null,
  );
  assert.deepEqual(ig.platforms[0].platformSpecificData.userTags, tags);
  assert.deepEqual(ig.platforms[0].platformSpecificData.collaborators, [
    'host',
  ]);
  const slack = zernioPostRequest(
    { ...target, options: {} },
    { ...f.account, platform: 'slack' },
    ['https://irsal.test/media.jpg'],
    null,
  );
  assert.equal(slack.platforms[0].platformSpecificData.channelId, undefined);
});

test('TikTok library and favorites use owned connections and exclude non-publishable commercial IDs', async (t) => {
  const f = await fixture(t);
  f.account.platform = 'tiktok';
  await f.pg.query('UPDATE social_accounts SET payload=$1 WHERE id=$2', [
    JSON.stringify(f.account),
    f.account.id,
  ]);
  const audio = await import('../lib/zernio-audio.ts');
  const { validateZernioDestination } =
    await import('../lib/zernio-destinations.ts');
  f.handle((url) =>
    url.pathname.endsWith('/commercial-music')
      ? json({
          tracks: [
            {
              id: '721',
              commercialMusicId: '701',
              name: 'Track',
              artist: 'Artist',
              durationSec: 30,
              previewUrl: 'https://p16.tiktokcdn.com/track.mp3',
              clip: {
                id: '731',
                durationSec: 15,
                previewUrl: 'https://p16.tiktokcdn.com/clip.mp3',
              },
            },
          ],
        })
      : null,
  );
  const library = await asOwner(() => audio.readShareAudio(f.account.id));
  assert.equal(library.tracks[0].id, '721');
  assert.equal(library.tracks[0].excerpt.id, '731');
  assert.equal(library.tracks[0].commercialMusicId, undefined);
  await asOwner(() => audio.favoriteShareAudio(f.account.id, '731', true));
  assert.deepEqual(
    (await asOwner(() => audio.readShareAudio(f.account.id))).favorites,
    ['731'],
  );
  await assert.rejects(
    runAsUser(team, () => audio.readShareAudio(f.account.id)),
    /not found/,
  );
  await assert.rejects(
    asOwner(() => audio.favoriteShareAudio(f.account.id, '701', true)),
    /available/,
  );
  const target = f.input().targets[0];
  target.options = { musicSoundId: '701' };
  await assert.rejects(
    asOwner(() => validateZernioDestination(target, f.account)),
    /no longer/,
  );
  assert.equal(f.calls.filter((c) => c.method === 'POST').length, 0);
  await asOwner(() => audio.favoriteShareAudio(f.account.id, '731', false));
  assert.deepEqual(
    (await asOwner(() => audio.readShareAudio(f.account.id))).favorites,
    [],
  );
});

test('TikTok library hides explicit eligibility limits but surfaces outages and rejects unsafe preview hosts', async (t) => {
  const f = await fixture(t);
  f.account.platform = 'tiktok';
  await f.pg.query('UPDATE social_accounts SET payload=$1 WHERE id=$2', [
    JSON.stringify(f.account),
    f.account.id,
  ]);
  const audio = await import('../lib/zernio-audio.ts');
  f.handle((u) =>
    u.pathname.endsWith('/commercial-music')
      ? json({ error: 'Requires a TikTok Business app connection' }, 400)
      : null,
  );
  assert.equal(
    (await asOwner(() => audio.readShareAudio(f.account.id))).supported,
    false,
  );
  f.handle((u) =>
    u.pathname.endsWith('/commercial-music')
      ? json({ error: 'Service unavailable' }, 503)
      : null,
  );
  await assert.rejects(
    asOwner(() => audio.readShareAudio(f.account.id)),
    /unavailable/,
  );
  f.handle((u) =>
    u.pathname.endsWith('/commercial-music')
      ? json({
          tracks: [{ id: '721', previewUrl: 'https://localhost/private' }],
        })
      : null,
  );
  await assert.rejects(
    asOwner(() => audio.previewShareAudio(f.account.id, '721')),
    /host/,
  );
  assert.ok(f.calls.every((c) => c.path.startsWith('/api/v1/')));
});

test('native Share preflight validates the exact source without creating receipts, queues or provider writes', async (t) => {
  const f = await fixture(t),
    input = f.input();
  const result = await asOwner(() => publishing.reviewPublishing(input));
  assert.equal(result.valid, true);
  assert.equal(result.destinations[0].name, 'Event account');
  assert.equal(
    (await f.pg.query('SELECT count(*)::int AS n FROM social_batches')).rows[0]
      .n,
    0,
  );
  assert.equal(
    (await f.pg.query('SELECT count(*)::int AS n FROM social_deliveries'))
      .rows[0].n,
    0,
  );
  assert.equal(f.queue.length, 0);
  assert.equal(
    f.calls.some((c) => c.method !== 'GET'),
    false,
  );
  input.targets[0].captionBasis = 'obsolete';
  await assert.rejects(
    asOwner(() => publishing.reviewPublishing(input)),
    /latest event/,
  );
  assert.equal(f.queue.length, 0);
});

test('TikTok native preflight requires actual creator privacy, disclosures and photo interaction availability', async (t) => {
  const f = await fixture(t);
  f.account.platform = 'tiktok';
  await f.pg.query('UPDATE social_accounts SET payload=$1 WHERE id=$2', [
    JSON.stringify(f.account),
    f.account.id,
  ]);
  const { validateZernioDestination } =
    await import('../lib/zernio-destinations.ts');
  f.handle((u) =>
    u.pathname.endsWith('/creator-info')
      ? json({
          creator: { canPostMore: true },
          privacyLevels: [{ value: 'PUBLIC_TO_EVERYONE', label: 'Public' }],
          commercialContentTypes: [
            { value: 'none', label: 'No commercial content' },
          ],
          postingLimits: {
            interactionSettings: {
              allow_comment: { enabled: false },
              allow_duet: null,
              allow_stitch: null,
            },
          },
        })
      : null,
  );
  const target = f.input().targets[0];
  target.options = {
    privacy: 'PUBLIC_TO_EVERYONE',
    commercialContentType: 'none',
    allowComment: false,
  };
  await asOwner(() => validateZernioDestination(target, f.account));
  target.options.allowComment = true;
  await assert.rejects(
    asOwner(() => validateZernioDestination(target, f.account)),
    /does not allow/,
  );
  target.options.allowComment = false;
  target.options.commercialContentType = 'brand_content';
  await assert.rejects(
    asOwner(() => validateZernioDestination(target, f.account)),
    /disclosure/,
  );
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});
