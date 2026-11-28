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
const contract = await import('../lib/social-contract.ts');
const publishing = await import('../lib/social-publishing.ts');
const social = await import('../lib/social.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const { blankCampaign } = await import('../lib/document.ts');
const { eventFingerprint } = await import('../lib/event-content.ts');
const { socialAltText, socialOptionsWithAltText } =
  await import('../lib/social-draft.ts');
const {
  canonicalJson,
  providerDeliveryState,
  preserveDeliveryState,
  latestMetrics,
  metricTotal,
  analyticsCsv,
  csvCell,
  socialComments,
  mergeSocialDeliveries,
} = await import('../lib/social-state.ts');
const { sha256, signedMediaUrl, serveSocialMedia } =
  await import('../lib/social-media.ts');
const { inspectSocialMedia, parseByteRange, socialImageFrame, fitSocialImage } =
  await import('../lib/social-media-format.ts');
const { verifyPostproxyWebhook, receivePostproxyWebhook } =
  await import('../lib/social-webhook.ts');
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
function requestUrl(input) {
  return typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
}
const originalFetch = globalThis.fetch;

test('poster alt text starts with concise known event facts', () => {
  const campaign = blankCampaign('Fall   Gathering');
  campaign.event = {
    ...campaign.event,
    title: 'Fall   Gathering!',
    organizer: 'Campus Community.',
    date: 'October 10, 2026',
    time: '6:30 PM',
    venue: 'Central Library',
    description: 'A poster with details that should not be treated as artwork.',
  };
  assert.equal(
    socialAltText(campaign),
    'Event poster for Fall Gathering. October 10, 2026, 6:30 PM, Central Library. Organized by Campus Community.',
  );
});

test('poster alt text omits unknown facts instead of inventing visual details', () => {
  const campaign = blankCampaign('Reading Night');
  campaign.event = {
    ...campaign.event,
    title: 'Reading Night',
    organizer: '',
    date: '',
    time: '',
    venue: '',
  };
  assert.equal(socialAltText(campaign), 'Event poster for Reading Night.');
  assert.doesNotMatch(socialAltText(campaign), /image|colour|photo|person/i);
});

test('automatic alt text fills legacy drafts but preserves edits and intentional clears', () => {
  const campaign = blankCampaign('Reading Night');
  assert.equal(
    socialOptionsWithAltText(campaign, {}).altText,
    'Event poster for Reading Night.',
  );
  assert.equal(
    socialOptionsWithAltText(campaign, { altText: 'My description' }).altText,
    'My description',
  );
  assert.equal(socialOptionsWithAltText(campaign, { altText: '' }).altText, '');
});

async function fixture(t, platforms = ['instagram']) {
  const { db, pg } = await testDatabase();
  state.db = db;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    await pg.close();
  });
  const objects = new Map(),
    queued = [],
    queueOptions = [],
    requests = [],
    posts = new Map(),
    replay = new Map(),
    comments = new Map();
  state.env = {
    POSTPROXY_API_KEY: 't_test',
    POSTPROXY_ENVIRONMENT: 'sandbox',
    SOCIAL_MEDIA_SIGNING_KEY: 'test-media-key-'.repeat(4),
    POSTPROXY_WEBHOOK_SECRET: 'webhook-test-secret',
    PUBLISH_QUEUE: {
      send: async (message, options) => {
        queued.push(message);
        queueOptions.push(options);
      },
    },
    FILES: {
      head: async (id) => objects.get(id) ?? null,
      get: async (id, options) => {
        const saved = objects.get(id);
        return saved
          ? {
              ...saved,
              body: new Uint8Array(options?.range?.length ?? saved.size),
            }
          : null;
      },
    },
  };
  const design = {
    ...blankCampaign(),
    id: crypto.randomUUID(),
    revision: 1,
    name: 'Community book night',
    event: {
      ...blankCampaign().event,
      title: 'Community book night',
      date: 'October 10, 2026',
      venue: 'Central Library',
    },
  };
  const payload = JSON.stringify(design);
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) VALUES($1,'owner',$2,$3,1,$4)",
    [design.id, design.name, payload, new Date().toISOString()],
  );
  await pg.query(
    'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES($1,$2,1,$3,$4)',
    [crypto.randomUUID(), design.id, payload, new Date().toISOString()],
  );
  await pg.query(
    "INSERT INTO social_groups(id,owner_id,provider_id) VALUES('group-owner','owner','group1'),('group-team','team','group2')",
  );
  const accounts = platforms.map((platform, i) => ({
    id: 'profile' + i,
    profileId: 'profile' + i,
    groupId: 'group1',
    platform,
    name: platform + ' account',
    connectionName: platform + ' account',
    status: 'active',
    placementId: platform === 'facebook' ? 'page1' : null,
  }));
  for (const a of accounts)
    await pg.query(
      "INSERT INTO social_accounts(id,owner_id,group_id,payload) VALUES($1,'owner','group1',$2)",
      [a.id, JSON.stringify(a)],
    );
  const media = contract.socialMediaSchema.parse({
    id: crypto.randomUUID(),
    name: 'Poster.jpg',
    kind: 'image',
    contentType: 'image/jpeg',
    bytes: 1000,
    width: 1080,
    height: 1350,
  });
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,bytes,state,lease_until) VALUES($1,'owner',1000,'ready',now())",
    [media.id],
  );
  objects.set(media.id, {
    size: 1000,
    httpMetadata: { contentType: 'image/jpeg' },
    customMetadata: { ownerId: 'owner', socialMedia: JSON.stringify(media) },
  });
  function input(requestId = crypto.randomUUID()) {
    return {
      requestId,
      designId: design.id,
      sourceRevision: 1,
      targets: accounts.map((a) => ({
        id: a.id,
        accountId: a.id,
        format: 'post',
        caption: 'Community book night. October 10 at Central Library.',
        captionBasis: eventFingerprint(design),
        media: [media],
        options: {},
      })),
      schedules: [{ id: 'announcement', label: 'Announcement', at: null }],
    };
  }
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(requestUrl(url));
    assert.equal(parsed.origin, 'https://api.postproxy.dev');
    requests.push({ url: requestUrl(url), ...init });
    if (init.method === 'POST' && parsed.pathname === '/api/posts') {
      const key = new Headers(init.headers).get('Idempotency-Key'),
        body = JSON.parse(init.body);
      assert.equal(body.profile_group_id, 'group1');
      assert.deepEqual(body.profiles.length, 1);
      if (replay.has(key)) {
        assert.equal(replay.get(key).request, init.body);
        return Response.json(replay.get(key).post, { status: 201 });
      }
      const profile = accounts.find((a) => a.profileId === body.profiles[0]);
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
            profile_id: profile.profileId,
            platform: contract.providerPlatform(profile.platform),
            status: 'pending',
            permalink: null,
          },
        ],
      };
      posts.set(post.id, post);
      replay.set(key, { request: init.body, post });
      return Response.json(post, { status: 201 });
    }
    if (parsed.pathname === '/api/posts/stats') {
      const id = parsed.searchParams.get('post_ids'),
        post = posts.get(id);
      return Response.json({
        data: {
          [id]: {
            platforms: [
              {
                profile_id: post.platforms[0].profile_id,
                platform: post.platforms[0].platform,
                records: [
                  {
                    recorded_at: new Date(Date.now() - 3600000).toISOString(),
                    stats: { impressions: 40, likes: 3 },
                    raw_stats: { views: 40 },
                  },
                  {
                    recorded_at: new Date(Date.now() - 1000).toISOString(),
                    stats: { impressions: 80, likes: 5 },
                    raw_stats: { views: 80 },
                  },
                ],
              },
            ],
          },
        },
      });
    }
    const deletion = parsed.pathname.match(
      /^\/api\/posts\/([^/]+)\/delete_on_platform$/,
    );
    if (deletion && init.method === 'POST') {
      const body = JSON.parse(init.body),
        post = posts.get(deletion[1]);
      assert.equal(body.profile_group_id, 'group1');
      const target = post.platforms.find(
        (p) => p.profile_id === body.profile_id,
      );
      assert.ok(target);
      target.status = 'pending_deletion';
      return Response.json({
        success: true,
        deleting: [{ post_profile_id: 'pp1', platform: target.platform }],
      });
    }
    const commentMatch = parsed.pathname.match(
      /^\/api\/posts\/([^/]+)\/comments$/,
    );
    if (commentMatch) {
      assert.equal(parsed.searchParams.get('profile_group_id'), 'group1');
      assert.equal(
        parsed.searchParams.get('profile_id'),
        posts.get(commentMatch[1]).platforms[0].profile_id,
      );
      const all = comments.get(commentMatch[1]) ?? [],
        page = Number(parsed.searchParams.get('page')),
        perPage = Number(parsed.searchParams.get('per_page'));
      return Response.json({
        data: all.slice((page - 1) * perPage, page * perPage),
        page,
        per_page: perPage,
        total: all.length,
      });
    }
    const id = parsed.pathname.split('/').at(-1);
    if (parsed.pathname.startsWith('/api/posts/')) {
      assert.equal(parsed.searchParams.get('profile_group_id'), 'group1');
      if (init.method === 'DELETE') {
        posts.delete(id);
        return new Response(null, { status: 204 });
      }
      return posts.has(id)
        ? Response.json(posts.get(id))
        : Response.json({ error: 'Not found' }, { status: 404 });
    }
    if (parsed.pathname === '/api/profiles')
      return Response.json({
        data: accounts.map((a) => ({
          id: a.profileId,
          name: a.name,
          platform: contract.providerPlatform(a.platform),
          profile_group_id: a.groupId,
          status: 'active',
          platform_id: 'sandbox_' + a.profileId,
        })),
      });
    if (parsed.pathname.endsWith('/placements'))
      return Response.json({ data: [{ id: 'page1', name: 'Facebook page' }] });
    throw Error('Unexpected provider route ' + parsed.pathname);
  };
  return {
    db,
    pg,
    design,
    accounts,
    media,
    objects,
    queued,
    queueOptions,
    requests,
    posts,
    replay,
    comments,
    input,
  };
}
async function enqueue(f, input = f.input()) {
  return asOwner(() =>
    publishing.enqueuePublishing(input, 'https://staging.irsal.ai'),
  );
}
async function row(f, id) {
  return (await f.pg.query('SELECT * FROM social_deliveries WHERE id=$1', [id]))
    .rows[0];
}
async function processDelivery(f, id) {
  await f.pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second' WHERE id=$1",
    [id],
  );
  return publishing.processSocialDelivery(id);
}
function finish(post, status = 'published') {
  post.platforms[0].status = status;
  post.platforms[0].attempted_at = new Date().toISOString();
  post.platforms[0].permalink =
    status === 'published'
      ? 'https://social.example.test/posts/' + post.id
      : null;
}

