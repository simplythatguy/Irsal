import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createServer, loadConfigFromFile } from 'vite';

const configFile = fileURLToPath(new URL('../vite.config.ts', import.meta.url));
for (const sandbox of ['', 'seatbelt']) {
  test(`Vite ignores generated evidence and retains source HMR with ${sandbox || 'native'} watching`, async () => {
    const originalSandbox = process.env.CODEX_SANDBOX;
    process.env.CODEX_SANDBOX = sandbox;
    const root = await mkdtemp(join(tmpdir(), 'irsal-vite-watch-'));
    let server;
    try {
      const loaded = await loadConfigFromFile(
        { command: 'serve', mode: 'test' },
        configFile,
      );
      const watch = loaded.config.server?.watch;
      if (sandbox === 'seatbelt') {
        assert.equal(watch.useFsEvents, false);
        assert.equal(watch.usePolling, true);
      } else {
        assert.equal(watch?.useFsEvents, undefined);
        assert.equal(watch?.usePolling, undefined);
      }
      const artifacts = [
        'work/run/traces/page.html',
        'test-results/run/page.html',
        'playwright-report/data/page.html',
      ];
      const source = join(root, 'src/main.js');
      for (const path of [
        ...artifacts.map((path) => join(root, path)),
        source,
      ]) {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(
          path,
          path === source
            ? 'export const value = 1; if (import.meta.hot) import.meta.hot.accept();'
            : '<p>before</p>',
        );
      }
      server = await createServer({
        configFile: false,
        root,
        logLevel: 'silent',
        server: { host: '127.0.0.1', port: 0, watch },
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      const ready = new Promise((resolve) =>
        server.watcher.once('ready', resolve),
      );
      await server.listen();
      await ready;
      await server.transformRequest('/src/main.js');
      const sent = [];
      const hot = server.environments.client.hot;
      const send = hot.send.bind(hot);
      hot.send = (payload, ...args) => {
        sent.push(payload);
        return send(payload, ...args);
      };
      await Promise.all(
        artifacts.map((path) => writeFile(join(root, path), '<p>after</p>')),
      );
      await delay(650);
      assert.deepEqual(
        sent.filter((payload) => payload?.type === 'full-reload'),
        [],
        'Generated HTML must not reload the application.',
      );
      await writeFile(
        source,
        'export const value = 2; if (import.meta.hot) import.meta.hot.accept();',
      );
      for (
        let attempt = 0;
        attempt < 30 && !sent.some((payload) => payload?.type === 'update');
        attempt++
      )
        await delay(100);
      assert.ok(
        sent.some(
          (payload) =>
            payload?.type === 'update' &&
            payload.updates.some((update) => update.path === '/src/main.js'),
        ),
        'Real source edits must still deliver HMR updates.',
      );
    } finally {
      await server?.close();
      await rm(root, { recursive: true, force: true });
      if (originalSandbox === undefined) delete process.env.CODEX_SANDBOX;
      else process.env.CODEX_SANDBOX = originalSandbox;
    }
  });
}
