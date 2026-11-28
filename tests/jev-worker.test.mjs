import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { Miniflare } from 'miniflare';
import { jevResponse } from './fixtures/jev-response.mjs';

test('voice navigation classification works through native Workers fetch and never follows credential-bearing redirects', async () => {
  const bundled = await build({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL('./fixtures/jev-worker.ts', import.meta.url),
        ),
        formats: ['es'],
      },
    },
  });
  const output = (Array.isArray(bundled) ? bundled : [bundled])
    .flatMap((result) => result.output)
    .find((file) => file.type === 'chunk');
  assert.ok(output);
  let redirect = false;
  const calls = [];
  const worker = new Miniflare({
    modules: true,
    script: output.code,
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    outboundService: async (request) => {
      calls.push(request.url);
      assert.equal(request.url, 'https://api.typesafe.ai/v1/systemone');
      assert.equal(request.method, 'POST');
      assert.equal(
        request.headers.get('Authorization'),
        'Bearer private-worker-fixture-key',
      );
      if (redirect)
        return new Response(null, {
          status: 302,
          headers: { location: 'https://foreign.test/collect' },
        });
      const body = await request.json();
      return Response.json(
        jevResponse(body, {
          destination: body.state.text.includes('Share') ? 'share' : 'none',
        }),
      );
    },
  });
  try {
    for (const [content, destination] of [
      ['Make the title bigger.', 'none'],
      ['Open Share.', 'share'],
    ]) {
      calls.length = 0;
      const response = await worker.dispatchFetch(
        'https://worker.test/command',
        {
          method: 'POST',
          body: content,
        },
      );
      const payload = await response.json();
      assert.equal(response.status, 200);
      assert.equal(
        payload.result.status,
        'checked',
        JSON.stringify(payload.result),
      );
      assert.equal(payload.destination, destination);
      assert.equal(calls.length, 1);
    }
    redirect = true;
    calls.length = 0;
    const response = await worker.dispatchFetch('https://worker.test/command', {
      method: 'POST',
      body: 'Open Share.',
    });
    const payload = await response.json();
    assert.equal(payload.result.status, 'unavailable');
    assert.equal(payload.result.reason, 'transport');
    assert.equal(payload.destination, 'none');
    assert.deepEqual(calls, ['https://api.typesafe.ai/v1/systemone']);
  } finally {
    await worker.dispose();
  }
});