async function publishedFixture(f, input = f.input()) {
  const batch = await enqueue(f, input);
  for (const item of batch.deliveries) {
    await processDelivery(f, item.id);
    finish(f.posts.get((await row(f, item.id)).provider_post_id));
    await processDelivery(f, item.id);
  }
  return (await asOwner(() => publishing.readSocialBatch(batch.id))).deliveries;
}

test('overview delivery filters retain owner scope, hidden receipts and stable upcoming pagination', async (t) => {
  const f = await fixture(t);
  const batches = [];
  for (let i = 0; i < 6; i++) batches.push(await enqueue(f));
  const ids = batches.map((b) => b.deliveries[0].id);
  await f.pg.query(
    "UPDATE social_deliveries SET status='published',error=NULL WHERE id=ANY($1::text[])",
    [ids],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='failed',created_at='2020-01-01',error='Reconnect' WHERE id=$1",
    [ids[0]],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='unconfirmed',error=NULL WHERE id=$1",
    [ids[1]],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='failed',hidden_at=now() WHERE id=$1",
    [ids[2]],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='scheduled',scheduled_at='2030-02-01' WHERE id=$1",
    [ids[3]],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='queued',scheduled_at='2030-01-01' WHERE id=$1",
    [ids[4]],
  );
  const attention = await asOwner(() =>
    publishing.listSocialDeliveries({ filter: 'attention' }),
  );
  assert.deepEqual(
    new Set(attention.deliveries.map((d) => d.id)),
    new Set([ids[0], ids[1]]),
  );
  const upcoming = await asOwner(() =>
    publishing.listSocialDeliveries({ filter: 'scheduled', limit: 1 }),
  );
  assert.equal(upcoming.deliveries[0].id, ids[4]);
  assert.ok(upcoming.nextCursor);
  const next = await asOwner(() =>
    publishing.listSocialDeliveries({
      filter: 'scheduled',
      limit: 1,
      cursor: upcoming.nextCursor,
    }),
  );
  assert.equal(next.deliveries[0].id, ids[3]);
  assert.equal(next.nextCursor, null);
  const other = await runAsUser(team, () =>
    publishing.listSocialDeliveries({ filter: 'attention', trackedIds: ids }),
  );
  assert.equal(other.deliveries.length, 0);
  assert.equal(other.updates.length, 0);
  await assert.rejects(
    runAsUser(team, () => publishing.readSocialDelivery(ids[0])),
  );
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(ids[0]))).status,
    'failed',
  );
});

test('published posts without analytics continue syncing and confirmed deletion clears the live link', async (t) => {
  const f = await fixture(t, ['linkedin']);
  const [item] = await publishedFixture(f);
  assert.ok((await row(f, item.id)).stats_synced_at);
  assert.equal((await row(f, item.id)).payload.account.placementId, null);
  await f.pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second' WHERE id=$1",
    [item.id],
  );
  const before = f.queued.length;
  await publishing.dispatchSocialJobs();
  assert.equal(f.queued.length, before + 1);
  finish(f.posts.get('post1'), 'deleted');
  await publishing.processSocialDelivery(item.id);
  const result = (await asOwner(() => publishing.listSocialDeliveries()))
    .deliveries[0];
  assert.equal(result.status, 'deleted');
  assert.equal(result.permalink, null);
  assert.equal(result.deletionSource, 'platform');
  assert.equal(result.publishedAt, item.publishedAt);
  assert.equal(result.canHide, true);
  assert.equal(result.canRetry, false);
  finish(f.posts.get('post1'));
  await processDelivery(f, item.id);
  assert.equal((await row(f, item.id)).status, 'deleted');
});

test('delete targets one owned destination, survives queue failure, and waits for confirmation', async (t) => {
  const f = await fixture(t, ['facebook', 'linkedin', 'x']);
  const items = await publishedFixture(f);
  const send = state.env.PUBLISH_QUEUE.send;
  for (const item of items) {
    const requestId = crypto.randomUUID();
    state.env.PUBLISH_QUEUE.send = async () => {
      throw Error('Queue unavailable');
    };
    const result = await asOwner(() =>
      publishing.actOnSocialDelivery(item.id, 'delete', requestId),
    );
    state.env.PUBLISH_QUEUE.send = send;
    assert.equal(result.status, 'deleting');
    assert.equal(result.canRetry, false);
    await asOwner(() =>
      publishing.actOnSocialDelivery(item.id, 'delete', requestId),
    );
    await publishing.dispatchSocialJobs();
    await Promise.all([
      publishing.processSocialDelivery(item.id),
      publishing.processSocialDelivery(item.id),
    ]);
    assert.equal((await row(f, item.id)).status, 'deleting');
    await processDelivery(f, item.id);
    assert.equal((await row(f, item.id)).status, 'deleting');
    finish(f.posts.get((await row(f, item.id)).provider_post_id), 'deleted');
    await processDelivery(f, item.id);
    assert.equal((await row(f, item.id)).status, 'deleted');
  }
  const deletionCalls = f.requests.filter((r) =>
    r.url.endsWith('/delete_on_platform'),
  );
  assert.equal(deletionCalls.length, 3);
  deletionCalls.forEach((r, i) =>
    assert.deepEqual(JSON.parse(r.body), {
      profile_id: items[i].account.profileId,
      profile_group_id: 'group1',
    }),
  );
  assert.equal(f.requests.filter((r) => r.method === 'DELETE').length, 0);
  assert.equal(f.posts.size, 3);
});

test('an ambiguous deletion never submits again and stale publication reads do not end deletion', async (t) => {
  const f = await fixture(t, ['x']);
  const [item] = await publishedFixture(f);
  const transport = globalThis.fetch;
  let deletionCalls = 0;
  globalThis.fetch = async (url, init) => {
    if (requestUrl(url).endsWith('/delete_on_platform')) {
      deletionCalls++;
      throw Error('Connection lost');
    }
    return transport(url, init);
  };
  await asOwner(() =>
    publishing.actOnSocialDelivery(item.id, 'delete', crypto.randomUUID()),
  );
  await processDelivery(f, item.id);
  assert.ok((await row(f, item.id)).delete_submitted_at);
  await processDelivery(f, item.id);
  await asOwner(() =>
    publishing.actOnSocialDelivery(item.id, 'delete', crypto.randomUUID()),
  );
  await processDelivery(f, item.id);
  assert.equal(deletionCalls, 1);
  assert.equal((await row(f, item.id)).status, 'deleting');
  assert.equal(f.posts.size, 1);
  finish(f.posts.get('post1'), 'deleted');
  await processDelivery(f, item.id);
  assert.equal((await row(f, item.id)).status, 'deleted');
});

