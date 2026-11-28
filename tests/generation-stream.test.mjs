import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generationResponse,
  readGenerationResponse,
  GENERATION_STREAM_TYPE,
} from '../lib/generation-stream.ts';
import { api } from '../lib/client.ts';

test('generation sends bytes before a slow operation completes, then retains progress and its real result status', async () => {
  let finish;
  const work = new Promise((resolve) => {
    finish = resolve;
  });
  const response = await generationResponse(
    new Request('http://localhost/api/generate', {
      headers: { accept: GENERATION_STREAM_TYPE },
    }),
    async (progress) => {
      progress('Setting the typography…');
      return work;
    },
  );
  const reader = response.body.getReader();
  assert.match(
    new TextDecoder().decode((await reader.read()).value),
    /heartbeat/,
  );
  reader.releaseLock();
  const updates = [];
  const result = readGenerationResponse(response, (message) =>
    updates.push(message),
  );
  finish(
    Response.json(
      { error: 'The artwork needs another pass.' },
      { status: 502 },
    ),
  );
  assert.deepEqual(await result, {
    status: 502,
    body: { error: 'The artwork needs another pass.' },
  });
  assert.deepEqual(updates, ['Setting the typography…']);
});
test('stream decoding preserves Arabic across byte boundaries and rejects a missing final result', async () => {
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      type: 'result',
      status: 200,
      body: { title: 'على مهل' },
    }) + '\n',
  );
  let offset = 0;
  const response = new Response(
    new ReadableStream({
      pull(controller) {
        if (offset === bytes.length) controller.close();
        else controller.enqueue(bytes.slice(offset, ++offset));
      },
    }),
  );
  assert.equal((await readGenerationResponse(response)).body.title, 'على مهل');
  await assert.rejects(
    readGenerationResponse(new Response('{"type":"heartbeat"}\n')),
    /connection ended/,
  );
});
test('client treats a streamed provider failure as failure rather than a successful HTTP stream', async (t) => {
  const request = new Request('http://localhost/api/generate', {
    headers: { accept: GENERATION_STREAM_TYPE },
  });
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(
      new Headers(init.headers).get('accept'),
      GENERATION_STREAM_TYPE,
    );
    return generationResponse(request, async () =>
      Response.json(
        { error: 'Provider limit', failedStage: 'direction' },
        { status: 429 },
      ),
    );
  });
  await assert.rejects(
    api('/api/generate', { method: 'POST', body: '{}' }),
    (e) =>
      e.status === 429 &&
      e.message === 'Provider limit' &&
      e.failedStage === 'direction',
  );
});
test('ordinary JSON callers retain their original response status', async () => {
  const response = await generationResponse(
    new Request('http://localhost/api/generate'),
    async () => Response.json({ error: 'Invalid input' }, { status: 400 }),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid input' });
});

test('live preview evidence arrives before the result, bounded to local assets and known stages', async () => {
  const request = new Request('http://localhost/api/generate', {
    headers: { accept: GENERATION_STREAM_TYPE },
  });
  const previews = [];
  const response = generationResponse(request, async (_progress, preview) => {
    preview({ url: '/api/assets/study_123', kind: 'reference' });
    preview({ url: 'https://untrusted.example/image', kind: 'reference' });
    preview({ url: '/api/assets/background-456', kind: 'artwork' });
    preview({ url: '/api/assets/other', kind: 'finished' });
    return Response.json({ editable: true });
  });
  const result = await readGenerationResponse(response, undefined, (value) =>
    previews.push(value),
  );
  assert.deepEqual(previews, [
    { url: '/api/assets/study_123', kind: 'reference' },
    { url: '/api/assets/background-456', kind: 'artwork' },
  ]);
  assert.deepEqual(result.body, { editable: true });
});
