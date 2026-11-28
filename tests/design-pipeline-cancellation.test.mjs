import test from 'node:test';
import assert from 'node:assert/strict';
import * as document from '../lib/document.ts';
import * as canvases from '../lib/canvases.ts';
import * as workspace from '../lib/canvas-workspace.ts';
import * as comments from '../lib/image-comments.ts';
import * as imageDesign from '../lib/image-design.ts';
import { StudioAgentSession } from '../lib/studio-agent-client.ts';
import {
  deferred,
  tick,
  loadModule,
  posterEvent,
  eventId,
  messageId,
  operationId,
} from './fixtures/studio-generation-harness.mjs';

const result = (event) => ({
  document: event.document,
  event: event.event,
  message: 'Ready',
  reflow: false,
});
function fixture(prepare = async () => ({}), api) {
  const posts = [],
    order = [],
    event = posterEvent();
  const receipt = {
    id: operationId,
    designId: event.id,
    status: 'queued',
    progress: 'Queued',
    createdAt: new Date().toISOString(),
  };
  const completed = {
    ...receipt,
    status: 'succeeded',
    result: result(event),
    source: event,
  };
  const client = loadModule(
    'lib/generation-job-client.ts',
    {
      './canvases': canvases,
      './document': document,
      './client': {
        api:
          api ??
          (async (url, init) => {
            if (init.method === 'POST') {
              posts.push(JSON.parse(init.body));
              order.push('POST');
              return receipt;
            }
            assert.equal(url, '/api/generate/' + receipt.id);
            order.push('GET');
            return completed;
          }),
      },
    },
    { setTimeout: (callback) => queueMicrotask(callback) },
  );
  const pipeline = loadModule('lib/design-pipeline.ts', {
    './canvases': canvases,
    './canvas-workspace': workspace,
    './document': document,
    './export': {
      previewImage: () => {
        throw new Error('Unexpected preview');
      },
    },
    './image-context': { prepareImageContext: prepare },
    './generation-job-client': client,
  });
  return { ...pipeline, posts, order, event, receipt, completed };
}

test('a fresh concept submits current comment text without preparing or uploading previous poster pixels', async () => {
  const f = fixture(async () => {
    throw Error('A fresh concept must not prepare old poster pixels.');
  });
  const queued = {
    id: 'new-comment',
    canvasId: 'main',
    sourceKey: comments.canvasImageKey({
      document: f.event.document,
      format: 'portrait',
    }),
    point: { x: 0.2, y: 0.3 },
    text: 'Use bright orange.',
  };
  await f.generateDesign(
    f.event,
    'Take it in another direction.',
    false,
    () => {},
    undefined,
    undefined,
    {
      newIdea: true,
      comments: [queued],
      requestId: operationId,
      userMessageId: messageId,
    },
  );
  assert.equal(f.posts.length, 1);
  assert.equal(f.posts[0].newIdea, true);
  assert.deepEqual(f.posts[0].comments, [queued]);
  assert.equal(f.posts[0].sourceUrl, undefined);
  assert.equal(f.posts[0].annotatedUrl, undefined);
  assert.equal(f.posts[0].job.sourceRevision, f.event.revision);
});

for (const action of ['stop', 'dispose']) {
  test(`actual assistant ${action} during deferred image preparation prevents the first generation POST`, async () => {
    const gate = deferred(),
      prepared = deferred();
    let observedSignal;
    const f = fixture(async (_canvas, _comments, signal) => {
      observedSignal = signal;
      prepared.resolve();
      await gate.promise;
      return { sourceUrl: '/api/assets/source' };
    });
    const native = [];
    const session = new StudioAgentSession(
      {
        eventId,
        appendMessages: async () => {},
        getContext: async () => ({
          eventId,
          revision: 1,
          activeCanvasId: 'main',
          capabilities: ['generate_poster'],
        }),
        execute: async (_command, { signal }) => {
          try {
            await f.generateDesign(
              f.event,
              'Apply comments',
              false,
              () => {},
              undefined,
              undefined,
              { signal, requestId: operationId, userMessageId: messageId },
            );
            return { status: 'completed', summary: 'Ready' };
          } catch (error) {
            native.push(error);
            throw error;
          }
        },
      },
      () => {},
      async () =>
        Response.json({
          status: 'command',
          continuation: 'mock',
          command: {
            eventId,
            revision: 1,
            operationId,
            userMessageId: messageId,
            tool: 'generate_poster',
            requiresConfirmation: false,
            args: {
              mode: 'edit',
              instruction: 'Apply comments',
              sourceCanvasId: 'main',
              format: null,
            },
          },
        }),
    );
    const work = session.send('Apply comments', { messageId });
    await prepared.promise;
    assert.equal(f.posts.length, 0);
    session[action]();
    assert.equal(observedSignal.aborted, true);
    gate.resolve();
    await work;
    assert.equal(f.posts.length, 0);
    assert.equal(native[0].name, 'AbortError');
  });
}