test('a rejected deletion or platform deletion failure cannot become a retryable publication', async (t) => {
  const f = await fixture(t, ['facebook']);
  const [item] = await publishedFixture(f);
  const transport = globalThis.fetch;
  globalThis.fetch = async (url, init) =>
    requestUrl(url).endsWith('/delete_on_platform')
      ? Response.json({ error: 'Deletion is unavailable' }, { status: 422 })
      : transport(url, init);
  await asOwner(() =>
    publishing.actOnSocialDelivery(item.id, 'delete', crypto.randomUUID()),
  );
  await processDelivery(f, item.id);
  assert.equal((await row(f, item.id)).status, 'published');
  assert.match((await row(f, item.id)).error, /Deletion was not accepted/);
  await assert.rejects(
    asOwner(() =>
      publishing.actOnSocialDelivery(item.id, 'retry', crypto.randomUUID()),
    ),
    /Only confirmed failed/,
  );
  globalThis.fetch = transport;
  await asOwner(() =>
    publishing.actOnSocialDelivery(item.id, 'delete', crypto.randomUUID()),
  );
  await processDelivery(f, item.id);
  finish(f.posts.get('post1'), 'failed');
  await processDelivery(f, item.id);
  const result = (await asOwner(() => publishing.listSocialDeliveries()))
    .deliveries[0];
  assert.equal(result.status, 'published');
  assert.equal(result.canRetry, false);
  assert.match(result.error, /could not delete/);
  assert.equal(f.posts.size, 1);
});

test('missing provider records and authorization errors are not proof of network deletion', async (t) => {
  const f = await fixture(t, ['instagram']);
  const [item] = await publishedFixture(f);
  const transport = globalThis.fetch;
  for (const status of [404, 403, 500]) {
    globalThis.fetch = async () =>
      Response.json({ error: 'Unavailable' }, { status });
    await processDelivery(f, item.id);
    assert.equal((await row(f, item.id)).status, 'published');
    assert.equal((await row(f, item.id)).deletion_source, null);
  }
  globalThis.fetch = transport;
});

test('external deletion confirmation and hiding are owner scoped, durable, and preserve idempotent receipts', async (t) => {
  const f = await fixture(t);
  const input = f.input();
  const [item] = await publishedFixture(f, input);
  for (const action of ['delete', 'mark-deleted', 'hide', 'refresh']) {
    await assert.rejects(
      runAsUser(team, () =>
        publishing.actOnSocialDelivery(item.id, action, crypto.randomUUID()),
      ),
      /Post not found/,
    );
  }
  await assert.rejects(
    asOwner(() =>
      publishing.actOnSocialDelivery(item.id, 'delete', crypto.randomUUID()),
    ),
    /cannot be deleted through/,
  );
  await assert.rejects(
    asOwner(() =>
      publishing.actOnSocialDelivery(item.id, 'hide', crypto.randomUUID()),
    ),
    /Only deleted posts/,
  );
  const deleted = await asOwner(() =>
    publishing.actOnSocialDelivery(
      item.id,
      'mark-deleted',
      crypto.randomUUID(),
    ),
  );
  assert.equal(deleted.status, 'deleted');
  assert.equal(deleted.deletionSource, 'user');
  assert.equal(deleted.permalink, null);
  const hidden = await asOwner(() =>
    publishing.actOnSocialDelivery(item.id, 'hide', crypto.randomUUID()),
  );
  assert.ok(hidden.hiddenAt);
  const list = await asOwner(() =>
    publishing.listSocialDeliveries({ trackedIds: [item.id] }),
  );
  assert.equal(list.deliveries.length, 0);
  assert.equal(list.updates[0].hiddenAt, hidden.hiddenAt);
  assert.equal(
    (
      await runAsUser(team, () =>
        publishing.listSocialDeliveries({ trackedIds: [item.id] }),
      )
    ).updates.length,
    0,
  );
  assert.equal(
    (
      await asOwner(() =>
        publishing.socialAnalytics('2020-01-01', '2030-01-01'),
      )
    ).posts.length,
    0,
  );
  const replayed = await enqueue(f, input);
  assert.equal(replayed.deliveries[0].id, item.id);
  assert.ok(replayed.deliveries[0].hiddenAt);
  await processDelivery(f, item.id);
  assert.equal(f.posts.size, 1);
  assert.equal((await row(f, item.id)).status, 'deleted');
});

test('attention dismissal is owner scoped, idempotent and retains orphaned failed or unconfirmed receipts', async (t) => {
  const f = await fixture(t);
  const inputs = [f.input(), f.input(), f.input()];
  const receipts = [];
  for (const input of inputs)
    receipts.push((await enqueue(f, input)).deliveries[0]);
  const [failed, unconfirmed, untouched] = receipts;
  assert.equal(failed.attentionDismissedAt, null);
  await f.pg.query(
    "UPDATE social_deliveries SET status='failed',error='Reconnect this account',attempt_history='[{\"error\":\"Earlier failure\"}]' WHERE id=$1",
    [failed.id],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='unconfirmed',error='Provider outcome not confirmed' WHERE id=$1",
    [unconfirmed.id],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET status='failed',error='Still needs attention' WHERE id=$1",
    [untouched.id],
  );
  await f.pg.query('DELETE FROM campaigns WHERE id=$1', [f.design.id]);
  const queueCount = f.queued.length,
    providerCount = f.requests.length;
  for (const receipt of [failed, unconfirmed]) {
    const before = await row(f, receipt.id);
    await assert.rejects(
      runAsUser(team, () =>
        publishing.actOnSocialDelivery(
          receipt.id,
          'dismiss',
          crypto.randomUUID(),
        ),
      ),
      /Post not found/,
    );
    const dismissed = await asOwner(() =>
      publishing.actOnSocialDelivery(
        receipt.id,
        'dismiss',
        crypto.randomUUID(),
      ),
    );
    assert.ok(dismissed.attentionDismissedAt);
    assert.equal(dismissed.designId, null);
    assert.equal(dismissed.status, before.status);
    assert.equal(dismissed.error, before.error);
    assert.equal(dismissed.hiddenAt, null);
    const repeated = await asOwner(() =>
      publishing.actOnSocialDelivery(
        receipt.id,
        'dismiss',
        crypto.randomUUID(),
      ),
    );
    assert.equal(repeated.attentionDismissedAt, dismissed.attentionDismissedAt);
    assert.equal(repeated.updatedAt, dismissed.updatedAt);
    const after = await row(f, receipt.id);
    for (const key of Object.keys(before)) {
      if (key !== 'updated_at' && key !== 'attention_dismissed_at')
        assert.deepEqual(after[key], before[key], key);
    }
  }
  assert.equal(f.queued.length, queueCount);
  assert.equal(f.requests.length, providerCount);
  const attention = await asOwner(() =>
    publishing.listSocialDeliveries({
      filter: 'attention',
      trackedIds: receipts.map((d) => d.id),
    }),
  );
  assert.deepEqual(
    attention.deliveries.map((d) => d.id),
    [untouched.id],
  );
  assert.equal(
    attention.updates.filter((d) => d.attentionDismissedAt).length,
    2,
  );
  const all = await asOwner(() =>
    publishing.listSocialDeliveries({ filter: 'all' }),
  );
  assert.deepEqual(
    new Set(all.deliveries.map((d) => d.id)),
    new Set(receipts.map((d) => d.id)),
  );
  const other = await runAsUser(team, () =>
    publishing.listSocialDeliveries({
      filter: 'attention',
      trackedIds: receipts.map((d) => d.id),
    }),
  );
  assert.deepEqual(other.deliveries, []);
  assert.deepEqual(other.updates, []);
  const replayed = await enqueue(f, inputs[0]);
  assert.equal(replayed.deliveries[0].id, failed.id);
  assert.ok(replayed.deliveries[0].attentionDismissedAt);
  await assert.rejects(
    enqueue(f, {
      ...inputs[0],
      targets: inputs[0].targets.map((target) => ({
        ...target,
        caption: 'Changed request',
      })),
    }),
    /different content/,
  );
  assert.equal(f.requests.length, providerCount);
});

test('dismissed unconfirmed receipts still dispatch and synchronize provider outcomes', async (t) => {
  const f = await fixture(t);
  const [receipt] = (await enqueue(f)).deliveries;
  await processDelivery(f, receipt.id);
  const accepted = await row(f, receipt.id);
  await f.pg.query(
    "UPDATE social_deliveries SET status='unconfirmed',error='Outcome not confirmed',next_attempt_at=now()-interval '1 second' WHERE id=$1",
    [receipt.id],
  );
  const dismissed = await asOwner(() =>
    publishing.actOnSocialDelivery(receipt.id, 'dismiss', crypto.randomUUID()),
  );
  const queueCount = f.queued.length;
  await publishing.dispatchSocialJobs('owner');
  assert.deepEqual(f.queued.slice(queueCount), [
    { id: receipt.id, kind: 'sync' },
  ]);
  finish(f.posts.get(accepted.provider_post_id));
  await processDelivery(f, receipt.id);
  const synchronized = await asOwner(() =>
    publishing.readSocialDelivery(receipt.id),
  );
  assert.equal(synchronized.status, 'published');
  assert.equal(synchronized.error, null);
  assert.equal(
    synchronized.attentionDismissedAt,
    dismissed.attentionDismissedAt,
  );
  assert.equal(synchronized.hiddenAt, null);
  assert.equal(
    f.requests.filter((request) => request.method === 'POST').length,
    1,
  );
});

