import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { ReadCache } = await import('../lib/read-cache.ts');
const { createMonitoringAgentAdapter } =
  await import('../lib/monitoring-agent-adapter.ts');

function fixture(t) {
  const eventId = crypto.randomUUID(),
    otherEventId = crypto.randomUUID();
  const account = {
    id: 'zernio:012345678901234567890123',
    profileId: '012345678901234567890123',
    groupId: 'private-provider-profile',
    platform: 'instagram',
    name: 'Library account',
    provider: 'zernio',
    status: 'active',
    placementId: null,
  };
  const delivery = {
    id: crypto.randomUUID(),
    designId: eventId,
    designName: 'Workshop',
    campaignName: 'Library',
    account,
    options: { postType: 'post' },
    status: 'published',
    format: 'post',
    sandbox: true,
    caption: 'Library workshop',
    publishedAt: '2026-10-03T18:00:00Z',
    scheduledAt: null,
    createdAt: '2026-10-03T17:00:00Z',
    error: null,
    hiddenAt: null,
    records: [
      {
        recordedAt: '2026-10-03T20:00:00Z',
        metrics: { impressions: 14, likes: 0 },
      },
      {
        recordedAt: '2026-10-03T19:00:00Z',
        metrics: { impressions: 10, comments: 3 },
      },
    ],
    statsUnavailable: null,
  };
  const other = {
    ...delivery,
    id: crypto.randomUUID(),
    designId: otherEventId,
  };
  const comment = {
    id: 'comment-1',
    author: 'Sam',
    body: 'What time?',
    postedAt: '2026-10-03T19:00:00Z',
    likes: null,
    replies: [],
    actions: {
      token: 'PRIVATE_COMMENT_GRANT',
      reply: true,
      like: true,
      liked: false,
      hide: false,
      remove: false,
    },
  };
  const conversation = {
    id: 'conversation-1',
    accountId: account.profileId,
    name: 'Sam',
    platform: 'instagram',
    preview: 'What time?',
    sandbox: true,
    unread: null,
    status: 'active',
  };
  const contact = {
    id: 'contact-1',
    name: 'Sam',
    email: 'sam@example.test',
    tags: ['event'],
    notes: 'Supplied notes',
    subscribed: false,
    blocked: false,
  };
  const state = {
    accounts: [account],
    deliveries: [delivery, other],
    posts: [delivery, other],
    comments: [comment],
    inboxAccounts: [
      {
        id: account.profileId,
        platform: account.platform,
        name: account.name,
        sandbox: true,
      },
    ],
    conversations: [conversation],
    messages: [
      {
        text: 'What time?',
        direction: 'incoming',
        createdAt: '2026-10-03T19:00:00Z',
        status: null,
      },
    ],
    contacts: [contact],
    canReply: true,
    nextCursor: null,
    writeFailure: null,
    selectedEvent: eventId,
    now: Date.now(),
    override: null,
  };
  const calls = [],
    receipts = new Map(),
    cache = new ReadCache();
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const method = init.method ?? 'GET',
      parsed = new URL(url, 'https://local.invalid');
    const body = init.body ? JSON.parse(init.body) : undefined;
    const call = { url, method, body, signal: init.signal };
    calls.push(call);
    const override = await state.override?.(call);
    if (override !== undefined) return override;
    if (url.startsWith('/api/social/operations/')) {
      const receipt = receipts.get(parsed.pathname.split('/').at(-1));
      return Response.json(receipt ?? { error: 'No receipt' }, {
        status: receipt ? 200 : 404,
      });
    }
    if (method !== 'GET') {
      if (state.writeFailure === 'lost') throw new TypeError('Response lost');
      if (state.writeFailure === 'validation')
        return Response.json(
          { error: 'Exact review changed' },
          { status: 409 },
        );
      const receipt = {
        requestId: body.requestId,
        status: state.writeFailure === 'failed' ? 'failed' : 'accepted',
        error: state.writeFailure === 'failed' ? 'Provider rejected' : null,
      };
      receipts.set(body.requestId, receipt);
      return Response.json(receipt);
    }
    if (parsed.pathname === '/api/accounts')
      return Response.json({
        accounts: state.accounts,
        configured: true,
        publishing: true,
        sandbox: true,
      });
    if (parsed.pathname === '/api/social/destinations')
      return Response.json({
        choices: [
          {
            id: 'real-channel-1',
            name: 'Announcements',
            token: 'PRIVATE_CHOICE_TOKEN',
          },
        ],
        canPost: true,
      });
    if (parsed.pathname === '/api/publish')
      return Response.json({
        deliveries: state.deliveries,
        nextCursor: state.nextCursor,
      });
    if (parsed.pathname.endsWith('/comments'))
      return Response.json({
        comments: state.comments,
        nextPage: null,
        unavailable: null,
      });
    if (parsed.pathname.startsWith('/api/publish/'))
      return Response.json({
        delivery: state.deliveries.find(
          (post) => post.id === parsed.pathname.split('/').at(-1),
        ),
      });
    if (parsed.pathname === '/api/social/analytics')
      return Response.json({
        posts: state.posts,
        sandbox: true,
        nextCursor: state.nextCursor,
      });
    if (parsed.pathname === '/api/social/inbox')
      return Response.json(
        parsed.searchParams.has('conversation')
          ? {
              conversation,
              messages: state.messages,
              nextCursor: null,
              canReply: state.canReply,
              replyUnavailable: state.canReply ? null : 'Reply window closed',
              operations: [],
            }
          : {
              accounts: state.inboxAccounts,
              conversations: state.conversations,
              nextCursor: null,
              warnings: [],
            },
      );
    if (parsed.pathname === '/api/social/audience')
      return Response.json(
        parsed.searchParams.has('id')
          ? { item: contact, reviewHash: 'PRIVATE_CONTACT_REVISION' }
          : {
              accounts: state.accounts,
              accountId: account.id,
              items: state.contacts,
              nextSkip: null,
            },
      );
    throw Error('Unexpected mock URL: ' + url);
  });
  const context = {
    cache,
    eventId,
    getCurrentEventId: () => state.selectedEvent,
    now: () => state.now,
  };
  const adapter = createMonitoringAgentAdapter(context);
  const command = (tool, args) => ({
    tool,
    args,
    eventId,
    revision: 1,
    operationId: crypto.randomUUID(),
    userMessageId: 'saved-message',
    requiresConfirmation: tool === 'act_monitoring',
  });
  const execute = (
    cmd,
    confirmed = false,
    signal = new AbortController().signal,
  ) => adapter.execute(cmd, { confirmed, signal });
  const read = (section, targetId = null) =>
    execute(command('read_monitoring', { section, targetId }));
  const action = (action, targetId, text = null) =>
    command('act_monitoring', { action, targetId, text });
  const writes = () => calls.filter((call) => call.method !== 'GET');
  return {
    state,
    account,
    delivery,
    other,
    comment,
    contact,
    conversation,
    context,
    calls,
    receipts,
    read,
    action,
    execute,
    writes,
    command,
  };
}

