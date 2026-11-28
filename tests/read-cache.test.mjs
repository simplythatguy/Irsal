import assert from 'node:assert/strict';
import test from 'node:test';
import { ReadCache } from '../lib/read-cache.ts';
import { designCacheKey, readDesign } from '../lib/design-cache.ts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test('hover, click and return share one read, including an empty result', async () => {
  const cache = new ReadCache(),
    request = deferred();
  let calls = 0;
  const fetch = () => {
    calls++;
    return request.promise;
  };
  const hover = cache.read('design', fetch);
  const click = cache.read('design', fetch);
  request.resolve([]);
  assert.deepEqual(await hover, []);
  assert.equal(await click, await cache.read('design', fetch));
  assert.equal(calls, 1);
});

test('one subscriber leaving retains the shared fetch, and the last subscriber aborts it', async () => {
  const cache = new ReadCache(),
    request = deferred(),
    first = new AbortController(),
    second = new AbortController();
  let fetchSignal;
  const fetchValue = (signal) => {
    fetchSignal = signal;
    return request.promise;
  };
  const a = cache.read('subscribers', fetchValue, false, first.signal);
  const b = cache.read('subscribers', fetchValue, false, second.signal);
  const aAborted = assert.rejects(a, { name: 'AbortError' });
  const bAborted = assert.rejects(b, { name: 'AbortError' });
  await Promise.resolve();
  first.abort();
  assert.equal(fetchSignal?.aborted, false);
  await aAborted;
  second.abort();
  assert.equal(fetchSignal.aborted, true);
  await bAborted;
  request.resolve('obsolete');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cache.peek('subscribers'), undefined);
  assert.equal(
    await cache.read('subscribers', async () => 'replacement'),
    'replacement',
  );
});

test('a surviving subscriber receives the result after another consumer leaves', async () => {
  const cache = new ReadCache(),
    request = deferred(),
    leaving = new AbortController();
  let calls = 0,
    fetchSignal;
  const fetchValue = (signal) => {
    calls++;
    fetchSignal = signal;
    return request.promise;
  };
  const first = cache.read('shared', fetchValue, false, leaving.signal);
  const survivor = cache.read(
    'shared',
    fetchValue,
    false,
    new AbortController().signal,
  );
  const cancelled = assert.rejects(first, { name: 'AbortError' });
  await Promise.resolve();
  leaving.abort();
  await cancelled;
  assert.equal(fetchSignal.aborted, false);
  request.resolve({ owner: 'session-a' });
  assert.deepEqual(await survivor, { owner: 'session-a' });
  assert.equal(calls, 1);
  assert.deepEqual(cache.peek('shared'), { owner: 'session-a' });
});

test('prefetch retains a shared request when its only mounted subscriber leaves', async () => {
  for (const prefetchFirst of [true, false]) {
    const cache = new ReadCache(),
      request = deferred(),
      view = new AbortController();
    let fetchSignal,
      calls = 0;
    const fetchValue = (signal) => {
      calls++;
      fetchSignal = signal;
      return request.promise;
    };
    const prefetch = prefetchFirst ? cache.read('intent', fetchValue) : null;
    const mounted = cache.read('intent', fetchValue, false, view.signal);
    const retained = prefetch ?? cache.read('intent', fetchValue);
    const cancelled = assert.rejects(mounted, { name: 'AbortError' });
    await Promise.resolve();
    view.abort();
    await cancelled;
    assert.equal(fetchSignal.aborted, false);
    request.resolve([]);
    assert.deepEqual(await retained, []);
    assert.deepEqual(cache.peek('intent'), []);
    assert.equal(calls, 1);
  }
});

test('cached hits add no pending owner and an already cancelled scope never starts a read', async () => {
  const cache = new ReadCache(),
    scope = new AbortController();
  cache.remember('ready', { revision: 7 });
  let calls = 0;
  const fetchValue = async () => ++calls;
  assert.deepEqual(await cache.read('ready', fetchValue, false, scope.signal), {
    revision: 7,
  });
  scope.abort();
  await assert.rejects(cache.read('ready', fetchValue, false, scope.signal), {
    name: 'AbortError',
  });
  await assert.rejects(cache.read('cold', fetchValue, false, scope.signal), {
    name: 'AbortError',
  });
  assert.equal(calls, 0);
  assert.deepEqual(cache.peek('ready'), { revision: 7 });
});