test('published refreshes bypass the normal interval and analytics check posts without metrics', async (t) => {
  const f = await fixture(t, ['linkedin']);
  const [item] = await publishedFixture(f);
  const before = f.requests.length;
  await publishing.processSocialDelivery(item.id);
  assert.equal(f.requests.length, before);
  await asOwner(() =>
    publishing.actOnSocialDelivery(item.id, 'refresh', crypto.randomUUID()),
  );
  await publishing.processSocialDelivery(item.id);
  assert.ok(f.requests.length > before);
  await f.pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second' WHERE id=$1",
    [item.id],
  );
  const analytics = await asOwner(() =>
    publishing.socialAnalytics('2020-01-01', '2030-01-01'),
  );
  assert.equal(analytics.refreshing, true);
});

test('comments are paginated, owner scoped, and include safe text, attachments, and replies', async (t) => {
  const f = await fixture(t, ['facebook']);
  const [item] = await publishedFixture(f);
  const sample = {
    id: 'comment1',
    body: '<script>alert(1)</script> Where is the event?',
    status: 'synced',
    author_username: 'Reader',
    posted_at: new Date().toISOString(),
    like_count: 3,
    attachments: [
      { type: 'image', url: 'javascript:alert(1)' },
      { type: 'image', url: 'https://storage.example.test/photo.jpg' },
    ],
    replies: [
      {
        id: 'reply1',
        body: 'At the library.',
        status: 'published',
        author_username: 'Host',
        like_count: -1,
      },
    ],
  };
  f.comments.set(
    'post1',
    Array.from({ length: 21 }, (_, i) => ({ ...sample, id: 'comment' + i })),
  );
  const before = f.requests.length;
  await assert.rejects(
    runAsUser(team, () => publishing.listSocialComments(item.id)),
    /Post not found/,
  );
  assert.equal(f.requests.length, before);
  const result = await asOwner(() => publishing.listSocialComments(item.id));
  assert.equal(result.comments.length, 20);
  assert.equal(result.nextPage, 2);
  assert.equal(result.comments[0].body, sample.body);
  assert.equal(result.comments[0].attachments.length, 1);
  assert.equal(result.comments[0].replies[0].body, 'At the library.');
  assert.equal(result.comments[0].replies[0].likes, null);
  const last = await asOwner(() => publishing.listSocialComments(item.id, 2));
  assert.equal(last.comments.length, 1);
  assert.equal(last.nextPage, null);
  await assert.rejects(
    asOwner(() => publishing.listSocialComments(item.id, -1)),
    /Invalid comments page/,
  );
  await asOwner(() =>
    publishing.actOnSocialDelivery(
      item.id,
      'mark-deleted',
      crypto.randomUUID(),
    ),
  );
  await assert.rejects(
    asOwner(() => publishing.listSocialComments(item.id)),
    /published posts/,
  );
});

test('comment limitations and failures are explicit rather than empty successful results', async (t) => {
  const f = await fixture(t, ['x', 'linkedin', 'instagram']);
  const items = await publishedFixture(f);
  for (const item of items.filter((d) => d.account.platform !== 'instagram')) {
    const before = f.requests.length;
    const result = await asOwner(() => publishing.listSocialComments(item.id));
    assert.match(result.unavailable, /not available/);
    assert.equal(f.requests.length, before);
  }
  assert.match(
    contract.commentsUnavailable('instagram', 'story'),
    /Story replies/,
  );
  const transport = globalThis.fetch,
    item = items.find((d) => d.account.platform === 'instagram');
  globalThis.fetch = async (url, init) =>
    new URL(requestUrl(url)).pathname.endsWith('/comments')
      ? Response.json({ error: 'Not supported' }, { status: 405 })
      : transport(url, init);
  assert.match(
    (await asOwner(() => publishing.listSocialComments(item.id))).unavailable,
    /not available/,
  );
  globalThis.fetch = async (url, init) =>
    new URL(requestUrl(url)).pathname.endsWith('/comments')
      ? Response.json({ oops: [] })
      : transport(url, init);
  await assert.rejects(
    asOwner(() => publishing.listSocialComments(item.id)),
    /could not be read/,
  );
  globalThis.fetch = transport;
  f.posts.get(
    (await row(f, item.id)).provider_post_id,
  ).platforms[0].profile_id = 'someone-else';
  await assert.rejects(
    asOwner(() => publishing.listSocialComments(item.id)),
    /not confirmed this destination/,
  );
  assert.equal(
    socialComments([{ id: 'failed', body: 'Never posted', status: 'failed' }])
      .length,
    0,
  );
});

test('stale browser responses cannot resurrect hidden receipts or downgrade a newer status', () => {
  const earlier = {
    id: 'a',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    status: 'published',
    hiddenAt: null,
  };
  const deleted = {
    ...earlier,
    updatedAt: '2026-02-01',
    status: 'deleted',
    hiddenAt: '2026-02-01',
  };
  assert.deepEqual(mergeSocialDeliveries([deleted], [earlier]), [deleted]);
  assert.deepEqual(mergeSocialDeliveries([earlier], [deleted]), [deleted]);
  assert.deepEqual(
    mergeSocialDeliveries(
      [deleted],
      [{ ...earlier, updatedAt: deleted.updatedAt }],
    ),
    [deleted],
  );
  assert.equal(preserveDeliveryState('published', 'deleting'), 'deleting');
  assert.equal(preserveDeliveryState('deleting', 'published'), 'deleting');
  assert.equal(preserveDeliveryState('deleting', 'deleted'), 'deleted');
});

test('captions use platform counting and block forbidden punctuation, emoji piles and generic viral tags', () => {
  assert.ok(
    contract.captionStyleIssues('Come along — everyone is welcome.').length,
  );
  assert.ok(contract.captionStyleIssues('Hello 🎉 🎈').length);
  assert.equal(contract.emojiCount('One family 👨‍👩‍👧‍👦'), 1);
  assert.equal(
    contract.captionStyleIssues('Visit https://example.test/a--b').length,
    0,
  );
  assert.equal(contract.emojiCount('👨‍👩‍👧‍👦'), 1);
  assert.ok(
    contract.captionLength('https://example.com/' + 'a'.repeat(150), 'x') < 30,
  );
  assert.equal(contract.captionLimit('linkedin', 'post'), 3000);
  assert.equal(contract.captionLimit('facebook', 'reel'), 2200);
  assert.equal(contract.SOCIAL_PLATFORMS.length, 16);
  for (const platform of contract.SOCIAL_PLATFORMS)
    assert.equal(
      contract.socialPlatformSchema.safeParse(platform).success,
      true,
    );
  assert.equal(
    contract.socialPlatformSchema.safeParse('unknown').success,
    false,
  );
  assert.deepEqual(contract.formatsFor('whatsapp', 'image'), ['post']);
  assert.deepEqual(contract.formatsFor('youtube', 'image'), []);
  assert.deepEqual(contract.formatsFor('instagram', 'image'), [
    'post',
    'story',
  ]);
  assert.deepEqual(
    contract.captionValidation('Caption', 'instagram', 'story'),
    ['This format does not support a separate caption.'],
  );
});

test('provider processed is not published; published receipts never regress on stale updates', () => {
  const account = { profileId: 'profile', platform: 'instagram' };
  assert.equal(
    providerDeliveryState(
      {
        status: 'processed',
        platforms: [
          {
            profile_id: 'profile',
            platform: 'instagram',
            status: 'processing',
          },
        ],
      },
      account,
      null,
    ).status,
    'publishing',
  );
  assert.equal(
    providerDeliveryState(
      {
        status: 'processed',
        platforms: [
          { profile_id: 'profile', platform: 'instagram', status: 'published' },
        ],
      },
      account,
      null,
    ).status,
    'published',
  );
  assert.equal(preserveDeliveryState('published', 'publishing'), 'published');
  assert.equal(preserveDeliveryState('published', 'deleted'), 'deleted');
  assert.equal(preserveDeliveryState('cancelled', 'published'), 'cancelled');
});

test('raw file inspection rejects renamed files and handles JPEG dimensions and byte ranges', async () => {
  const jpeg = await import('jpeg-js');
  const bytes = jpeg.default.encode(
    { data: Buffer.alloc(220 * 240 * 4, 255), width: 220, height: 240 },
    80,
  ).data;
  assert.deepEqual(inspectSocialMedia(bytes), {
    kind: 'image',
    contentType: 'image/jpeg',
    width: 220,
    height: 240,
  });
  assert.throws(() =>
    inspectSocialMedia(new TextEncoder().encode('<html>not a video</html>')),
  );
  assert.throws(() => inspectSocialMedia(bytes.subarray(0, bytes.length - 20)));
  assert.deepEqual(parseByteRange('bytes=100-199', 1000), {
    offset: 100,
    length: 100,
  });
  assert.deepEqual(parseByteRange('bytes=-100', 1000), {
    offset: 900,
    length: 100,
  });
  assert.throws(() => parseByteRange('bytes=1000-', 1000));
  assert.throws(() => parseByteRange('bytes=0-2,5-7', 1000));
});

