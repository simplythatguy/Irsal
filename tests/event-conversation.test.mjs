import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadCache } from '../lib/read-cache.ts';
import {
  mergeEventConversation,
  mergeStoredEventMessages,
  studioAgentReplyId,
  voiceTaskResults,
} from '../lib/event-conversation.ts';
import { EventConversationHistory } from '../lib/event-conversation-history.ts';
import {
  eventConversationKey,
  invalidateEventConversation,
  prefetchEventConversation,
  readEventConversationPage,
} from '../lib/event-conversation-client.ts';

const message = (i, extra = {}) => ({
  id: 'turn-' + i,
  role: i % 2 ? 'user' : 'assistant',
  text: 'Turn ' + i,
  ...extra,
});
const messages = (start, end, stored = true) =>
  Array.from({ length: end - start + 1 }, (_, i) =>
    message(start + i, stored ? { position: String(start + i) } : {}),
  );
const page = (
  start,
  end,
  nextCursor = null,
  revision = 1,
  eventId = 'event',
) => ({ eventId, revision, messages: messages(start, end), nextCursor });
const response = (value, status = 200) => Response.json(value, { status });
const ids = (items) => items.map((item) => item.id);
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
function mockFetch(t, handler) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.ok(!init.method || init.method === 'GET');
    assert.equal(init.body, undefined);
    calls.push(String(url));
    return handler(
      new URL(String(url), 'https://studio.example'),
      calls.length,
    );
  });
  return calls;
}

test('voice task results keep their exact native receipt separate from ordinary speech', () => {
  const user = message(1, { source: 'voice' });
  const receipt = message(2, {
    id: studioAgentReplyId(user.id),
    source: 'voice',
    text: 'The native action could not finish.',
    canvasIds: ['poster'],
  });
  const spoken = message(4, {
    source: 'voice',
    text: 'That action could not finish.',
  });
  const run = {
    id: user.id,
    eventId: 'event',
    userMessageId: user.id,
    source: 'voice',
  };
  const transcript = [user, receipt, spoken];
  const result = voiceTaskResults('event', transcript, [run]);
  assert.equal(result.get(run.id), receipt);
  assert.deepEqual(
    [...result.values()].map((item) => item.id),
    [receipt.id],
  );
  assert.deepEqual(
    transcript,
    [user, receipt, spoken],
    'Stored history is not changed',
  );
  assert.deepEqual(result.get(run.id).canvasIds, ['poster']);
  assert.equal(studioAgentReplyId('x'.repeat(80)), 'x'.repeat(60) + '-reply');
});

test('missing or differently scoped voice ownership leaves the native reply in conversation', () => {
  const user = message(1, { source: 'voice' });
  const receipt = message(2, {
    id: studioAgentReplyId(user.id),
    source: 'voice',
  });
  const run = {
    id: user.id,
    eventId: 'event',
    userMessageId: user.id,
    source: 'voice',
  };
  for (const [transcript, runs] of [
    [[user, receipt], []],
    [[receipt], [run]],
    [[user, receipt], [{ ...run, eventId: 'another-event' }]],
    [[user, receipt], [{ ...run, source: 'text' }]],
    [[user, { ...receipt, source: 'text' }], [run]],
    [[user, { ...receipt, id: 'unrelated-voice-answer' }], [run]],
  ])
    assert.equal(voiceTaskResults('event', transcript, runs).size, 0);
});

test('merge places bounded local prefixes before history, keeps pending voice/image results, and deduplicates immutable IDs', () => {
  const saved = messages(51, 100);
  const pending = message(101, {
    source: 'voice',
    canvasIds: ['poster'],
    attachments: [{ url: '/api/assets/local-image', name: 'Upload' }],
  });
  const local = [...messages(1, 100, false), pending];
  local[80].text = 'Cannot overwrite saved content';
  const merged = mergeEventConversation(saved, local);
  assert.deepEqual(ids(merged), ids([...messages(1, 100), pending]));
  assert.equal(merged[80].text, 'Turn 81');
  assert.deepEqual(merged.at(-1), pending);
  assert.deepEqual(local.at(-1), pending);
  assert.equal(saved.length, 50);
  assert.equal(mergeEventConversation(saved, [pending, pending]).length, 51);
  assert.deepEqual(
    ids(
      mergeEventConversation(
        [message(1), message(4)],
        [message(1), message(2), message(3), message(4), message(5)],
      ),
    ),
    ids(messages(1, 5)),
  );
});

test('archive merge uses bigint order without timestamps and refreshes removed image references', () => {
  const a = message(1, {
    position: '9007199254740993',
    canvasIds: ['removed'],
  });
  const b = message(2, { position: '9007199254740994' });
  const c = message(3, { position: '9007199254740995' });
  const merged = mergeStoredEventMessages([a, c], [b, { ...a, canvasIds: [] }]);
  assert.deepEqual(ids(merged), ids([a, b, c]));
  assert.deepEqual(merged[0].canvasIds, []);
  assert.equal(a.canvasIds[0], 'removed');
});

