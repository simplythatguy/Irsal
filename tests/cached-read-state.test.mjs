import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadCache } from '../lib/read-cache.ts';
import { initializeCachedRead } from '../lib/cached-read-state.ts';
import {
  hookHost,
  loadModule,
  readTransport,
} from './fixtures/read-state-harness.mjs';

function mountedRead(cache = new ReadCache(), transport = readTransport()) {
  const host = hookHost();
  const { useCachedRead } = loadModule('hooks/use-cached-read.ts', {
    react: host.hooks,
    '@/components/studio/read-cache': { useReadCache: () => cache },
    '@/lib/client': { api: transport.api },
    '@/lib/cached-read-state': { initializeCachedRead },
  });
  const fixture = {
    cache,
    host,
    ...transport,
    url: '/api/events/one/guests?search=old',
    enabled: true,
    render() {
      return host.render(() => useCachedRead(fixture.url, fixture.enabled));
    },
  };
  fixture.render();
  return fixture;
}

test('native assistant saves update a mounted read and reject an older response', async () => {
  const f = mountedRead();
  await f.host.flush();
  const pending = f.requests[0];
  f.cache.remember(f.url, { revision: 2, guests: ['saved by Chat'] });
  await f.host.flush();
  assert.equal(pending.signal.aborted, true);
  assert.deepEqual(f.host.output.data, {
    revision: 2,
    guests: ['saved by Chat'],
  });
  pending.resolve({ revision: 1, guests: [] });
  await f.host.flush();
  assert.equal(f.host.output.data.revision, 2);
  assert.equal(f.host.output.busy, false);
  f.host.unmount();
});

test('native invalidation refreshes mounted filtered reads while keeping known content', async () => {
  const f = mountedRead();
  await f.host.flush();
  f.requests[0].resolve({ guests: ['known'] });
  await f.host.flush();
  f.cache.invalidatePrefix('/api/events/one/guests');
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: ['known'] });
  assert.equal(f.requests.length, 2);
  f.requests[1].resolve({ guests: ['updated'] });
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: ['updated'] });
  f.cache.clear();
  await f.host.flush();
  assert.equal(f.host.output.data, null);
  assert.equal(f.requests.length, 2);
  f.host.unmount();
});

test('activating an already mounted view consumes a completed intent read before showing loading', async () => {
  const cache = new ReadCache();
  const url = '/api/social/insights?days=30';
  const inactive = initializeCachedRead(cache, url, false);
  assert.equal(inactive.data, null);
  const prepared = { daily: [], accounts: [{ id: 'owned' }] };
  await cache.read(url, async () => prepared);
  const active = initializeCachedRead(cache, url, true, inactive);
  assert.equal(active.data, prepared);
  assert.equal(active.busy, false);
});

test('a different read scope starts from its exact cache and cannot inherit unrelated rows', () => {
  const cache = new ReadCache();
  cache.remember('period:30', { days: 30 });
  const prior = initializeCachedRead(cache, 'period:30', true);
  const unknown = initializeCachedRead(cache, 'period:7', true, prior);
  assert.equal(unknown.data, null);
  assert.equal(unknown.busy, true);
  const prepared = { days: 7 };
  cache.remember('period:7', prepared);
  assert.equal(
    initializeCachedRead(cache, 'period:7', true, prior).data,
    prepared,
  );
});

test('known content survives eviction on return, while a newer prepared result takes precedence', () => {
  const cache = new ReadCache();
  const old = { revision: 1 };
  cache.remember('same-view', old);
  const previous = initializeCachedRead(cache, 'same-view', false);
  cache.invalidate('same-view');
  assert.equal(
    initializeCachedRead(cache, 'same-view', true, previous).data,
    old,
  );
  const newer = { revision: 2 };
  cache.remember('same-view', newer);
  assert.equal(
    initializeCachedRead(cache, 'same-view', true, previous).data,
    newer,
  );
  for (const value of [false, 0, '']) {
    cache.remember('empty', value);
    assert.equal(initializeCachedRead(cache, 'empty', true).busy, false);
  }
});

