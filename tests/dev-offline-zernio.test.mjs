import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state, markDevOffline } from './fixtures/social-transport.mjs';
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
const { SHARE_PLATFORMS } = await import('../lib/social-platforms.ts');
const social = await import('../lib/social.ts');
const publishing = await import('../lib/social-publishing.ts');
const inbox = await import('../lib/social-inbox.ts');
const { accountInsights } = await import('../lib/social-insights.ts');
const { shareRecipients } = await import('../lib/zernio-whatsapp-share.ts');
const { handleZernio } = await import('../lib/dev-offline/zernio.ts');

const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const asOwner = (fn) => runAsUser(owner, fn);
const origin = 'http://localhost:3000';
const realFetch = globalThis.fetch;

async function offlineRuntime(t) {
  const { db, pg } = await testDatabase();
  state.db = db;
  const stored = new Map();
  const store = {
    read: async (key) => structuredClone(stored.get(key)),
    write: async (key, value) => void stored.set(key, structuredClone(value)),
  };
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    assert.equal(new URL(request.url).origin, 'https://zernio.com');
    return handleZernio(request, store);
  };
  const media = {
    id: crypto.randomUUID(),
    name: 'Poster.jpg',
    kind: 'image',
    contentType: 'image/jpeg',
    bytes: 1000,
    width: 1080,
    height: 1350,
  };
  state.env = {
    SOCIAL_PROVIDER: 'zernio',
    ZERNIO_API_KEY: 'offline-placeholder',
    SOCIAL_MEDIA_SIGNING_KEY: 'offline-signing'.repeat(4),
    PUBLISH_QUEUE: { send: async () => {} },
    FILES: {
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
    },
  };
  t.after(() => {
    globalThis.fetch = realFetch;
    state.db = null;
    state.env = {};
  });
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
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,bytes,state,lease_until) VALUES($1,'owner',1000,'ready',now())",
    [media.id],
  );
  return { pg, design, media };
}

const connect = (platform) =>
  asOwner(() =>
    social.connectSocialAccount(
      { platform, requestId: crypto.randomUUID(), returnTo: 'share' },
      origin,
    ),
  );

// Runs first, before markDevOffline(), so the flag is still off.
test('without the offline runtime, a local http connection link is still rejected', async (t) => {
  await offlineRuntime(t);
  await assert.rejects(connect('instagram'), /invalid connection link/);
  const listed = await asOwner(() => social.listSocialAccounts(true));
  assert.equal(listed.sandbox, false);
  assert.equal(social.socialSandbox(), false);
});

test('offline Zernio connects every Share platform, publishes, measures and deletes as sandbox', async (t) => {
  markDevOffline();
  const { pg, design, media } = await offlineRuntime(t);

  for (const platform of SHARE_PLATFORMS) {
    const { url } = await connect(platform);
    const back = new URL(url);
    assert.equal(back.origin, origin);
    assert.equal(back.searchParams.get('social_connected'), '1');
    assert.equal(back.hash, '#share');
  }
  const listed = await asOwner(() => social.listSocialAccounts(true));
  assert.equal(listed.sandbox, true);
  assert.equal(listed.publishing, true);
  assert.deepEqual(
    listed.accounts.map((a) => a.platform).sort(),
    [...SHARE_PLATFORMS].sort(),
  );
  assert.ok(
    listed.accounts.every(
      (a) => a.status === 'active' && a.name.startsWith('Sandbox '),
    ),
  );
  const byPlatform = Object.fromEntries(
    listed.accounts.map((a) => [a.platform, a]),
  );

  const [conversation] = (
    await asOwner(() => shareRecipients(byPlatform.whatsapp.id))
  ).choices;
  assert.ok(conversation);
  const target = (platform, options = {}) => ({
    id: byPlatform[platform].id,
    accountId: byPlatform[platform].id,
    format: 'post',
    caption: 'Event at Library.',
    captionBasis: eventFingerprint(design),
    media: [media],
    options,
  });
  const batch = await asOwner(() =>
    publishing.enqueuePublishing(
      {
        requestId: crypto.randomUUID(),
        designId: design.id,
        sourceRevision: 1,
        targets: [
          target('instagram'),
          target('discord', { destinationId: 'sandbox-general' }),
          target('whatsapp', { conversationId: conversation.id }),
        ],
        schedules: [{ id: 'announcement', label: 'Announcement', at: null }],
      },
      origin,
    ),
  );
  // Submit, then run the next due sync, which confirms WhatsApp delivery and
  // stores each post's metrics snapshot.
  for (const d of batch.deliveries)
    await publishing.processSocialDelivery(d.id);
  await pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second'",
  );
  for (const d of batch.deliveries)
    await publishing.processSocialDelivery(d.id);
  const sent = (await asOwner(() => publishing.readSocialBatch(batch.id)))
    .deliveries;
  assert.deepEqual(
    sent.map((d) => [d.account.platform, d.status, d.sandbox]).sort(),
    [
      ['discord', 'published', true],
      ['instagram', 'published', true],
      ['whatsapp', 'published', true],
    ],
  );
  const post = sent.find((d) => d.account.platform === 'instagram');
  assert.match(post.permalink, /^https:\/\/example\.com\/sandbox\//);

  const analytics = await asOwner(() =>
    publishing.socialAnalytics('2020-01-01', '2100-01-01'),
  );
  assert.equal(analytics.sandbox, true);
  const measured = analytics.posts.find((p) => p.id === post.id);
  assert.ok(measured.records.at(-1).metrics.impressions > 0);
  assert.ok(measured.records.at(-1).metrics.likes > 0);

  const comments = await asOwner(() => publishing.listSocialComments(post.id));
  assert.deepEqual(comments.comments, []);
  assert.ok(!comments.unavailable);
  const insights = await asOwner(() =>
    accountInsights(byPlatform.instagram.id, 7),
  );
  assert.deepEqual(insights.warnings, []);
  const thread = await asOwner(() =>
    inbox.inboxThread(byPlatform.whatsapp.profileId, conversation.id),
  );
  assert.equal(thread.canReply, true);
  assert.ok(thread.messages.some((m) => m.direction === 'outgoing'));

  // Instagram posts are not deletable through Zernio; Discord posts are.
  const removable = sent.find((d) => d.account.platform === 'discord');
  await asOwner(() =>
    publishing.actOnSocialDelivery(removable.id, 'delete', crypto.randomUUID()),
  );
  await publishing.processSocialDelivery(removable.id);
  await pg.query(
    "UPDATE social_deliveries SET next_attempt_at=now()-interval '1 second' WHERE id=$1",
    [removable.id],
  );
  await publishing.processSocialDelivery(removable.id);
  assert.equal(
    (await asOwner(() => publishing.readSocialDelivery(removable.id))).status,
    'deleted',
  );

  await asOwner(() =>
    social.disconnectSocialAccount(
      byPlatform.slack.profileId,
      crypto.randomUUID(),
    ),
  );
  assert.equal(
    (await asOwner(() => social.listSocialAccounts(true))).accounts.length,
    SHARE_PLATFORMS.length - 1,
  );
});

test('unknown offline Zernio endpoints answer 404 JSON', async () => {
  const store = { read: async () => undefined, write: async () => {} };
  const response = await handleZernio(
    new Request('https://zernio.com/api/v1/reddit-anything'),
    store,
  );
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /not available offline/);
});