test('a multi-account send is saved atomically, replayed idempotently, and tracks each result separately', async (t) => {
  const f = await fixture(t, ['instagram', 'x']);
  const input = f.input();
  const batch = await enqueue(f, input);
  assert.equal(batch.deliveries.length, 2);
  assert.equal(f.posts.size, 0);
  assert.equal(f.queued.length, 2);
  assert.equal((await enqueue(f, input)).id, batch.id);
  await assert.rejects(
    enqueue(f, {
      ...input,
      targets: input.targets.map((x) => ({
        ...x,
        caption: 'Different content',
      })),
    }),
    /different content/,
  );
  await Promise.all(batch.deliveries.map((d) => processDelivery(f, d.id)));
  assert.equal(f.posts.size, 2);
  const ids = batch.deliveries.map((d) => d.id);
  finish(f.posts.get((await row(f, ids[0])).provider_post_id));
  finish(f.posts.get((await row(f, ids[1])).provider_post_id), 'failed');
  for (const id of ids) await processDelivery(f, id);
  const result = await asOwner(() => publishing.readSocialBatch(batch.id));
  assert.deepEqual(
    new Set(result.deliveries.map((d) => d.status)),
    new Set(['published', 'failed']),
  );
  assert.equal(result.deliveries.filter((d) => d.canRetry).length, 1);
  await assert.rejects(
    runAsUser(team, () => publishing.readSocialBatch(batch.id)),
    /not found/,
  );
});

test('queue transport failure still leaves a recoverable outbox', async (t) => {
  const f = await fixture(t);
  state.env.PUBLISH_QUEUE.send = async () => {
    throw Error('Queue unavailable');
  };
  const batch = await enqueue(f);
  assert.equal(batch.deliveries[0].status, 'queued');
  state.env.PUBLISH_QUEUE.send = async (body) => {
    f.queued.push(body);
  };
  await publishing.dispatchSocialJobs('owner');
  assert.equal(f.queued[0].id, batch.deliveries[0].id);
});

test('a dismissed ambiguous POST replays identical bytes and the same key without creating a second post', async (t) => {
  const f = await fixture(t);
  const batch = await enqueue(f),
    id = batch.deliveries[0].id;
  const transport = globalThis.fetch;
  let interrupted = false;
  globalThis.fetch = async (url, init) => {
    const response = await transport(url, init);
    if (!interrupted && init.method === 'POST') {
      interrupted = true;
      throw Error('Lost response');
    }
    return response;
  };
  await processDelivery(f, id);
  assert.equal((await row(f, id)).status, 'unconfirmed');
  assert.equal(f.posts.size, 1);
  const dismissed = await asOwner(() =>
    publishing.actOnSocialDelivery(id, 'dismiss', crypto.randomUUID()),
  );
  await processDelivery(f, id);
  assert.equal(f.posts.size, 1);
  assert.equal((await row(f, id)).provider_post_id, 'post1');
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(id)))
      .attentionDismissedAt,
    dismissed.attentionDismissedAt,
  );
  const attempts = f.requests.filter((r) => r.method === 'POST');
  assert.equal(attempts[0].body, attempts[1].body);
  assert.equal(
    new Headers(attempts[0].headers).get('Idempotency-Key'),
    new Headers(attempts[1].headers).get('Idempotency-Key'),
  );
});

test('expired ambiguous requests fail closed, and two consumers cannot submit the same delivery concurrently', async (t) => {
  const f = await fixture(t),
    batch = await enqueue(f),
    id = batch.deliveries[0].id;
  await Promise.all([processDelivery(f, id), processDelivery(f, id)]);
  assert.equal(f.posts.size, 1);
  assert.equal(f.requests.filter((r) => r.method === 'POST').length, 1);
  await f.pg.query(
    "UPDATE social_deliveries SET provider_post_id=NULL,status='unconfirmed',first_attempt_at=now()-interval '25 hours' WHERE id=$1",
    [id],
  );
  const calls = f.requests.length;
  await processDelivery(f, id);
  assert.equal(f.requests.length, calls);
  assert.equal((await row(f, id)).status, 'unconfirmed');
  await assert.rejects(
    asOwner(() =>
      publishing.actOnSocialDelivery(id, 'retry', crypto.randomUUID()),
    ),
    /confirmed failed/,
  );
});

test('revision, caption basis, media metadata and owner mismatches are rejected before a provider write', async (t) => {
  const f = await fixture(t);
  const input = f.input();
  await assert.rejects(
    enqueue(f, { ...input, sourceRevision: 2 }),
    /latest version/,
  );
  await assert.rejects(
    enqueue(f, {
      ...input,
      targets: input.targets.map((t) => ({ ...t, captionBasis: 'old' })),
    }),
    /latest event details/,
  );
  await assert.rejects(
    enqueue(f, {
      ...input,
      targets: input.targets.map((t) => ({
        ...t,
        media: [{ ...f.media, width: 500 }],
      })),
    }),
    /upload changed/,
  );
  await assert.rejects(
    runAsUser(team, () =>
      publishing.enqueuePublishing(input, 'https://staging.irsal.ai'),
    ),
    /latest version/,
  );
  await f.pg.query("UPDATE stored_assets SET owner_id='team' WHERE key=$1", [
    f.media.id,
  ]);
  await assert.rejects(
    enqueue(f, input),
    /not found|available|workspace|account/i,
  );
  assert.equal(f.requests.filter((r) => r.method === 'POST').length, 0);
});

test('cancellation stops unsent work, and a scheduled post is deleted only while it is still safely scheduled', async (t) => {
  const f = await fixture(t);
  const queued = await enqueue(f),
    queuedId = queued.deliveries[0].id;
  assert.equal(
    (
      await asOwner(() =>
        publishing.actOnSocialDelivery(queuedId, 'cancel', crypto.randomUUID()),
      )
    ).status,
    'cancelled',
  );
  await processDelivery(f, queuedId);
  assert.equal(f.posts.size, 0);
  const scheduled = f.input();
  scheduled.schedules[0].at = new Date(Date.now() + 3600000).toISOString();
  const batch = await enqueue(f, scheduled),
    id = batch.deliveries[0].id;
  await processDelivery(f, id);
  assert.equal((await row(f, id)).status, 'scheduled');
  await asOwner(() =>
    publishing.actOnSocialDelivery(id, 'cancel', crypto.randomUUID()),
  );
  await processDelivery(f, id);
  assert.equal((await row(f, id)).status, 'cancelled');
  assert.equal(f.posts.size, 0);
});

test('a cancellation that loses the race reports the real published result', async (t) => {
  const f = await fixture(t),
    input = f.input();
  input.schedules[0].at = new Date(Date.now() + 3600000).toISOString();
  const batch = await enqueue(f, input),
    id = batch.deliveries[0].id;
  await processDelivery(f, id);
  await asOwner(() =>
    publishing.actOnSocialDelivery(id, 'cancel', crypto.randomUUID()),
  );
  finish(f.posts.get('post1'));
  await processDelivery(f, id);
  assert.equal((await row(f, id)).status, 'published');
  assert.equal(f.posts.size, 1);
});

test('retrying one confirmed failure does not resend successful destinations', async (t) => {
  const f = await fixture(t, ['instagram', 'x']),
    batch = await enqueue(f);
  for (const d of batch.deliveries) await processDelivery(f, d.id);
  const good = batch.deliveries[0].id,
    bad = batch.deliveries[1].id;
  finish(f.posts.get((await row(f, good)).provider_post_id));
  finish(f.posts.get((await row(f, bad)).provider_post_id), 'failed');
  await processDelivery(f, good);
  await processDelivery(f, bad);
  await assert.rejects(
    asOwner(() =>
      publishing.actOnSocialDelivery(good, 'retry', crypto.randomUUID()),
    ),
    /confirmed failed/,
  );
  const request = crypto.randomUUID();
  await asOwner(() => publishing.actOnSocialDelivery(bad, 'retry', request));
  await asOwner(() => publishing.actOnSocialDelivery(bad, 'retry', request));
  await processDelivery(f, bad);
  assert.equal(f.posts.size, 3);
  assert.equal((await row(f, bad)).attempt_history.length, 1);
});

test('signed media grants are exact, owner-bound, revocable, and support video-style ranges', async (t) => {
  const f = await fixture(t),
    batch = await enqueue(f),
    id = batch.deliveries[0].id;
  const url = await signedMediaUrl(
    'https://staging.irsal.ai',
    id,
    f.media.id,
    Math.floor(Date.now() / 1000) + 300,
  );
  assert.equal(
    (await serveSocialMedia(new Request(url), f.media.id)).status,
    200,
  );
  const ranged = await serveSocialMedia(
    new Request(url, { headers: { range: 'bytes=0-9' } }),
    f.media.id,
  );
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get('content-length'), '10');
  assert.equal(
    (await serveSocialMedia(new Request(url, { method: 'HEAD' }), f.media.id))
      .body,
    null,
  );
  await assert.rejects(
    serveSocialMedia(new Request(url.replace('token=', 'token=0')), f.media.id),
    /not found/,
  );
  await assert.rejects(
    serveSocialMedia(new Request(url), crypto.randomUUID()),
    /not found/,
  );
  await f.pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  await assert.rejects(
    serveSocialMedia(new Request(url), f.media.id),
    /not found/,
  );
});