test('owned account and channel IDs are real native targets; output excludes provider internals', async (t) => {
  const f = fixture(t);
  f.account.platform = 'discord';
  const list = await f.read('accounts');
  assert.equal(list.status, 'completed');
  assert.equal(list.data.accounts[0].id, f.account.id);
  assert.deepEqual(list.data.accounts[0].supportedPlacements, ['post']);
  const detail = await f.read('accounts', list.data.accounts[0].targetId);
  assert.deepEqual(detail.data.accounts[0].channels, [
    { id: 'real-channel-1', name: 'Announcements' },
  ]);
  assert.doesNotMatch(
    JSON.stringify(detail),
    /PRIVATE_|private-provider-profile/,
  );
  assert.equal(f.writes().length, 0);
});

test('receipts and metrics stay in exact event scope; cumulative snapshots preserve missing versus zero', async (t) => {
  const f = fixture(t);
  const deliveries = await f.read('deliveries');
  assert.deepEqual(
    deliveries.data.deliveries.map((row) => row.id),
    [f.delivery.id],
  );
  const query = new URL(
    f.calls.find((call) => call.url.startsWith('/api/publish?')).url,
    'https://local.invalid',
  );
  assert.equal(query.searchParams.get('design'), f.context.eventId);
  const metrics = await f.read('metrics');
  assert.equal(metrics.data.posts.length, 1);
  assert.deepEqual(metrics.data.posts[0].metrics, {
    impressions: 14,
    likes: 0,
    comments: null,
    shares: null,
    reposts: null,
  });
  assert.equal(metrics.data.posts[0].sandbox, true);
  assert.equal((await f.read('deliveries', f.other.id)).status, 'failed');
  assert.equal((await f.read('comments', f.other.id)).status, 'failed');
});