test('Event scope recheck and an already-aborted request both stop before submission', async () => {
  let current = true;
  const f = fixture(async () => {
    current = false;
    return {};
  });
  await assert.rejects(
    f.generateDesign(f.event, 'Edit', false, () => {}, undefined, undefined, {
      assertActive: () => {
        if (!current) throw new DOMException('Event changed', 'AbortError');
      },
    }),
    { name: 'AbortError' },
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    f.generateDesign(f.event, 'Edit', false, () => {}, undefined, undefined, {
      signal: controller.signal,
    }),
    { name: 'AbortError' },
  );
  assert.equal(f.posts.length, 0);
});

test('format preparation shares the same cancellation boundary and signal', async () => {
  const controller = new AbortController();
  let received;
  const f = fixture(async (_canvas, _comments, signal) => {
    received = signal;
    controller.abort();
    return {};
  });
  await assert.rejects(
    f.adaptDesign(f.event, 'square', () => {}, undefined, undefined, {
      source: f.event,
      inputCanvasId: 'main',
      targetCanvasId: 'format',
      kind: 'format',
      signal: controller.signal,
    }),
    { name: 'AbortError' },
  );
  assert.equal(received, controller.signal);
  assert.equal(f.posts.length, 0);
});

test('acceptance is delivered before polling and Stop never cancels that durable job', async () => {
  const controller = new AbortController(),
    f = fixture();
  const completed = await f.generateDesign(
    f.event,
    'Exact text',
    false,
    () => {},
    undefined,
    undefined,
    {
      signal: controller.signal,
      requestId: operationId,
      userMessageId: messageId,
      onAccepted: (job) => {
        assert.equal(job.id, operationId);
        f.order.push('accepted');
        controller.abort();
      },
    },
  );
  assert.deepEqual(f.order, ['POST', 'accepted', 'GET']);
  assert.equal(completed.job.id, operationId);
  assert.equal(f.posts.length, 1);
  assert.equal(f.posts[0].job.userMessageId, messageId);
  assert.equal(f.posts[0].job.requestId, operationId);
});

test('Stop after an ambiguous first POST replays the same canonical body and reconciles one paid job', async () => {
  const controller = new AbortController(),
    posts = [],
    jobs = new Set();
  const f = fixture(undefined, async (url, init) => {
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      posts.push(body);
      jobs.add(body.job.requestId);
      if (posts.length === 1) {
        controller.abort();
        throw new TypeError('Lost response after acceptance');
      }
      return f.receipt;
    }
    assert.equal(url, '/api/generate/' + operationId);
    return f.completed;
  });
  let accepted = 0;
  const completed = await f.generateDesign(
    f.event,
    'Keep the original request',
    false,
    () => {},
    undefined,
    undefined,
    {
      signal: controller.signal,
      requestId: operationId,
      userMessageId: messageId,
      onAccepted: () => {
        accepted++;
      },
    },
  );
  assert.equal(posts.length, 2, 'only the uncertain transport is retried');
  assert.deepEqual(posts[0], posts[1]);
  assert.equal(jobs.size, 1, 'no second paid request identity');
  assert.equal(accepted, 1);
  assert.equal(completed.job.id, operationId);
});

function imageContextFixture(imageGate, upload) {
  const canvas = {
    width: 100,
    height: 100,
    toDataURL: () => 'data:image/jpeg;base64,AA==',
    getContext: () => new Proxy({}, { get: () => () => {} }),
  };
  const native = loadModule(
    'lib/image-context.ts',
    {
      './document': document,
      './image-design': imageDesign,
      './image-comments': comments,
      './browser-image': { loadBrowserImage: () => imageGate.promise },
      './export': {
        previewImage: () => {
          throw new Error('Unexpected preview');
        },
      },
      './client': { api: upload },
    },
    {
      document: { createElement: () => ({ ...canvas }) },
      fetch: async (_url, init) => {
        init.signal?.throwIfAborted();
        return { blob: async () => new Blob(['fixture']) };
      },
    },
  );
  return {
    ...native,
    canvas: canvases.canvasesFor(posterEvent())[0],
    comments: posterEvent().imageComments,
  };
}

test('aborting image decode releases preparation without starting guide or crop uploads', async () => {
  const gate = deferred(),
    controller = new AbortController();
  let uploads = 0;
  const f = imageContextFixture(gate, async () => {
    uploads++;
  });
  const pending = f.prepareImageContext(
    f.canvas,
    f.comments,
    controller.signal,
  );
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(uploads, 0);
  gate.resolve({ naturalWidth: 100, naturalHeight: 100 });
  await tick();
  assert.equal(uploads, 0);
});

test('aborting a guide upload propagates its signal and never begins crop uploads', async () => {
  const gate = deferred(),
    started = deferred(),
    controller = new AbortController();
  let uploads = 0;
  gate.resolve({ naturalWidth: 100, naturalHeight: 100 });
  const f = imageContextFixture(gate, async (_url, init) => {
    uploads++;
    assert.equal(init.signal, controller.signal);
    started.resolve();
    return new Promise((_resolve, reject) =>
      init.signal.addEventListener('abort', () => reject(init.signal.reason), {
        once: true,
      }),
    );
  });
  const pending = f.prepareImageContext(
    f.canvas,
    f.comments,
    controller.signal,
  );
  await started.promise;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(uploads, 1);
});