test('analytics use latest cumulative snapshots, retain missing values, and export safe CSV', async (t) => {
  const f = await fixture(t),
    batch = await enqueue(f),
    id = batch.deliveries[0].id;
  await processDelivery(f, id);
  finish(f.posts.get('post1'));
  await processDelivery(f, id);
  const result = await asOwner(() =>
    publishing.socialAnalytics(
      new Date(Date.now() - 86400000).toISOString(),
      new Date(Date.now() + 86400000).toISOString(),
    ),
  );
  assert.equal(result.posts.length, 1);
  assert.equal(latestMetrics(result.posts[0].records).metrics.impressions, 80);
  assert.deepEqual(metricTotal(result.posts, 'impressions'), {
    value: 80,
    reporting: 1,
    total: 1,
  });
  assert.deepEqual(metricTotal(result.posts, 'saved'), {
    value: null,
    reporting: 0,
    total: 1,
  });
  assert.equal(
    (
      await runAsUser(team, () =>
        publishing.socialAnalytics(
          new Date(Date.now() - 86400000).toISOString(),
          new Date(Date.now() + 86400000).toISOString(),
        ),
      )
    ).posts.length,
    0,
  );
  assert.match(csvCell('=SUM(A1:A2)'), /^"'/);
  assert.match(csvCell('\t@evil'), /^"'/);
  assert.match(analyticsCsv(result.posts), /Metrics captured at/);
  assert.match(analyticsCsv(result.posts), /"80"/);
});

test('webhooks require a fresh raw-body signature and only schedule an authoritative lookup', async (t) => {
  const f = await fixture(t),
    batch = await enqueue(f);
  await processDelivery(f, batch.deliveries[0].id);
  const raw = JSON.stringify({
    id: 'event1',
    type: 'platform_post.insights',
    data: {
      object: {
        post_id: 'post1',
        profile_id: 'not-trusted',
        insights: { impressions: 999999 },
      },
    },
  });
  const timestamp = String(Math.floor(Date.now() / 1000)),
    secret = state.env.POSTPROXY_WEBHOOK_SECRET;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = Buffer.from(
    await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(timestamp + '.' + raw),
    ),
  ).toString('hex');
  const header = `t=${timestamp},v1=${sig}`;
  assert.equal(await verifyPostproxyWebhook(raw, header, secret), true);
  assert.equal(await verifyPostproxyWebhook(raw + ' ', header, secret), false);
  assert.equal(
    await verifyPostproxyWebhook(raw, header, secret, Date.now() + 600000),
    false,
  );
  const before = f.queued.length;
  await receivePostproxyWebhook(
    new Request('https://staging.irsal.ai/api/social/webhook', {
      method: 'POST',
      headers: { 'x-postproxy-signature': header },
      body: raw,
    }),
  );
  assert.equal(f.queued.length, before + 1);
  assert.equal(
    (await f.pg.query('SELECT count(*) FROM social_stats')).rows[0].count,
    0,
  );

  const id = batch.deliveries[0].id;
  finish(f.posts.get('post1'));
  await processDelivery(f, id);
  assert.ok((await row(f, id)).stats_synced_at);
  await f.pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()+interval '5 minutes' WHERE id=$1",
    [id],
  );
  const backoff = String((await row(f, id)).next_attempt_at);
  await receivePostproxyWebhook(
    new Request('https://staging.irsal.ai/api/social/webhook', {
      method: 'POST',
      headers: { 'x-postproxy-signature': header },
      body: raw,
    }),
  );
  assert.equal((await row(f, id)).stats_synced_at, null);
  assert.equal(String((await row(f, id)).next_attempt_at), backoff);
  const calls = f.requests.length;
  await publishing.processSocialDelivery(id);
  assert.equal(f.requests.length, calls);
  await f.pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second' WHERE id=$1",
    [id],
  );
  const queuedBefore = f.queued.length;
  await asOwner(() => publishing.dispatchSocialJobs());
  assert.equal(f.queued.length, queuedBefore + 1);
  await processDelivery(f, id);
  assert.ok((await row(f, id)).stats_synced_at);
  assert.equal(
    (
      await f.pg.query(
        "SELECT max((metrics->>'impressions')::int) AS peak FROM social_stats",
      )
    ).rows[0].peak,
    80,
  );
});

test('source fingerprints are stable across JSONB key ordering and reject changed posters', async () => {
  assert.equal(
    canonicalJson({ b: 2, a: { z: 3, y: 1 } }),
    canonicalJson({ a: { y: 1, z: 3 }, b: 2 }),
  );
  assert.equal(
    await sha256(canonicalJson({ b: 2, a: 1 })),
    await sha256(canonicalJson({ a: 1, b: 2 })),
  );
  assert.notEqual(
    await sha256(canonicalJson({ a: 1 })),
    await sha256(canonicalJson({ a: 2 })),
  );
});

test('simultaneous connections reserve different platform slots and reuse the same request safely', async (t) => {
  const f = await fixture(t),
    transport = globalThis.fetch,
    paths = [];
  let group = 2;
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(requestUrl(url)).pathname;
    if (path === '/api/profile_groups' && init.method === 'POST')
      return Response.json({ id: 'group' + ++group }, { status: 201 });
    if (path.endsWith('/initialize_connection')) {
      paths.push(path);
      return Response.json({
        url: 'https://app.postproxy.dev/partner_connect/test',
      });
    }
    return transport(url, init);
  };
  const a = {
      platform: 'x',
      requestId: crypto.randomUUID(),
      returnTo: 'accounts',
    },
    b = { ...a, requestId: crypto.randomUUID() };
  await Promise.all([
    asOwner(() => social.connectSocialAccount(a, 'https://staging.irsal.ai')),
    asOwner(() => social.connectSocialAccount(b, 'https://staging.irsal.ai')),
  ]);
  assert.equal(new Set(paths).size, 2);
  const previous = (
    await f.pg.query(
      'SELECT group_id FROM social_connection_intents WHERE request_id=$1',
      [a.requestId],
    )
  ).rows[0].group_id;
  await asOwner(() =>
    social.connectSocialAccount(a, 'https://staging.irsal.ai'),
  );
  assert.ok(paths.at(-1).includes('/' + previous + '/'));
});

test('a provider profile without the exact owned group never becomes a destination', async (t) => {
  await fixture(t);
  globalThis.fetch = async () =>
    Response.json({
      data: [
        {
          id: 'foreign',
          platform: 'instagram',
          status: 'active',
          platform_id: 'sandbox_foreign',
          profile_group_id: 'group2',
        },
        {
          id: 'unscoped',
          platform: 'instagram',
          status: 'active',
          platform_id: 'sandbox_unscoped',
        },
      ],
    });
  const response = await asOwner(() => social.listSocialAccounts());
  assert.equal(response.accounts.length, 0);
  assert.equal(response.connections.length, 0);
});

test('reconnection preserves a healthy profile and reauthorizes an expired owned profile in its original group', async (t) => {
  const f = await fixture(t),
    transport = globalThis.fetch;
  const input = {
    platform: 'instagram',
    profileId: f.accounts[0].profileId,
    requestId: crypto.randomUUID(),
    returnTo: 'accounts',
  };
  assert.deepEqual(
    await asOwner(() =>
      social.connectSocialAccount(input, 'https://staging.irsal.ai'),
    ),
    { connected: true },
  );
  assert.equal(
    f.requests.some((r) => r.url.includes('initialize_connection')),
    false,
  );
  let originalGroup = false;
  globalThis.fetch = async (url, init) => {
    const path = new URL(requestUrl(url)).pathname;
    if (path.endsWith('/initialize_connection')) {
      originalGroup = path.includes('/group1/');
      return Response.json({
        url: 'https://app.postproxy.dev/partner_connect/reconnect',
      });
    }
    const response = await transport(url, init);
    if (path === '/api/profiles') {
      const body = await response.json();
      body.data.forEach((p) => {
        p.status = 'disconnected';
        p.expires_at = '2020-01-01T00:00:00Z';
      });
      return Response.json(body);
    }
    return response;
  };
  const result = await asOwner(() =>
    social.connectSocialAccount(
      { ...input, requestId: crypto.randomUUID() },
      'https://staging.irsal.ai',
    ),
  );
  assert.ok(result.url.endsWith('/reconnect'));
  assert.equal(originalGroup, true);
  await assert.rejects(
    asOwner(() =>
      social.connectSocialAccount(
        { ...input, profileId: 'foreign' },
        'https://staging.irsal.ai',
      ),
    ),
    /not in your workspace/,
  );
});