test('bounded metric/comment pages retain all rows within the provider page and reuse native cache', async (t) => {
  const f = fixture(t);
  f.state.posts = Array.from({ length: 15 }, (_, i) => ({
    ...f.delivery,
    id: `post-${i}`,
  }));
  const first = await f.read('metrics'),
    second = await f.read('metrics', first.data.nextTargetId);
  assert.equal(first.data.posts.length, 12);
  assert.equal(second.data.posts.length, 3);
  assert.equal(second.data.nextTargetId, null);
  assert.equal(
    new Set([...first.data.posts, ...second.data.posts].map((row) => row.id))
      .size,
    15,
  );
  assert.equal(
    f.calls.filter((call) => call.url.startsWith('/api/social/analytics?'))
      .length,
    1,
  );
  f.state.comments = Array.from({ length: 13 }, (_, i) => ({
    ...f.comment,
    id: `comment-${i}`,
  }));
  const comments = await f.read('comments', f.delivery.id),
    rest = await f.read('comments', comments.data.nextTargetId);
  assert.equal(rest.data.comments.length, 1);
  assert.equal(rest.data.nextTargetId, null);
  assert.doesNotMatch(
    JSON.stringify([comments, rest]),
    /PRIVATE_COMMENT_GRANT/,
  );
});

test('comment preflight performs no write and exact confirmation keeps grants outside model output', async (t) => {
  const f = fixture(t);
  const comments = await f.read('comments', f.delivery.id);
  const cmd = f.action(
    'reply_comment',
    comments.data.comments[0].targetId,
    'The supplied start time is 6 PM.',
  );
  const preview = await f.execute(cmd);
  assert.equal(preview.status, 'needs_confirmation');
  assert.match(preview.summary, /Sam/);
  assert.match(preview.summary, /6 PM/);
  assert.match(preview.summary, /Sandbox/);
  assert.doesNotMatch(JSON.stringify(preview), /PRIVATE_COMMENT_GRANT/);
  assert.equal(f.writes().length, 0);
  const sent = await f.execute(cmd, true);
  assert.equal(sent.status, 'accepted');
  assert.deepEqual(f.writes()[0].body, {
    requestId: cmd.operationId,
    token: 'PRIVATE_COMMENT_GRANT',
    action: 'reply',
    message: cmd.args.text,
  });
  assert.doesNotMatch(JSON.stringify(sent), /PRIVATE_COMMENT_GRANT/);
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal(f.writes().length, 1);
  assert.equal(f.context.cache.peek('comments:' + f.delivery.id), undefined);
});

test('confirmation requires stored review and rejects changed text, event, or expired review', async (t) => {
  const f = fixture(t);
  const target = (await f.read('comments', f.delivery.id)).data.comments[0]
    .targetId;
  const cmd = f.action('reply_comment', target, 'Exact reply');
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(
    (
      await f.execute(
        { ...cmd, args: { ...cmd.args, text: 'Different text' } },
        true,
      )
    ).status,
    'failed',
  );
  f.state.selectedEvent = f.other.designId;
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  f.state.selectedEvent = f.context.eventId;
  f.state.now += 6 * 60_000;
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal(f.writes().length, 0);
});

