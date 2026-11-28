import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Miniflare } from 'miniflare';

const run = promisify(execFile);
test(
  'local imports reach Vite R2, repair ready registrations and remain idempotent',
  { timeout: 120000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'irsal-taste-install-'));
    const corpus = join(root, 'corpus');
    const statePath = join(root, 'local-state');
    const id = 'a'.repeat(64);
    const bytes = Buffer.from([255, 216, 255, 224, 1, 2, 3]);
    const catalog = {
      version: 'poster-taste-v1',
      release: 'test-library',
      ownerId: 'owner',
      corpusHash: 'b'.repeat(64),
      items: [
        {
          id,
          family: 'illustrated',
          topics: ['coffee'],
          tags: [],
          languages: ['en'],
          textDensity: 'sparse',
          aspectRatio: 0.8,
          composition: 'Clear',
          typography: 'Expressive',
          imagery: 'Drawing',
          palette: 'Blue',
          rules: [],
          craft: 4,
        },
      ],
    };
    const prefix = `poster-taste/owner/${catalog.release}/`;
    try {
      await mkdir(join(corpus, 'assets'), { recursive: true });
      await writeFile(join(corpus, 'catalog.json'), JSON.stringify(catalog));
      await writeFile(join(corpus, 'assets', id + '.jpg'), bytes);
      const connection = join(root, 'connection.json');
      await writeFile(
        connection,
        JSON.stringify('postgres://fixture:fixture@fixture.invalid/test'),
      );
      const args = [
        '--experimental-strip-types',
        '--import',
        './tests/fixtures/poster-taste-install.mjs',
        'scripts/install-poster-taste.mjs',
        '--local',
        '--corpus',
        corpus,
        '--connection',
        connection,
        '--database-host',
        'fixture.invalid',
        '--run',
      ];
      const options = {
        cwd: resolve('.'),
        timeout: 60000,
        env: {
          ...process.env,
          IRSAL_STATE_PATH: statePath,
          IRSAL_INSTALL_TEST_CORPUS: corpus,
          WRANGLER_SEND_METRICS: 'false',
          WRANGLER_WRITE_LOGS: 'false',
        },
      };
      await run(process.execPath, args, options);
      const receipt = JSON.parse(
        await readFile(join(corpus, 'install-local/receipt.json'), 'utf8'),
      );
      assert.equal(receipt.persistencePath, join(statePath, 'v3'));
      assert.equal(receipt.written, 2);
      // Vite's local binding uses the state base's v3 subdirectory. Read the
      // objects in an independent Worker, rather than the importer's own proxy.
      const runtime = new Miniflare({
        modules: true,
        script: 'export default { fetch() { return new Response("ok"); } };',
        compatibilityDate: '2026-05-15',
        defaultPersistRoot: join(statePath, 'v3'),
        r2Buckets: { FILES: 'site-creator-r2' },
      });
      try {
        const bucket = await runtime.getR2Bucket('FILES');
        assert.deepEqual(
          await (await bucket.get(prefix + 'catalog.json')).json(),
          catalog,
        );
        assert.deepEqual(
          Buffer.from(
            await (await bucket.get(prefix + id + '.jpg')).arrayBuffer(),
          ),
          bytes,
        );
      } finally {
        await runtime.dispose();
      }
      await run(process.execPath, args, options);
      const repeated = JSON.parse(
        await readFile(join(corpus, 'install-local/receipt.json'), 'utf8'),
      );
      assert.equal(repeated.written, 0);
      assert.equal(repeated.existing, 2);
      await assert.rejects(
        run(process.execPath, args, {
          ...options,
          env: {
            ...options.env,
            IRSAL_STATE_PATH: join(root, 'foreign-state'),
            IRSAL_INSTALL_TEST_REGISTRY_OWNER: 'team',
          },
        }),
        (error) => /Object is registered to another account/.test(error.stderr),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
