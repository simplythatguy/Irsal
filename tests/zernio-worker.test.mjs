import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { Miniflare } from 'miniflare';

test('Zernio works with native Workers fetch and never follows service-key redirects', async () => {
  const bundle = await build({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL('./fixtures/zernio-worker.ts', import.meta.url),
        ),
        formats: ['es'],
      },
      rolldownOptions: { external: [/^cloudflare:/, /^node:/] },
    },
  });
  const output = (Array.isArray(bundle) ? bundle : [bundle])
    .flatMap((r) => r.output)
    .find((f) => f.type === 'chunk');
  assert.ok(output);
  const calls = [];
  let redirect = false;
  const worker = new Miniflare({
    modules: true,
    script: output.code,
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    bindings: { ZERNIO_API_KEY: 'private-zernio-worker-fixture' },
    outboundService: async (request) => {
      calls.push(request.url);
      assert.equal(request.url, 'https://zernio.com/api/v1/accounts');
      assert.equal(
        request.headers.get('authorization'),
        'Bearer private-zernio-worker-fixture',
      );
      return redirect
        ? new Response(null, {
            status: 302,
            headers: { location: 'https://foreign.test/collect' },
          })
        : Response.json({ accounts: [] });
    },
  });
  try {
    let response = await worker.dispatchFetch('https://worker.test');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { accounts: [] });
    assert.equal(calls.length, 1);
    redirect = true;
    calls.length = 0;
    response = await worker.dispatchFetch('https://worker.test');
    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.providerStatus, 0);
    assert.match(body.error, /redirect/);
    assert.deepEqual(calls, ['https://zernio.com/api/v1/accounts']);
  } finally {
    await worker.dispose();
  }
});