test('pin, unsupported reply, foreign targets, and closed messaging windows cannot be submitted', async (t) => {
  const f = fixture(t);
  assert.equal(
    (await f.execute(f.action('pin_comment', 'arbitrary'), true)).status,
    'unavailable',
  );
  assert.equal(
    (await f.execute(f.action('reply_comment', 'arbitrary', 'Text'))).status,
    'failed',
  );
  f.comment.actions.reply = false;
  const target = (await f.read('comments', f.delivery.id)).data.comments[0]
    .targetId;
  assert.equal(
    (await f.execute(f.action('reply_comment', target, 'Text'))).status,
    'failed',
  );
  f.state.canReply = false;
  const inbox = await f.read('inbox');
  assert.equal(
    (
      await f.execute(
        f.action('reply_message', inbox.data.conversations[0].targetId, 'Text'),
      )
    ).status,
    'failed',
  );
  assert.equal(f.writes().length, 0);
});

test('Inbox resolves composite Share account IDs to real native inbox IDs and is explicitly account-level', async (t) => {
  const f = fixture(t),
    connected = await f.read('accounts');
  const list = await f.read('inbox', connected.data.accounts[0].targetId);
  assert.equal(list.status, 'completed');
  assert.equal(list.data.scope, 'account');
  assert.ok(
    f.calls.some((call) => call.url.includes('account=' + f.account.profileId)),
  );
  const target = list.data.conversations[0].targetId;
  const thread = await f.read('inbox', target);
  assert.equal(thread.data.canReply, true);
  assert.match(thread.summary, /not linked exclusively/);
  const cmd = f.action('reply_message', target, 'Thanks, Sam.');
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  assert.equal(f.writes().length, 0);
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal(f.writes()[0].body.accountId, f.account.profileId);
  assert.equal(f.writes()[0].body.conversationId, f.conversation.id);
  assert.equal(f.writes()[0].body.message, 'Thanks, Sam.');
});

test('native sandbox Inbox accounts do not need an unrelated publishing account', async (t) => {
  const f = fixture(t);
  f.state.accounts = [];
  const list = await f.read('inbox'),
    selected = await f.read('inbox', list.data.accounts[0].targetId);
  assert.equal(selected.status, 'completed');
  assert.equal(selected.data.accounts[0].id, f.account.profileId);
});

test('contact changes are exact JSON fields with private revision guard and no assumed subscription', async (t) => {
  const f = fixture(t),
    contacts = await f.read('contacts');
  const detail = await f.read('contacts', contacts.data.contacts[0].targetId);
  assert.equal(detail.data.scope, 'account');
  assert.doesNotMatch(JSON.stringify(detail), /PRIVATE_CONTACT_REVISION/);
  const update = f.action(
    'save_contact',
    contacts.data.contacts[0].targetId,
    JSON.stringify({ notes: 'User supplied note', tags: ['workshop'] }),
  );
  const review = await f.execute(update);
  assert.equal(review.status, 'needs_confirmation');
  assert.match(review.summary, /User supplied note/);
  assert.doesNotMatch(review.summary, /PRIVATE_CONTACT_REVISION/);
  assert.equal(f.writes().length, 0);
  assert.equal((await f.execute(update, true)).status, 'accepted');
  assert.equal(f.writes()[0].method, 'PATCH');
  assert.equal(f.writes()[0].body.reviewHash, 'PRIVATE_CONTACT_REVISION');
  assert.deepEqual(f.writes()[0].body.changes, {
    notes: 'User supplied note',
    tags: ['workshop'],
  });
  const create = f.action(
    'save_contact',
    contacts.data.createTargetId,
    JSON.stringify({ name: 'Jo', email: 'jo@example.test' }),
  );
  assert.equal((await f.execute(create)).status, 'needs_confirmation');
  assert.equal(f.writes().length, 1);
  assert.equal((await f.execute(create, true)).status, 'accepted');
  assert.equal(f.writes()[1].body.subscribed, false);
  const remove = f.action('delete_contact', contacts.data.contacts[0].targetId);
  assert.match((await f.execute(remove)).summary, /Permanently delete contact/);
  assert.equal(f.writes().length, 2);
});

