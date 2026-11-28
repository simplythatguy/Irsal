import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioAgentSession } from '../lib/studio-agent-client.ts';
import {
  createStudioShareReview,
  withStudioNativeReview,
  studioReviewEvidence,
  studioReviewMediaKeys,
} from '../lib/studio-native-review.ts';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const operationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const messageId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const done = (text = 'Saved.') => ({
  status: 'completed',
  text,
  canvasIds: [],
  backgroundWork: false,
});
const command = (tool = 'update_event', args = { name: 'Book club' }) => ({
  status: 'command',
  continuation: 'fixture.signed',
  command: {
    tool,
    args,
    operationId,
    eventId,
    revision: 2,
    userMessageId: messageId,
    requiresConfirmation: tool === 'submit_share',
  },
});
const publish = () =>
  command('submit_share', {
    draftId: 'exact-draft',
    action: 'publish',
    scheduledAt: null,
    timeZone: null,
  });
const nativePreview = (summary) =>
  withStudioNativeReview(
    { status: 'needs_confirmation', summary },
    createStudioShareReview({
      operationId,
      eventId,
      revision: 2,
      action: 'publish',
      recovery: false,
      destinations: [
        {
          id: 'destination',
          account: { id: 'books', name: '@books', platform: 'instagram' },
          postType: 'Post',
          caption: 'Join us',
          recipient: null,
          details: [],
          timing: { at: null, label: 'Announcement', timeZone: null },
          media: [
            {
              id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
              name: 'Invitation',
              kind: 'image',
              contentType: 'image/jpeg',
              width: 1080,
              height: 1080,
              bytes: 1000,
            },
          ],
        },
      ],
    }),
  );
const evidenceFor = (f) => {
  const review = f.snapshots.at(-1).confirmation?.review;
  return review && studioReviewEvidence(review, studioReviewMediaKeys(review));
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture(overrides = {}, transport) {
  const messages = [],
    snapshots = [],
    calls = [];
  const options = {
    eventId,
    getContext: async () => ({
      eventId,
      revision: 2,
      capabilities: ['update_event', 'submit_share', 'generate_poster'],
    }),
    appendMessages: async (items) => {
      messages.push(...items);
    },
    execute: async (...args) => {
      calls.push(args);
      return { status: 'completed', summary: 'Saved.' };
    },
    ...overrides,
  };
  let requests = 0;
  const session = new StudioAgentSession(
    options,
    (snapshot) => snapshots.push(snapshot),
    transport ??
      (async () => Response.json(++requests === 1 ? command() : done())),
  );
  return { session, options, messages, snapshots, calls };
}

test('continuous conversation persists user before request and assistant after native result with matching source', async () => {
  const f = fixture();
  assert.equal(
    await f.session.send('Rename the event Book club', {
      messageId,
      source: 'voice',
    }),
    'Saved.',
  );
  assert.equal(f.messages.length, 2);
  assert.equal(f.messages[0].source, 'voice');
  assert.equal(f.messages[1].source, 'voice');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][0].operationId, operationId);
  assert.equal(f.snapshots.at(-1).busy, false);
});

test('assistant transport is called without a session receiver for start and resume', async () => {
  const requests = [];
  const f = fixture({}, async function (url, init) {
    assert.equal(
      this,
      undefined,
      'Transport must be called as a standalone function.',
    );
    assert.equal(url, '/api/studio-agent');
    const input = JSON.parse(init.body);
    requests.push(input.kind);
    return Response.json(input.kind === 'start' ? command() : done());
  });
  assert.equal(
    await f.session.send('Rename the event Book club', { messageId }),
    'Saved.',
  );
  assert.deepEqual(requests, ['start', 'resume']);
  assert.equal(f.snapshots.at(-1).error, null);
});

test('draft first message saves before UUID scope resolution and survives React Event adoption', async () => {
  const save = deferred();
  const f = fixture(
    {
      eventId: 'draft',
      appendMessages: async (messages) => {
        if (messages[0].role === 'user') await save.promise;
      },
    },
    async (_url, init) => {
      assert.equal(JSON.parse(init.body).eventId, eventId);
      return Response.json(done('Your new Event is saved.'));
    },
  );
  const pending = f.session.send('Make a book club event', { messageId });
  assert.equal(f.session.adoptSavedEvent(eventId), true);
  f.session.update({ ...f.options, eventId });
  save.resolve();
  assert.equal(await pending, 'Your new Event is saved.');
  assert.equal(f.snapshots.at(-1).activity.eventId, eventId);
});