test('a cancelled refresh preserves known content and cannot replace its successful successor', async () => {
  const cache = new ReadCache(),
    old = deferred(),
    scope = new AbortController();
  cache.remember('refresh', { revision: 1 });
  let fetchSignal;
  const pending = cache.read(
    'refresh',
    (signal) => {
      fetchSignal = signal;
      return old.promise;
    },
    true,
    scope.signal,
  );
  const cancelled = assert.rejects(pending, { name: 'AbortError' });
  await Promise.resolve();
  scope.abort();
  await cancelled;
  assert.equal(fetchSignal.aborted, true);
  assert.deepEqual(cache.peek('refresh'), { revision: 1 });
  assert.deepEqual(
    await cache.read('refresh', async () => ({ revision: 3 }), true),
    { revision: 3 },
  );
  old.resolve({ revision: 2 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(cache.peek('refresh'), { revision: 3 });
});

test('abandoned fetch failures are drained while current read errors retain known content', async () => {
  const cache = new ReadCache(),
    old = deferred(),
    scope = new AbortController();
  cache.remember('read', [1]);
  const abandoned = cache.read('read', () => old.promise, true, scope.signal);
  const cancelled = assert.rejects(abandoned, { name: 'AbortError' });
  await Promise.resolve();
  scope.abort();
  await cancelled;
  old.reject(Error('late transport failure'));
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(
    cache.read(
      'read',
      async () => {
        throw new DOMException('Transport interrupted', 'AbortError');
      },
      true,
    ),
    { name: 'AbortError' },
  );
  assert.deepEqual(cache.peek('read'), [1]);
  assert.deepEqual(await cache.read('read', async () => [2], true), [2]);
});

test('invalidation and session clear abort transport and reject without awaiting late completion', async () => {
  for (const remove of [
    (cache) => cache.invalidate('private:read'),
    (cache) => cache.invalidatePrefix('private:'),
    (cache) => cache.clear(),
  ]) {
    const cache = new ReadCache(),
      request = deferred();
    let fetchSignal;
    const pending = cache.read('private:read', (signal) => {
      fetchSignal = signal;
      return request.promise;
    });
    const invalidated = assert.rejects(pending, /This content changed/);
    await Promise.resolve();
    remove(cache);
    assert.equal(fetchSignal.aborted, true);
    await invalidated;
    cache.remember('private:read', { owner: 'current' });
    request.resolve({ owner: 'old' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(cache.peek('private:read'), { owner: 'current' });
  }
});

test('clearing a session prevents old callers from adopting content remembered by a later session', async () => {
  const cache = new ReadCache(),
    request = deferred();
  const pending = cache.read('private', () => request.promise);
  const invalidated = assert.rejects(pending, /This content changed/);
  cache.clear();
  cache.remember('private', { owner: 'new-session' });
  await invalidated;
  request.resolve({ owner: 'old-session' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(cache.peek('private'), { owner: 'new-session' });
});

test('value eviction preserves active request ownership and deduplication, while clear still aborts it', async () => {
  const cache = new ReadCache(1),
    request = deferred();
  let fetchSignal,
    calls = 0;
  const fetchValue = (signal) => {
    calls++;
    fetchSignal = signal;
    return request.promise;
  };
  const first = cache.read('evicted', fetchValue);
  await Promise.resolve();
  cache.remember('other', 1);
  const second = cache.read('evicted', fetchValue);
  assert.equal(fetchSignal.aborted, false);
  const firstInvalidated = assert.rejects(first, /This content changed/);
  const secondInvalidated = assert.rejects(second, /This content changed/);
  cache.clear();
  assert.equal(fetchSignal.aborted, true);
  await Promise.all([firstInvalidated, secondInvalidated]);
  request.resolve('late');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cache.peek('evicted'), undefined);
  assert.equal(calls, 1);
});

test('background failures retain content and failed first reads can retry', async () => {
  const cache = new ReadCache();
  cache.remember('posts', [1]);
  const failure = () => Promise.reject(new Error('offline'));
  await assert.rejects(cache.read('posts', failure, true), /offline/);
  assert.deepEqual(cache.peek('posts'), [1]);
  await assert.rejects(cache.read('cold', failure), /offline/);
  assert.equal(await cache.read('cold', async () => 2), 2);
});

test('a slow prefetched response cannot overwrite a completed save', async () => {
  const cache = new ReadCache(),
    request = deferred();
  const pending = cache.read('design', () => request.promise);
  cache.remember('design', { revision: 3, composerDraft: 'Saved words' });
  request.resolve({ revision: 2, composerDraft: '' });
  assert.equal((await pending).revision, 3);
  assert.equal(cache.peek('design').composerDraft, 'Saved words');
});

test('deletion and session reset prevent in-flight reads from refilling the cache', async () => {
  for (const remove of [
    (cache) => cache.invalidate('design'),
    (cache) => cache.invalidatePrefix('design'),
    (cache) => cache.clear(),
    (cache) => {
      cache.remember('design', { revision: 2 });
      cache.invalidate('design');
    },
  ]) {
    const cache = new ReadCache(),
      request = deferred();
    const pending = cache.read('design', () => request.promise);
    remove(cache);
    request.resolve({ revision: 1 });
    await assert.rejects(pending, /This content changed/);
    assert.equal(cache.peek('design'), undefined);
  }
});

test('private data is isolated between sessions and memory is bounded by recent use', () => {
  const first = new ReadCache(2),
    second = new ReadCache(2);
  first.remember('one', { owner: 'one' });
  assert.equal(second.peek('one'), undefined);
  first.remember('two', 2);
  first.peek('one');
  first.remember('three', 3);
  assert.equal(first.peek('two'), undefined);
  assert.equal(first.peek('one').owner, 'one');
});

test('navigation read churn cannot evict unsent drafts or pending operation identities', async () => {
  const cache = new ReadCache(2);
  const draft = {
    text: 'Keep this reply',
    requestId: 'pending-send',
    locked: true,
  };
  cache.rememberState('inbox-draft:account:thread', draft);
  cache.rememberState(
    'studio-route:publishing',
    '#publishing/calendar?day=2026-10-01',
  );
  for (let page = 0; page < 50; page++)
    await cache.read('/api/page/' + page, async () => ({ page }));
  assert.deepEqual(cache.peekState('inbox-draft:account:thread'), draft);
  assert.equal(
    cache.peekState('studio-route:publishing'),
    '#publishing/calendar?day=2026-10-01',
  );
  assert.equal(cache.peek('/api/page/0'), undefined);
  assert.equal(
    new ReadCache().peekState('inbox-draft:account:thread'),
    undefined,
  );
  cache.clear();
  assert.equal(cache.peekState('inbox-draft:account:thread'), undefined);
});

test('known newer revisions invalidate designs and a saved revision survives an older index', async (t) => {
  const cache = new ReadCache();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ id: 'one', revision: 3 });
  });
  cache.remember(designCacheKey('one'), { id: 'one', revision: 1 });
  assert.equal((await readDesign(cache, 'one', 2)).revision, 3);
  assert.equal((await readDesign(cache, 'one', 1)).revision, 3);
  assert.equal(calls, 1);
});

test('publishing invalidates analytics without throwing away saved designs', () => {
  const cache = new ReadCache();
  cache.remember('/api/social/analytics?range=one', []);
  cache.remember('/api/social/analytics?range=two', []);
  cache.remember(designCacheKey('one'), { revision: 3 });
  cache.invalidatePrefix('/api/social/analytics?');
  assert.equal(cache.peek('/api/social/analytics?range=one'), undefined);
  assert.equal(cache.peek('/api/social/analytics?range=two'), undefined);
  assert.equal(cache.peek(designCacheKey('one')).revision, 3);
});

test('a newer index cannot open a stale in-flight prefetch', async (t) => {
  const cache = new ReadCache(),
    request = deferred();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return calls === 1
      ? request.promise
      : Response.json({ id: 'one', revision: 2 });
  });
  const prefetch = readDesign(cache, 'one', 1);
  const open = readDesign(cache, 'one', 2);
  request.resolve(Response.json({ id: 'one', revision: 1 }));
  await prefetch;
  assert.equal((await open).revision, 2);
  assert.equal(calls, 2);
});