test('contact preflight rejects unsupported fields instead of silently changing intent', async (t) => {
  const f = fixture(t),
    contacts = await f.read('contacts');
  const update = f.action(
    'save_contact',
    contacts.data.contacts[0].targetId,
    '{"email":"new@example.test"}',
  );
  assert.equal((await f.execute(update)).status, 'failed');
  const create = f.action(
    'save_contact',
    contacts.data.createTargetId,
    '{"subscribed":true}',
  );
  assert.equal((await f.execute(create)).status, 'failed');
  assert.equal(f.writes().length, 0);
});

test('lost or rejected sends never automatically replay, even after another confirmed invocation', async (t) => {
  const f = fixture(t),
    target = (await f.read('comments', f.delivery.id)).data.comments[0]
      .targetId;
  const cmd = f.action('like_comment', target);
  await f.execute(cmd);
  f.state.writeFailure = 'lost';
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  f.state.writeFailure = null;
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal(f.writes().length, 1);
  const invalid = f.action('reply_comment', target, 'Exact reply');
  await f.execute(invalid);
  f.state.writeFailure = 'validation';
  assert.equal((await f.execute(invalid, true)).status, 'failed');
  assert.equal((await f.execute(invalid, true)).status, 'failed');
  assert.equal(f.writes().length, 2);
});

test('concurrent confirms dispatch once and a changed-command invocation cannot unlock the first submission', async (t) => {
  const f = fixture(t),
    target = (await f.read('comments', f.delivery.id)).data.comments[0]
      .targetId;
  const cmd = f.action('reply_comment', target, 'Exact reply');
  await f.execute(cmd);
  let release, entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  f.state.override = async (call) => {
    if (call.method === 'POST') {
      entered();
      await pending;
    }
  };
  const first = f.execute(cmd, true);
  await started;
  assert.equal(
    (await f.execute({ ...cmd, args: { ...cmd.args, text: 'Changed' } }, true))
      .status,
    'failed',
  );
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  release();
  assert.equal((await first).status, 'accepted');
  assert.equal(f.writes().length, 1);
});

test('an in-flight preflight reserves its operation identity before its reads complete', async (t) => {
  const f = fixture(t),
    target = (await f.read('comments', f.delivery.id)).data.comments[0]
      .targetId;
  const cmd = f.action('reply_comment', target, 'Exact reply');
  let release, entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  f.state.override = async (call) => {
    if (call.url === '/api/publish/' + f.delivery.id) {
      entered();
      await waiting;
    }
  };
  const first = f.execute(cmd);
  await started;
  assert.equal(
    (await f.execute({ ...cmd, args: { ...cmd.args, text: 'Other reply' } }))
      .status,
    'failed',
  );
  release();
  assert.equal((await first).status, 'needs_confirmation');
  assert.equal((await f.execute(cmd, true)).status, 'accepted');
  assert.equal(f.writes()[0].body.message, 'Exact reply');
  assert.equal(f.writes().length, 1);
});

test('abort or event switch while receipt check is pending prevents native dispatch', async (t) => {
  const f = fixture(t),
    target = (await f.read('comments', f.delivery.id)).data.comments[0]
      .targetId;
  const cmd = f.action('like_comment', target);
  await f.execute(cmd);
  const controller = new AbortController();
  f.state.override = async (call) => {
    if (call.url.startsWith('/api/social/operations/')) controller.abort();
  };
  assert.equal(
    (await f.execute(cmd, true, controller.signal)).status,
    'cancelled',
  );
  assert.equal(f.writes().length, 0);
  f.state.override = async (call) => {
    if (call.url.startsWith('/api/social/operations/'))
      f.state.selectedEvent = f.other.designId;
  };
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal(f.writes().length, 0);
});