test('blank text creates nothing and concurrent sends cannot dispatch twice', async () => {
  const response = deferred();
  const f = fixture({}, async () => response.promise);
  assert.equal(await f.session.send('   '), null);
  assert.equal(f.messages.length, 0);
  const first = f.session.send('Hello', { messageId });
  await tick();
  assert.equal(
    await f.session.send('Duplicate', { messageId: 'another' }),
    null,
  );
  response.resolve(Response.json(done()));
  await first;
  assert.equal(f.messages.filter((item) => item.role === 'user').length, 1);
});

test('Stop during provider work blocks delayed command dispatch and assistant output', async () => {
  const response = deferred();
  const f = fixture({}, async () => response.promise);
  const pending = f.session.send('Rename', { messageId });
  await tick();
  f.session.stop();
  response.resolve(Response.json(command()));
  assert.equal(await pending, null);
  assert.equal(f.calls.length, 0);
  assert.equal(f.messages.length, 1);
  assert.equal(f.snapshots.at(-1).activity.phase, 'stopped');
});

test('external preflight requires concrete Chat approval; same operation dispatches exactly once after approval', async () => {
  const seen = [];
  let requests = 0;
  const f = fixture(
    {
      execute: async (operation, context) => {
        seen.push([operation.operationId, context.confirmed]);
        return context.confirmed
          ? {
              status: 'accepted',
              summary: 'Queued; publication not yet confirmed.',
              receiptIds: ['receipt'],
            }
          : nativePreview(
              'Publish Book club poster p1 with caption "Join us" to @books on Instagram now?',
            );
      },
    },
    async (_url, init) => {
      if (++requests === 1) return Response.json(publish());
      assert.equal(JSON.parse(init.body).confirmed, true);
      return Response.json({
        ...done('Publication is queued.'),
        backgroundWork: true,
      });
    },
  );
  const pending = f.session.send('Publish the reviewed post', { messageId });
  await tick();
  assert.match(f.snapshots.at(-1).confirmation.summary, /@books/);
  f.session.confirm('wrong-id');
  await tick();
  assert.equal(seen.length, 1);
  f.session.confirm(operationId, evidenceFor(f));
  assert.equal(await pending, 'Publication is queued.');
  assert.deepEqual(seen, [
    [operationId, false],
    [operationId, true],
  ]);
  assert.equal(f.snapshots.at(-1).activity.backgroundWork, true);
});

test('decline and Stop while confirming never dispatch confirmed write', async () => {
  for (const stop of [false, true]) {
    const seen = [];
    let requests = 0;
    const f = fixture(
      {
        execute: async (_command, context) => {
          seen.push(context.confirmed);
          return nativePreview(
            'Publish exact poster and caption to @books now?',
          );
        },
      },
      async () =>
        Response.json(++requests === 1 ? publish() : done('Cancelled.')),
    );
    const pending = f.session.send('Publish', { messageId });
    await tick();
    if (stop) f.session.stop();
    else f.session.decline(operationId);
    await pending;
    assert.deepEqual(seen, [false]);
    assert.equal(f.snapshots.at(-1).confirmation, null);
  }
});

test('revision changes during review prevent executing an obsolete reviewed draft', async () => {
  let revision = 2;
  const calls = [];
  const f = fixture(
    {
      getContext: async () => ({
        eventId,
        revision,
        capabilities: ['submit_share'],
      }),
      execute: async (_command, context) => {
        calls.push(context.confirmed);
        return nativePreview('Publish exact draft to @books?');
      },
    },
    async () => Response.json(publish()),
  );
  const pending = f.session.send('Publish', { messageId });
  await tick();
  revision++;
  f.session.confirm(operationId, evidenceFor(f));
  await pending;
  assert.deepEqual(calls, [false]);
  assert.match(f.snapshots.at(-1).error, /changed after review/);
});

test('generation clarification is a completed handoff, never an unresolved generic approval promise', async () => {
  let requests = 0;
  const f = fixture(
    {
      execute: async () => ({
        status: 'needs_confirmation',
        summary: 'Which logo should this poster use?',
      }),
    },
    async () =>
      Response.json(
        ++requests === 1
          ? command('generate_poster', {
              mode: 'new',
              instruction: 'Make a poster',
              sourceCanvasId: null,
              format: null,
            })
          : done('Which logo should this poster use?'),
      ),
  );
  assert.equal(
    await f.session.send('Make a poster', { messageId }),
    'Which logo should this poster use?',
  );
  assert.ok(f.snapshots.every((snapshot) => !snapshot.confirmation));
});

test('a duplicated operation response cannot re-enter native write and disposed Event rejects late work', async () => {
  const f = fixture({}, async () => Response.json(command()));
  await f.session.send('Rename', { messageId });
  assert.equal(f.calls.length, 1);
  assert.match(f.snapshots.at(-1).error, /Duplicate/);
  const response = deferred();
  const disposed = fixture({}, async () => response.promise);
  const pending = disposed.session.send('Rename', { messageId });
  await tick();
  disposed.session.dispose();
  response.resolve(Response.json(command()));
  await pending;
  assert.equal(disposed.calls.length, 0);
});