test('the queue respects persisted backoff between repeated webhook hints', async (t) => {
  const f = await fixture(t),
    batch = await enqueue(f),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  const calls = f.requests.length;
  await publishing.processSocialDelivery(id);
  assert.equal(f.requests.length, calls);
});

test('pending delivery receipts continue without a browser or webhook and analytics expose the refresh', async (t) => {
  const f = await fixture(t),
    batch = await enqueue(f),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  assert.equal(f.queued.at(-1).id, id);
  assert.equal(f.queued.at(-1).kind, 'sync');
  assert.ok(f.queueOptions.at(-1).delaySeconds >= 29);
  assert.ok(f.queueOptions.at(-1).delaySeconds <= 31);
  const result = await asOwner(() =>
    publishing.socialAnalytics('2020-01-01', '2030-01-01'),
  );
  assert.equal(result.posts[0].status, 'publishing');
  assert.equal(result.refreshing, true);
  const before = f.queued.length;
  finish(f.posts.get('post1'));
  await processDelivery(f, id);
  assert.equal((await row(f, id)).status, 'published');
  assert.equal(f.queued.length, before);
});

test('future schedules wait until their publish time instead of repeatedly querying the provider', async (t) => {
  const f = await fixture(t),
    input = f.input();
  input.schedules[0].at = new Date(Date.now() + 3600_000).toISOString();
  const batch = await enqueue(f, input),
    id = batch.deliveries[0].id;
  await publishing.processSocialDelivery(id);
  const saved = await row(f, id);
  assert.equal(saved.status, 'scheduled');
  assert.equal(
    new Date(saved.next_attempt_at).toISOString(),
    input.schedules[0].at,
  );
  assert.equal(f.queued.length, 1);
  const calls = f.requests.length;
  await publishing.processSocialDelivery(id);
  assert.equal(f.requests.length, calls);
});

test('social frames preserve full poster bounds for stories and mixed-ratio carousels', () => {
  const story = socialImageFrame('story', { width: 1080, height: 1350 });
  assert.deepEqual(story, { width: 1080, height: 1920 });
  assert.deepEqual(fitSocialImage({ width: 1080, height: 1350 }, story), {
    x: 0,
    y: 285,
    width: 1080,
    height: 1350,
  });
  const feed = socialImageFrame('feed', { width: 1080, height: 1920 });
  assert.deepEqual(feed, { width: 1080, height: 1350 });
  for (const source of [
    { width: 1080, height: 1920 },
    { width: 1920, height: 1080 },
    { width: 100, height: 900 },
    { width: 4000, height: 200 },
  ]) {
    const fit = fitSocialImage(source, feed);
    assert.ok(fit.x >= 0 && fit.y >= 0);
    assert.ok(
      fit.x + fit.width <= feed.width && fit.y + fit.height <= feed.height,
    );
    assert.ok(
      Math.abs(fit.width / fit.height - source.width / source.height) < 0.00001,
    );
  }
  assert.ok(
    socialImageFrame('feed', { width: 4000, height: 200 }).height >= 565,
  );
});

test('aspect selection reuses a prepared size and preserves other destinations and captions', async () => {
  const {
    matchingSocialCanvas,
    socialImageJobs,
    selectShareCanvas,
    aspectLabel,
  } = await import('../lib/social-designs.ts');
  const c = blankCampaign();
  const document = {
    ...c.document,
    layers: [
      {
        id: 'image',
        type: 'image',
        role: 'artwork',
        src: '/api/assets/00000000-0000-4000-a000-000000000000',
        x: 0,
        y: 0,
        width: 1080,
        height: 1350,
      },
    ],
  };
  c.canvases = [
    { id: 'base', name: 'Version 1', format: 'portrait', document },
    {
      id: 'adapted',
      name: 'Version 1 Story',
      format: 'story',
      sourceCanvasId: 'base',
      document,
    },
    { id: 'other', name: 'Version 2', format: 'square', document },
  ];
  c.activeCanvasId = 'base';
  c.canvasFormat = 'portrait';
  c.document = document;
  c.shareDraft = {
    canvasIds: ['base'],
    uploads: [],
    mediaKind: 'image',
    schedules: [{ id: 'now', label: 'Announcement', at: null }],
  };
  c.destinations = [
    {
      id: 'feed',
      accountId: 'ig',
      platform: 'instagram',
      name: 'IG',
      placement: 'post',
      format: 'portrait',
      caption: 'Keep this caption',
    },
    {
      id: 'story',
      accountId: 'ig',
      platform: 'instagram',
      name: 'IG',
      placement: 'story',
      format: 'story',
      caption: 'Saved for feed',
    },
  ];
  assert.equal(matchingSocialCanvas(c, 'story', 'base').id, 'adapted');
  assert.equal(matchingSocialCanvas(c, 'landscape', 'base'), undefined);
  assert.equal(aspectLabel(c.canvases[1]), '9:16');
  const next = selectShareCanvas(c, 'adapted', 'story');
  assert.deepEqual(next.shareDraft.canvasIds, ['base']);
  assert.deepEqual(next.destinations[1].canvasIds, ['adapted']);
  assert.equal(next.destinations[0].caption, 'Keep this caption');
  const jobs = socialImageJobs(next);
  assert.ok(
    jobs.some(
      (j) =>
        j.canvas.id === 'adapted' &&
        j.presentation === 'story' &&
        j.frame.height === 1920,
    ),
  );
  assert.ok(!jobs.some((j) => j.canvas.id === 'other'));
  assert.equal(
    jobs.filter((j) => j.canvas.id === 'base' && j.presentation === 'feed')
      .length,
    1,
  );
});

test('ordinary event posters do not inherit the old automatic AI disclosure', () => {
  const account = { platform: 'instagram', placementId: null };
  assert.deepEqual(
    contract.providerOptions(
      {
        format: 'post',
        options: { madeWithAi: true },
        media: [{ kind: 'image' }],
      },
      account,
    ),
    { format: 'post' },
  );
  assert.deepEqual(
    contract.providerOptions(
      {
        format: 'reel',
        options: { realisticAiVideo: true },
        media: [{ kind: 'video' }],
      },
      account,
    ),
    { format: 'reel', made_with_ai: true },
  );
  assert.deepEqual(
    contract.providerOptions(
      { format: 'reel', options: {}, media: [{ kind: 'video' }] },
      account,
    ),
    { format: 'reel' },
  );
});

test('accounts and multiple post types stay independent and retain per-type edits', async () => {
  const { setSocialAccount, setSocialPostType, selectedSocialAccounts } =
    await import('../lib/social-draft.ts');
  const { activeSocialDestinations } = await import('../lib/social-designs.ts');
  const account = { id: 'ig', name: 'Our Instagram', platform: 'instagram' };
  let c = setSocialAccount(blankCampaign(), account, true);
  assert.deepEqual(selectedSocialAccounts(c), ['ig']);
  c = setSocialPostType(c, account, 'story', true, 'story');
  assert.deepEqual(
    activeSocialDestinations(c).map((d) => d.placement),
    ['post', 'story'],
  );
  c.destinations[1].caption = 'A saved draft';
  c = setSocialPostType(c, account, 'post', false);
  const disabled = setSocialAccount(c, account, false);
  assert.equal(activeSocialDestinations(disabled).length, 0);
  c = setSocialAccount(disabled, account, true);
  assert.deepEqual(
    activeSocialDestinations(c).map((d) => d.placement),
    ['story'],
  );
  assert.equal(activeSocialDestinations(c)[0].caption, 'A saved draft');
  c = setSocialPostType(c, account, 'story', false);
  assert.deepEqual(selectedSocialAccounts(c), ['ig']);
  assert.equal(activeSocialDestinations(c).length, 0);
  c = setSocialPostType(c, account, 'story', true, 'unused');
  assert.equal(activeSocialDestinations(c)[0].id, 'story');
  assert.equal(c.destinations.length, 2);
  assert.equal(setSocialPostType(c, account, 'reel', true), c);
  const { campaignSchema } = await import('../lib/validation.ts');
  assert.deepEqual(campaignSchema.parse(c).shareDraft.accountIds, ['ig']);
});

test('video supports simultaneous feed, Story and Reel without duplicate destinations', async () => {
  const { setSocialAccount, setSocialPostType } =
    await import('../lib/social-draft.ts');
  const { activeSocialDestinations } = await import('../lib/social-designs.ts');
  let c = blankCampaign();
  c.shareDraft = {
    canvasIds: ['main'],
    uploads: [],
    mediaKind: 'video',
    schedules: [{ id: 'now', label: 'Now', at: null }],
  };
  const account = { id: 'fb', name: 'Our Facebook', platform: 'facebook' };
  c = setSocialAccount(c, account, true);
  for (const type of ['post', 'story', 'reel', 'story'])
    c = setSocialPostType(c, account, type, true);
  assert.deepEqual(
    activeSocialDestinations(c)
      .map((d) => d.placement)
      .sort(),
    ['post', 'reel', 'story'],
  );
  assert.equal(new Set(c.destinations.map((d) => d.id)).size, 3);
});