test('scope changes abort obsolete fetches and old successes or failures cannot refill the cache or current rows', async () => {
  const f = mountedRead();
  await f.host.flush();
  const old = f.requests[0];
  const oldUrl = f.url;
  f.url = '/api/events/one/guests?search=new';
  f.render();
  await f.host.flush();
  assert.equal(old.signal.aborted, true);
  assert.equal(f.host.output.data, null);
  f.requests[1].resolve({ guests: ['current'] });
  await f.host.flush();
  old.resolve({ guests: ['obsolete'] });
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: ['current'] });
  assert.equal(f.cache.peek(oldUrl), undefined);
  f.host.unmount();
});

test('two mounted hooks share transport, and one unmount does not cancel the remaining hook', async () => {
  const cache = new ReadCache(),
    transport = readTransport();
  const first = mountedRead(cache, transport),
    second = mountedRead(cache, transport);
  await first.host.flush();
  await second.host.flush();
  assert.equal(transport.requests.length, 1);
  first.host.unmount();
  await first.host.flush();
  assert.equal(transport.requests[0].signal.aborted, false);
  transport.requests[0].resolve({ guests: ['shared'] });
  await second.host.flush();
  assert.deepEqual(second.host.output.data, { guests: ['shared'] });
  assert.equal(second.host.output.error, '');
  second.host.unmount();
});

test('all hooks leaving aborts the shared GET and an abandoned rejection is drained', async () => {
  const cache = new ReadCache(),
    transport = readTransport();
  const first = mountedRead(cache, transport),
    second = mountedRead(cache, transport);
  await first.host.flush();
  first.host.unmount();
  second.host.unmount();
  assert.equal(transport.requests[0].signal.aborted, true);
  transport.requests[0].reject(Error('Late request failure'));
  await first.host.flush();
  await second.host.flush();
  assert.equal(cache.peek(first.url), undefined);
  assert.equal(first.host.output.error, '');
  assert.equal(second.host.output.error, '');
});

test('an intent prefetch retains the shared request after a hook changes scope', async () => {
  const cache = new ReadCache(),
    transport = readTransport();
  const url = '/api/events/one/guests?search=old';
  const intent = cache.read(url, (signal) => transport.api(url, { signal }));
  const f = mountedRead(cache, transport);
  await f.host.flush();
  f.url = '/api/events/two/guests';
  f.render();
  await f.host.flush();
  assert.equal(transport.requests[0].signal.aborted, false);
  transport.requests[0].resolve({ guests: ['prepared'] });
  assert.deepEqual(await intent, { guests: ['prepared'] });
  transport.requests[1].resolve({ guests: [] });
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: [] });
  assert.deepEqual(cache.peek(url), { guests: ['prepared'] });
  f.host.unmount();
});

test('manual refreshes cancel superseded reads, retain known rows, and unmount releases the manual request', async () => {
  const cache = new ReadCache();
  const url = '/api/events/one/guests?search=old';
  cache.remember(url, { guests: ['known'] });
  const f = mountedRead(cache);
  await f.host.flush();
  assert.equal(f.requests.length, 0);
  const first = f.host.output.load(true);
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: ['known'] });
  const second = f.host.output.load(true);
  await f.host.flush();
  assert.equal(f.requests[0].signal.aborted, true);
  f.requests[1].resolve({ guests: ['saved-current'] });
  await Promise.all([first, second]);
  await f.host.flush();
  f.requests[0].resolve({ guests: ['late-old'] });
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: ['saved-current'] });
  assert.equal(f.host.output.error, '');
  const last = f.host.output.load(true);
  await f.host.flush();
  f.host.unmount();
  assert.equal(f.requests[2].signal.aborted, true);
  await last;
  f.requests[2].reject(new DOMException('Aborted', 'AbortError'));
  await f.host.flush();
  assert.deepEqual(cache.peek(url), { guests: ['saved-current'] });
});

test('disabling and leaving before the effect microtask release ownership without a new request', async () => {
  const immediate = mountedRead();
  immediate.host.unmount();
  await immediate.host.flush();
  assert.equal(immediate.requests.length, 0);
  const f = mountedRead();
  await f.host.flush();
  f.enabled = false;
  f.render();
  assert.equal(f.requests[0].signal.aborted, true);
  f.requests[0].resolve({ guests: ['obsolete'] });
  await f.host.flush();
  f.enabled = true;
  f.render();
  await f.host.flush();
  assert.equal(f.requests.length, 2);
  f.requests[1].resolve({ guests: ['enabled'] });
  await f.host.flush();
  assert.deepEqual(f.host.output.data, { guests: ['enabled'] });
  f.host.unmount();
});