test('intent prefetch and receiving read reuse exact session/Event/revision pages, using GET only', async (t) => {
  const cache = new ReadCache();
  const calls = mockFetch(t, () => response(page(1, 2)));
  prefetchEventConversation(cache, 'draft');
  prefetchEventConversation(cache, 'example');
  prefetchEventConversation(cache, 'event', 1);
  const result = await readEventConversationPage(cache, 'event', 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^\/api\/designs\/event\/messages\?limit=50$/);
  const reader = new EventConversationHistory(cache, 'event', 1);
  assert.deepEqual(reader.snapshot().messages, result.messages);
  await reader.loadLatest();
  assert.equal(calls.length, 1);
  assert.equal(cache.peek(eventConversationKey('event', 2)), undefined);
  assert.equal(
    new EventConversationHistory(new ReadCache(), 'event', 1, reader).snapshot()
      .messages.length,
    0,
  );
  assert.equal(
    new EventConversationHistory(cache, 'other-event', 1, reader).snapshot()
      .messages.length,
    0,
  );
});

test('foreign/stale read responses fail before entering the receiving cache', async (t) => {
  const cache = new ReadCache();
  let returned = page(1, 2, null, 1, 'foreign');
  mockFetch(t, () => response(returned));
  await assert.rejects(
    readEventConversationPage(cache, 'event', 1),
    /conversation changed/,
  );
  assert.equal(cache.peek(eventConversationKey('event', 1)), undefined);
  returned = page(1, 2, null, 1);
  await assert.rejects(
    readEventConversationPage(cache, 'event', 2),
    /conversation changed/,
  );
  returned = { ...page(1, 2, null, 2), messages: [message(1)] };
  await assert.rejects(
    readEventConversationPage(cache, 'event', 2),
    /conversation changed/,
  );
  assert.equal(cache.peek(eventConversationKey('event', 2)), undefined);
});

test('Event deletion and authenticated session reset reject slow cached responses', async (t) => {
  for (const invalidate of [
    (cache) => invalidateEventConversation(cache, 'event'),
    (cache) => cache.clear(),
  ]) {
    const cache = new ReadCache();
    const slow = deferred();
    const mock = t.mock.method(globalThis, 'fetch', () => slow.promise);
    const reading = readEventConversationPage(cache, 'event', 1);
    await tick();
    invalidate(cache);
    slow.resolve(response(page(1, 2)));
    await assert.rejects(reading, /content changed/);
    assert.equal(cache.peek(eventConversationKey('event', 1)), undefined);
    mock.mock.restore();
  }
});

test('older reads skip overlapping local turns, preserve order, and never replace pending messages', async (t) => {
  const cache = new ReadCache();
  const calls = mockFetch(t, (url) => {
    const cursor = url.searchParams.get('before');
    return response(
      cursor === 'before-101'
        ? page(51, 100, 'before-51')
        : cursor === 'before-51'
          ? page(1, 50)
          : page(101, 150, 'before-101'),
    );
  });
  const reader = new EventConversationHistory(cache, 'event', 1);
  await reader.loadLatest();
  const local = [
    ...messages(51, 150, false),
    message(151, { source: 'voice' }),
  ];
  let anchors = 0;
  const stop = reader.observeChanges(() => anchors++);
  await reader.loadOlder(new Set(ids(local)));
  stop();
  assert.equal(calls.length, 3);
  assert.equal(reader.snapshot().messages.length, 150);
  assert.equal(reader.snapshot().nextCursor, null);
  assert.equal(reader.snapshot().loading, null);
  assert.equal(new Set(ids(reader.snapshot().messages)).size, 150);
  assert.deepEqual(
    ids(mergeEventConversation(reader.snapshot().messages, local)),
    ids(messages(1, 151)),
  );
  assert.ok(anchors >= 2);
});

test('a changed Event, revision, or cancelled reader cannot adopt an old in-flight page', async (t) => {
  const cache = new ReadCache();
  cache.remember(eventConversationKey('event', 1), page(51, 100, 'older'));
  const slow = deferred();
  mockFetch(t, () => slow.promise);
  const first = new EventConversationHistory(cache, 'event', 1);
  const pending = first.loadOlder();
  await tick();
  first.cancel();
  const changedEvent = new EventConversationHistory(cache, 'other', 1, first);
  const changedRevision = new EventConversationHistory(
    cache,
    'event',
    2,
    first,
  );
  slow.resolve(response(page(1, 50)));
  await pending;
  assert.deepEqual(changedEvent.snapshot().messages, []);
  assert.deepEqual(
    ids(changedRevision.snapshot().messages),
    ids(messages(51, 100)),
  );
  assert.deepEqual(ids(first.snapshot().messages), ids(messages(51, 100)));
  assert.equal(
    cache.peek(eventConversationKey('event', 2, 'older')),
    undefined,
  );
});

