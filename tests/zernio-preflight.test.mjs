import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('../scripts/check-zernio.mjs', import.meta.url),
);
const fixture = fileURLToPath(
  new URL('./fixtures/zernio-preflight.mjs', import.meta.url),
);
const secret = 'test-secret-not-a-real-key';
async function setup(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'irsal-zernio-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const run = (args = [], extra = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ['--import', fixture, script, ...args],
        {
          cwd,
          env: { ZERNIO_API_KEY: secret, ...extra },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      let output = '';
      child.stdout.on('data', (chunk) => {
        output += chunk;
      });
      child.stderr.on('data', (chunk) => {
        output += chunk;
      });
      child.on('error', reject);
      child.on('close', (code) => {
        assert.ok(!output.includes(secret), 'never prints credentials');
        assert.ok(
          !output.includes('15555550123'),
          'never prints the full test phone',
        );
        resolve({ code, output });
      });
    });
  const requests = async () =>
    (await readFile(join(cwd, 'requests.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  return { run, requests };
}

test('preflight is read-only and does not expose credentials or full phones', async (t) => {
  const f = await setup(t);
  const result = await f.run();
  assert.equal(result.code, 0, result.output);
  assert.equal((await f.requests()).length, 4);
  assert.ok((await f.requests()).every((request) => request.method === 'GET'));
});

test('sandbox smoke refuses to send without an activated phone', async (t) => {
  const f = await setup(t);
  const result = await f.run(['--sandbox-smoke'], { FIXTURE_INACTIVE: '1' });
  assert.equal(result.code, 1);
  assert.match(result.output, /Nothing was sent/);
  assert.ok((await f.requests()).every((request) => request.method === 'GET'));
});

test('concurrent and repeated sandbox checks send at most once', async (t) => {
  const f = await setup(t);
  const concurrent = await Promise.all([
    f.run(['--sandbox-smoke']),
    f.run(['--sandbox-smoke']),
  ]);
  assert.ok(
    concurrent.some((result) => result.code === 0),
    JSON.stringify(concurrent),
  );
  const repeat = await f.run(['--sandbox-smoke']);
  assert.equal(repeat.code, 0, repeat.output);
  assert.match(repeat.output, /"delivered": true/);
  assert.equal(
    (await f.requests()).filter((request) => request.method === 'POST').length,
    1,
  );
});

test('ambiguous sandbox send is recorded and never resent on rerun', async (t) => {
  const f = await setup(t);
  const first = await f.run(['--sandbox-smoke'], { FIXTURE_AMBIGUOUS: '1' });
  assert.equal(first.code, 1);
  const second = await f.run(['--sandbox-smoke']);
  assert.equal(second.code, 2, second.output);
  assert.match(second.output, /"accepted": false/);
  assert.equal(
    (await f.requests()).filter((request) => request.method === 'POST').length,
    1,
  );
});
