import assert from 'node:assert/strict';
import test from 'node:test';
import { ReadCache } from '../lib/read-cache.ts';
import { designCacheKey } from '../lib/design-cache.ts';
import {
  hookHost,
  loadModule,
  readTransport,
} from './fixtures/read-state-harness.mjs';

const savedId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const snapshot = {
  campaigns: [],
  teams: [],
  designs: [{ id: savedId, revision: 5 }],
};

function fixture(t, onIndex) {
  const host = hookHost();
  const cache = new ReadCache();
  const transport = readTransport();
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
  };
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };
  let scope = { id: 'initial-blank', revision: 0 };
  const { useWorkspace } = loadModule('hooks/use-workspace.ts', {
    react: {
      ...host.hooks,
      useState(initial) {
        const [value, setValue] = host.hooks.useState(initial);
        return [
          value,
          (next) => {
            setValue(next);
            if (next === snapshot && onIndex) {
              queueMicrotask(() =>
                onIndex({
                  select(id, revision) {
                    scope = { id, revision };
                    host.render(Workspace);
                  },
                }),
              );
            }
          },
        ];
      },
    },
    '@/lib/client': { api: transport.api },
    '@/components/studio/read-cache': { useReadCache: () => cache },
    '@/lib/design-cache': { designCacheKey },
    '@/lib/event-conversation-client': { invalidateEventConversation() {} },
  });
  function Workspace() {
    return useWorkspace(scope.id, scope.revision);
  }
  t.after(() => {
    host.unmount();
    cache.clear();
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  });
  host.render(Workspace);
  return { host, cache, transport };
}

test('opening the indexed event after the first workspace response finishes startup loading', async (t) => {
  const f = fixture(t, ({ select }) => select(savedId, 5));
  await Promise.resolve();
  assert.equal(f.transport.requests.length, 1);
  assert.equal(f.host.output.loading, true);
  f.transport.requests[0].resolve(snapshot);
  await f.host.flush();
  assert.deepEqual(f.host.output.index, snapshot);
  assert.equal(
    f.transport.requests.length,
    1,
    'an indexed event does not need another workspace read',
  );
  assert.equal(f.host.output.error, '');
  assert.equal(
    f.host.output.loading,
    false,
    'the accepted index must release the startup spinner',
  );
});

test('a failed first workspace read releases startup loading and exposes its error', async (t) => {
  const f = fixture(t);
  await Promise.resolve();
  f.transport.requests[0].reject(Error('Workspace unavailable'));
  await f.host.flush();
  assert.equal(f.host.output.loading, false);
  assert.equal(f.host.output.error, 'Workspace unavailable');
  assert.deepEqual(f.host.output.index, { campaigns: [], designs: [] });
});

test('an invalidated first read cannot release loading or replace the current workspace', async (t) => {
  const f = fixture(t);
  await Promise.resolve();
  const obsolete = f.transport.requests[0];
  f.cache.invalidate('/api/workspace');
  await f.host.flush();
  assert.equal(obsolete.signal.aborted, true);
  assert.equal(f.transport.requests.length, 2);
  obsolete.resolve({
    campaigns: [],
    designs: [{ id: 'obsolete', revision: 1 }],
  });
  await f.host.flush();
  assert.equal(f.host.output.loading, true);
  assert.equal(f.host.output.error, '');
  assert.deepEqual(f.host.output.index, { campaigns: [], designs: [] });
  f.transport.requests[1].resolve(snapshot);
  await f.host.flush();
  assert.deepEqual(f.host.output.index, snapshot);
  assert.equal(f.host.output.loading, false);
});