test('accepted poster work does not block a later general Chat turn', async () => {
  let requests = 0;
  const f = fixture(
    {
      execute: async () => ({
        status: 'accepted',
        summary: 'Poster job queued.',
      }),
    },
    async () => {
      requests++;
      return Response.json(
        requests === 1
          ? command('generate_poster', {
              mode: 'new',
              instruction: 'Make a poster',
              sourceCanvasId: null,
              format: null,
            })
          : requests === 2
            ? { ...done('Your poster is generating.'), backgroundWork: true }
            : done('Here is an event checklist.'),
      );
    },
  );
  await f.session.send('Make a poster', { messageId });
  assert.equal(f.snapshots.at(-1).busy, false);
  assert.equal(
    await f.session.send('Help me plan while that runs', {
      messageId: 'planning-turn',
    }),
    'Here is an event checklist.',
  );
});

test('an accepted poster row reads its finished state once the poster arrives', async () => {
  let requests = 0;
  const f = fixture(
    { execute: async () => ({ status: 'accepted', summary: 'Poster job queued.' }) },
    async () =>
      Response.json(
        ++requests === 1
          ? command('generate_poster', { mode: 'new', instruction: 'Make a poster', sourceCanvasId: null, format: null })
          : { ...done('Your poster is generating.'), backgroundWork: true },
      ),
  );
  await f.session.send('Make a poster', { messageId });
  const row = () => f.snapshots.at(-1).runs.at(-1).tools.find((tool) => tool.id === operationId);
  assert.equal(row().status, 'accepted');
  f.session.settle(operationId, { status: 'completed', summary: 'Your poster is ready.' });
  assert.equal(row().status, 'completed');
  assert.equal(row().summary, 'Your poster is ready.');
  f.session.settle(operationId, { status: 'failed', summary: 'Late duplicate.' });
  assert.equal(row().status, 'completed', 'only an accepted row settles');
});

test('draft resolution tolerates the render before native saved Event state commits', async () => {
  const response = deferred();
  const f = fixture({ eventId: 'draft' }, async () => response.promise);
  const pending = f.session.send('Book club event', { messageId });
  await tick();
  assert.equal(f.session.matchesEvent('draft'), true);
  assert.equal(f.session.matchesEvent(eventId), true);
  f.session.update({ ...f.options, eventId });
  assert.equal(f.session.matchesEvent('draft'), false);
  response.resolve(Response.json(done()));
  await pending;
});

test('missing native media review never offers a titles-only publishing confirmation', async () => {
  const calls = [];
  const f = fixture(
    {
      execute: async (_cmd, context) => {
        calls.push(context.confirmed);
        return {
          status: 'needs_confirmation',
          summary: 'Publish Invitation and Invitation?',
          canvasIds: ['one', 'two'],
        };
      },
    },
    async () => Response.json(publish()),
  );
  assert.equal(await f.session.send('Publish both', { messageId }), null);
  assert.deepEqual(calls, [false]);
  assert.equal(f.snapshots.at(-1).confirmation, null);
  assert.match(
    f.snapshots.at(-1).error,
    /prepared media review is unavailable/,
  );
});

test('client requires matching complete displayed-media evidence and never serializes private review into model continuation', async () => {
  const calls = [],
    requests = [];
  const preview = nativePreview('Publish to @books?');
  const f = fixture(
    {
      execute: async (_cmd, context) => {
        calls.push(context);
        return context.confirmed
          ? { ...preview, status: 'accepted', summary: 'Queued.' }
          : preview;
      },
    },
    async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json(requests.length === 1 ? publish() : done());
    },
  );
  const pending = f.session.send('Publish', { messageId });
  await tick();
  const evidence = evidenceFor(f),
    review = f.snapshots.at(-1).confirmation.review;
  assert.equal(Object.isFrozen(review.destinations[0].media), true);
  for (const invalid of [
    undefined,
    { ...evidence, reviewId: 'stale' },
    { ...evidence, mediaKeys: [] },
  ]) {
    f.session.confirm(operationId, invalid);
    await tick();
    assert.equal(calls.length, 1);
    assert.ok(f.snapshots.at(-1).confirmation);
  }
  f.session.confirm(operationId, evidence);
  await pending;
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].reviewEvidence, evidence);
  assert.equal(Object.isFrozen(calls[1].reviewEvidence), true);
  const continuation = JSON.stringify(requests[1]);
  assert.doesNotMatch(
    continuation,
    /api\/assets|reviewEvidence|mediaKeys|destinations|dddddddd-dddd|studio-native/,
  );
  assert.deepEqual(requests[1].result, {
    status: 'accepted',
    summary: 'Queued.',
  });
});