test('provider read errors stay errors and existing operation IDs are never reused for a new send', async (t) => {
  const f = fixture(t);
  f.state.override = async (call) =>
    call.url.startsWith('/api/social/analytics?')
      ? Response.json({ error: 'Provider unavailable' }, { status: 503 })
      : undefined;
  const failed = await f.read('metrics');
  assert.equal(failed.status, 'failed');
  assert.match(failed.summary, /Provider unavailable/);
  assert.equal(failed.data, undefined);
  f.state.override = null;
  const cmd = f.action(
    'like_comment',
    (await f.read('comments', f.delivery.id)).data.comments[0].targetId,
  );
  await f.execute(cmd);
  f.receipts.set(cmd.operationId, {
    requestId: cmd.operationId,
    status: 'queued',
    error: null,
  });
  const existing = await f.execute(cmd, true);
  assert.equal(existing.status, 'accepted');
  assert.match(existing.summary, /did not submit/);
  assert.deepEqual(await f.execute(cmd, true), existing);
  assert.equal(f.writes().length, 0);
});

for (const [action, nativeAction] of [
  ['unlike_comment', 'unlike'],
  ['hide_comment', 'hide'],
  ['delete_comment', 'delete'],
])
  test(`${action} advertises only native support and retains opaque grant and concrete confirmation`, async (t) => {
    const f = fixture(t);
    f.comment.actions.liked = true;
    f.comment.actions.hide = true;
    f.comment.actions.remove = true;
    const read = await f.read('comments', f.delivery.id);
    assert.ok(read.data.comments[0].supportedActions.includes(action));
    assert.ok(!read.data.comments[0].supportedActions.includes('pin_comment'));
    const cmd = f.action(action, read.data.comments[0].targetId);
    assert.equal((await f.execute(cmd, true)).status, 'failed');
    const preview = await f.execute(cmd);
    assert.equal(preview.status, 'needs_confirmation');
    assert.match(preview.summary, /Sam/);
    assert.match(preview.summary, /What time/);
    assert.doesNotMatch(preview.summary, /PRIVATE_|[a-f\d]{8}-[a-f\d-]{27}/i);
    assert.equal(f.writes().length, 0);
    assert.equal((await f.execute(cmd, true)).status, 'accepted');
    assert.deepEqual(f.writes()[0].body, {
      requestId: cmd.operationId,
      token: 'PRIVATE_COMMENT_GRANT',
      action: nativeAction,
      ...(nativeAction === 'delete' ? { confirmed: true } : {}),
    });
  });

test('changed comment content/capabilities and event revision invalidate a prepared moderation action', async (t) => {
  const f = fixture(t);
  f.comment.actions.remove = true;
  const target = (await f.read('comments', f.delivery.id)).data.comments[0]
    .targetId;
  const cmd = f.action('delete_comment', target);
  assert.equal((await f.execute(cmd)).status, 'needs_confirmation');
  f.comment.body = 'Changed audience message';
  assert.equal((await f.execute(cmd, true)).status, 'failed');
  assert.equal(f.writes().length, 0);
  const next = f.action('delete_comment', target);
  assert.equal((await f.execute(next)).status, 'needs_confirmation');
  f.comment.actions.remove = false;
  assert.equal((await f.execute(next, true)).status, 'failed');
  f.comment.actions.remove = true;
  const revision = f.action('delete_comment', target);
  f.context.getCurrentRevision = () => 1;
  assert.equal((await f.execute(revision)).status, 'needs_confirmation');
  f.context.getCurrentRevision = () => 2;
  assert.equal((await f.execute(revision, true)).status, 'failed');
  assert.equal(f.writes().length, 0);
});