test('use current poster persists a requested frame and preserves the complete source', async () => {
  const {
    fitShareCanvas,
    selectShareCanvas,
    socialImageJobs,
    shareImageFrame,
  } = await import('../lib/social-designs.ts');
  const { canvasesFor } = await import('../lib/canvases.ts');
  const { campaignSchema } = await import('../lib/validation.ts');
  const c = blankCampaign();
  c.document.layers = [
    {
      id: 'poster',
      name: 'Poster',
      type: 'image',
      role: 'artwork',
      src: 'data:image/png;base64,iVBORw0KGgo=',
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      color: '#ffffff',
    },
  ];
  c.destinations = [
    {
      id: 'feed',
      accountId: 'ig',
      name: 'IG',
      platform: 'instagram',
      placement: 'post',
      format: 'portrait',
      caption: 'Keep my caption',
    },
  ];
  const next = fitShareCanvas(c, 'main', 'story');
  assert.equal(next.shareDraft.frameFormat, 'story');
  assert.equal(campaignSchema.parse(next).shareDraft.frameFormat, 'story');
  assert.deepEqual(next.document, c.document);
  assert.equal(next.destinations[0].caption, 'Keep my caption');
  const jobs = socialImageJobs(next);
  assert.ok(
    jobs.some((j) => j.frame.width === 1080 && j.frame.height === 1920),
  );
  assert.ok(
    jobs.some((j) => j.frame.width === 1080 && j.frame.height === 1350),
  );
  const destination = fitShareCanvas(next, 'main', 'landscape', 'feed');
  assert.equal(destination.destinations[0].frameFormat, 'landscape');
  assert.equal(destination.shareDraft.frameFormat, 'story');
  const canvas = canvasesFor(destination)[0];
  const frame = shareImageFrame(canvas, 'post', 'landscape');
  const fitted = fitSocialImage({ width: 1080, height: 1350 }, frame);
  assert.ok(
    fitted.x >= 0 &&
      fitted.y >= 0 &&
      fitted.x + fitted.width <= frame.width &&
      fitted.y + fitted.height <= frame.height,
  );
  assert.equal(
    selectShareCanvas(destination, 'main', 'feed').destinations[0].frameFormat,
    undefined,
  );
});

test('Media preserves the selected native aspect and exact poster when another shares its ratio', async () => {
  const { shareImageFrame, selectShareCanvas, socialImageJobs } =
    await import('../lib/social-designs.ts');
  const c = blankCampaign();
  const document = {
    ...c.document,
    layers: [
      {
        id: 'image',
        type: 'image',
        role: 'artwork',
        src: '/poster.png',
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      },
    ],
  };
  c.canvases = [
    { id: 'original', name: 'Original', format: 'story', document },
    {
      id: 'revised',
      name: 'Revised',
      format: 'story',
      document: { ...document, background: '#000000' },
    },
  ];
  c.activeCanvasId = 'original';
  c.canvasFormat = 'story';
  c.document = document;
  const selected = selectShareCanvas(c, 'original');
  assert.deepEqual(selected.shareDraft.canvasIds, ['original']);
  assert.deepEqual(shareImageFrame(c.canvases[0], 'post', undefined, true), {
    width: 1080,
    height: 1920,
  });
  assert.deepEqual(shareImageFrame(c.canvases[0], 'post'), {
    width: 1080,
    height: 1350,
  });
  const jobs = socialImageJobs(selected);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].canvas.id, 'original');
  assert.equal(jobs[0].frame.height, 1920);
  assert.deepEqual(
    selectShareCanvas(selected, 'revised').shareDraft.canvasIds,
    ['revised'],
  );
  assert.equal(selected.canvases[0].document, document);
  const mixed = {
    ...selected,
    canvases: [
      ...selected.canvases,
      { id: 'square', name: 'Square', format: 'square', document },
    ],
    shareDraft: { ...selected.shareDraft, canvasIds: ['original', 'square'] },
  };
  assert.deepEqual(
    socialImageJobs(mixed).map(({ canvas, frame }) => [
      canvas.id,
      frame.height,
    ]),
    [
      ['original', 1920],
      ['square', 1080],
    ],
  );
});

test('event analytics filter owned event, account and literal search before the 200-receipt page limit', async (t) => {
  const f = await fixture(t, ['instagram', 'x']);
  const batch = await enqueue(f);
  const match = batch.deliveries.find(
    (delivery) => delivery.account.id === f.accounts[1].id,
  );
  const payload = (await row(f, match.id)).payload;
  await f.pg.query(
    "UPDATE social_deliveries SET status='published',created_at='2026-01-01',published_at='2026-01-01',next_attempt_at='2031-01-01' WHERE batch_id=$1",
    [match.batchId],
  );
  await f.pg.query(
    "UPDATE social_deliveries SET payload=jsonb_set(payload,'{caption}',to_jsonb('Needle 100%_ match'::text)) WHERE id=$1",
    [match.id],
  );
  const otherEvent = crypto.randomUUID(),
    otherBatch = crypto.randomUUID();
  await f.pg.query(
    "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) SELECT $1,owner_id,'Other event',payload,revision,updated_at FROM campaigns WHERE id=$2",
    [otherEvent, f.design.id],
  );
  await f.pg.query(
    "INSERT INTO social_batches(id,owner_id,request_id,request_hash,design_id,source_revision,design_name,request_payload,sandbox) SELECT $1,owner_id,$1,request_hash,$2,source_revision,'Other event',request_payload,sandbox FROM social_batches WHERE id=$3",
    [otherBatch, otherEvent, batch.deliveries[0].batchId],
  );
  async function newer(batchId, account, caption) {
    const rows = Array.from({ length: 220 }, () => crypto.randomUUID());
    const body = JSON.stringify({
      ...payload,
      accountId: account.id,
      account,
      caption,
    });
    await f.pg.query(
      "INSERT INTO social_deliveries(id,batch_id,owner_id,payload,status,idempotency_key,created_at,published_at,next_attempt_at) SELECT id,$2,'owner',$3::jsonb,'published',id,'2026-09-01','2026-09-01','2031-01-01' FROM unnest($1::text[]) AS id",
      [rows, batchId, body],
    );
  }
  const read = (scope) =>
    asOwner(() =>
      publishing.socialAnalytics(
        '2020-01-01',
        '2030-01-01',
        undefined,
        undefined,
        undefined,
        scope,
      ),
    );
  await newer(otherBatch, f.accounts[0], 'Unrelated event');
  const global = await read();
  assert.equal(global.posts.length, 200);
  assert.ok(global.nextCursor);
  assert.equal(
    global.posts.some((post) => post.id === match.id),
    false,
  );
  assert.equal(
    'accounts' in global,
    false,
    'legacy owner-wide response remains compatible',
  );
  const event = await read({ eventId: f.design.id });
  assert.deepEqual(
    new Set(event.posts.map((post) => post.id)),
    new Set(batch.deliveries.map((post) => post.id)),
  );
  assert.equal(event.nextCursor, null);
  await newer(
    match.batchId,
    { ...f.accounts[0], name: 'Updated account' },
    'Same event, other account',
  );
  const account = await read({
    eventId: f.design.id,
    accountId: match.account.id,
  });
  assert.deepEqual(
    account.posts.map((post) => post.id),
    [match.id],
  );
  assert.deepEqual(
    new Set(account.accounts.map((choice) => choice.id)),
    new Set(f.accounts.map((choice) => choice.id)),
  );
  assert.equal(
    account.accounts.find((choice) => choice.id === f.accounts[0].id).name,
    'Updated account',
  );
  await newer(
    match.batchId,
    f.accounts[1],
    'Same event and account, unrelated caption',
  );
  const searched = await read({
    eventId: f.design.id,
    accountId: match.account.id,
    search: '  NEEDLE 100%_  ',
  });
  assert.deepEqual(
    searched.posts.map((post) => post.id),
    [match.id],
  );
  assert.equal(searched.nextCursor, null);
  assert.equal(searched.sandbox, true);
  assert.deepEqual(searched.posts[0].records, []);
  assert.equal(metricTotal(searched.posts, 'likes').value, null);
  const foreign = await runAsUser(team, () =>
    publishing.socialAnalytics(
      '2020-01-01',
      '2030-01-01',
      undefined,
      undefined,
      undefined,
      { eventId: f.design.id, accountId: match.account.id, search: 'needle' },
    ),
  );
  assert.deepEqual(foreign.posts, []);
  assert.deepEqual(foreign.accounts, []);
  await f.pg.query('UPDATE social_deliveries SET hidden_at=now() WHERE id=$1', [
    match.id,
  ]);
  assert.deepEqual(
    (await read({ eventId: f.design.id, search: 'needle' })).posts,
    [],
  );
  assert.equal(f.requests.length, 0, 'analytics never calls the provider');
});
