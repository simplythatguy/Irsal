import assert from 'node:assert/strict';
import test from 'node:test';
import {
  StudioAgentSession,
  emptyStudioAgentSnapshot,
} from '../lib/studio-agent-client.ts';
import {
  hookHost,
  loadModule,
  deferred,
} from './fixtures/read-state-harness.mjs';

function fixture(t) {
  const host = hookHost(),
    reads = [];
  const { useStudioAgent } = loadModule('hooks/use-studio-agent.ts', {
    react: host.hooks,
    '@/lib/studio-agent-client': {
      StudioAgentSession,
      emptyStudioAgentSnapshot,
    },
    '@/lib/studio-agent-run-client': {
      readStudioAgentRuns: (eventId, signal, before) => {
        const read = { eventId, signal, before, ...deferred() };
        reads.push(read);
        return read.promise;
      },
    },
  });
  t.after(() => host.unmount());
  let eventId = 'event-a';
  const render = () => host.render(() => useStudioAgent({ eventId }));
  render();
  return {
    host,
    reads,
    render,
    select(id) {
      eventId = id;
      return render();
    },
  };
}

test('failed initial activity read in another event retries its latest page without the previous cursor', async (t) => {
  const f = fixture(t);
  f.reads[0].resolve({ entries: [], nextCursor: 'event-a-cursor' });
  await f.host.flush();
  f.select('event-b');
  f.reads[1].reject(Error('Temporary outage'));
  await f.host.flush();
  assert.equal(f.host.output.runHistoryError, 'Temporary outage');
  assert.equal(f.host.output.runHistoryNextCursor, null);
  const retry = f.host.output.loadRuns(
    f.host.output.runHistoryNextCursor ?? undefined,
  );
  assert.equal(f.reads[2].eventId, 'event-b');
  assert.equal(f.reads[2].before, undefined);
  f.reads[2].resolve({ entries: [], nextCursor: 'event-b-cursor' });
  await retry;
  await f.host.flush();
  assert.equal(f.host.output.runHistoryError, null);
  assert.equal(f.host.output.runHistoryNextCursor, 'event-b-cursor');
});

test('failed older activity read preserves its own event cursor for retry', async (t) => {
  const f = fixture(t);
  f.reads[0].resolve({ entries: [], nextCursor: 'event-a-cursor' });
  await f.host.flush();
  const older = f.host.output.loadRuns(f.host.output.runHistoryNextCursor);
  f.reads[1].reject(Error('Temporary older-page outage'));
  await older;
  await f.host.flush();
  assert.equal(f.host.output.runHistoryNextCursor, 'event-a-cursor');
  const retry = f.host.output.loadRuns(f.host.output.runHistoryNextCursor);
  assert.equal(f.reads[2].before, 'event-a-cursor');
  f.reads[2].resolve({ entries: [], nextCursor: null });
  await retry;
});