test('known content remains during errors and Retry retries the failed newest read instead of older history', async (t) => {
  const cache = new ReadCache();
  cache.remember(eventConversationKey('event', 1), page(51, 100, 'older'));
  const previous = new EventConversationHistory(cache, 'event', 1);
  let fail = true;
  const calls = mockFetch(t, () =>
    fail
      ? response({ error: 'Offline' }, 503)
      : response(page(52, 101, 'older-52', 2)),
  );
  const reader = new EventConversationHistory(cache, 'event', 2, previous);
  await reader.loadLatest();
  assert.equal(reader.snapshot().error, 'Offline');
  assert.equal(reader.snapshot().messages.length, 50);
  assert.equal(reader.snapshot().loading, null);
  fail = false;
  await reader.retry();
  assert.equal(reader.snapshot().error, '');
  assert.equal(reader.snapshot().messages.at(-1).id, 'turn-101');
  assert.ok(calls.every((url) => !url.includes('before=')));
});

test('older errors retain the exact retry cursor and do not pretend history ended', async (t) => {
  const cache = new ReadCache();
  cache.remember(eventConversationKey('event', 1), page(51, 100, 'older'));
  let fail = true;
  const calls = mockFetch(t, () =>
    fail ? response({ error: 'Offline' }, 503) : response(page(1, 50)),
  );
  const reader = new EventConversationHistory(cache, 'event', 1);
  await reader.loadOlder();
  assert.equal(reader.snapshot().error, 'Offline');
  assert.equal(reader.snapshot().nextCursor, 'older');
  assert.equal(reader.snapshot().messages.length, 50);
  fail = false;
  await reader.retry();
  assert.equal(reader.snapshot().error, '');
  assert.equal(reader.snapshot().nextCursor, null);
  assert.equal(reader.snapshot().messages.length, 100);
  assert.ok(calls.every((url) => url.includes('before=older')));
});

test('a remote burst larger than a page leaves intervening turns reachable and sorted', async (t) => {
  const cache = new ReadCache();
  cache.remember(eventConversationKey('event', 1), page(1, 50));
  const previous = new EventConversationHistory(cache, 'event', 1);
  mockFetch(t, (url) => {
    const cursor = url.searchParams.get('before');
    return response(
      cursor === '151'
        ? page(101, 150, '101', 2)
        : cursor === '101'
          ? page(51, 100, '51', 2)
          : cursor === '51'
            ? page(1, 50, null, 2)
            : page(151, 200, '151', 2),
    );
  });
  const reader = new EventConversationHistory(cache, 'event', 2, previous);
  await reader.loadLatest();
  assert.equal(reader.snapshot().messages.length, 100);
  while (reader.snapshot().nextCursor) await reader.loadOlder();
  assert.deepEqual(ids(reader.snapshot().messages), ids(messages(1, 200)));
});

test('warm empty history uses its own completed cursor and page caches stay bounded', async () => {
  const cache = new ReadCache(2);
  cache.remember(eventConversationKey('event', 1), page(1, 3, 'older'));
  const previous = new EventConversationHistory(cache, 'event', 1);
  cache.remember(eventConversationKey('event', 2), page(1, 3, null, 2));
  const next = new EventConversationHistory(cache, 'event', 2, previous);
  assert.equal(next.snapshot().nextCursor, null);
  for (let i = 3; i < 12; i++)
    cache.remember(eventConversationKey('event', i), page(1, 3, null, i));
  assert.equal(cache.peek(eventConversationKey('event', 2)), undefined);
  assert.equal(cache.peek(eventConversationKey('event', 11)).revision, 11);
});

test('prepending history preserves the visible anchor with or without native browser anchoring', async () => {
  const { captureConversationAnchor, restoreConversationAnchor } =
    await import('../lib/event-conversation-scroll.ts');
  function viewport() {
    const node = {
      scrollTop: 125,
      scrollHeight: 600,
      getBoundingClientRect: () => ({ top: 40 }),
    };
    const offsets = [0, 100, 200, 300];
    node.querySelectorAll = () =>
      offsets.map((offset, index) => ({
        dataset: { messageId: 'message-' + index },
        getBoundingClientRect: () => ({
          top: 40 + offset - node.scrollTop,
          bottom: 40 + offset + 100 - node.scrollTop,
        }),
      }));
    return { node, offsets };
  }
  for (const browserAnchored of [false, true]) {
    const { node, offsets } = viewport();
    const anchor = captureConversationAnchor(node);
    assert.equal(anchor.id, 'message-1');
    assert.equal(anchor.offset, -25);
    offsets.forEach((offset, index) => {
      offsets[index] = offset + 420;
    });
    // New messages at the bottom add height too, but must not affect this anchor.
    node.scrollHeight += 520;
    if (browserAnchored) node.scrollTop += 420;
    restoreConversationAnchor(node, anchor);
    assert.equal(node.scrollTop, 545);
    assert.equal(captureConversationAnchor(node).offset, -25);
  }
  const { node } = viewport();
  // Capture the user's current position at completion, not where the request began.
  node.scrollTop = 225;
  assert.equal(captureConversationAnchor(node).id, 'message-2');
});
