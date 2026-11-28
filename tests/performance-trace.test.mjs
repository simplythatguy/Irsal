import test from 'node:test';
import assert from 'node:assert/strict';
import {
  measureStage,
  performanceSampleRate,
  traceRequest,
} from '../lib/performance-trace.ts';
import { PostgresDatabase } from '../lib/postgres.ts';

test('request tracing defaults off and never traces unlisted/private URL values', async () => {
  for (const rate of [undefined, '', ' ', '-1', '2', 'NaN', 'Infinity', true])
    assert.equal(performanceSampleRate(rate), 0);
  assert.equal(performanceSampleRate('0.05'), 0.05);
  const output = [];
  let calls = 0;
  for (const [url, rate] of [
    ['https://local/api/workspace', undefined],
    ['https://local/api/workspace', '0'],
    ['https://local/api/auth/secret-token', '1'],
  ]) {
    const response = await traceRequest(
      new Request(url),
      rate,
      async () => {
        calls++;
        return measureStage('sql', async () => new Response('same body'));
      },
      (trace) => output.push(trace),
    );
    assert.equal(await response.text(), 'same body');
  }
  assert.equal(calls, 3);
  assert.deepEqual(output, []);
});

test('trace stages count actual transport calls while omitting inputs and preserving the response', async () => {
  const output = [];
  const database = new PostgresDatabase({
    async query() {
      return { rows: [{ value: 'secret' }], rowCount: 1 };
    },
    async transaction(queries) {
      return queries.map(() => ({ rows: [], rowCount: 1 }));
    },
  });
  const response = new Response('private response', {
    status: 201,
    headers: { 'X-Original': 'yes' },
  });
  assert.equal(
    await traceRequest(
      new Request(
        'https://local/api/campaigns/private-id?search=private-email',
        {
          method: 'PUT',
          headers: { authorization: 'Bearer hidden' },
          body: 'private payload',
        },
      ),
      '1',
      async () => {
        await measureStage('auth', () =>
          database.prepare('SELECT ?').bind('secret parameter').all(),
        );
        await measureStage('assets', async () => {});
        await database.batch([
          database.prepare('SELECT 1'),
          database.prepare('SELECT 2'),
        ]);
        return response;
      },
      (trace) => output.push(trace),
    ),
    response,
  );
  assert.equal(output.length, 1);
  assert.equal(output[0].route, '/api/campaigns/:id');
  assert.equal(output[0].status, 201);
  assert.equal(output[0].method, 'PUT');
  assert.equal(output[0].stages.sql.calls, 1);
  assert.equal(output[0].stages.sql_transaction.calls, 1);
  assert.equal(output[0].stages.sql_transaction.units, 2);
  assert.equal(output[0].stages.auth.calls, 1);
  assert.ok(output[0].ms >= 0);
  assert.doesNotMatch(
    JSON.stringify(output),
    /secret|private|Bearer|hidden|SELECT/,
  );
  assert.equal(response.headers.get('Server-Timing'), null);
});

test('concurrent traces are isolated, preserve errors and cannot fail a request through their log sink', async () => {
  const output = [];
  const failure = new Error('private error');
  const successful = traceRequest(
    new Request('https://local/api/workspace'),
    '1',
    async () => {
      await measureStage('auth', async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      return new Response('ok');
    },
    (trace) => output.push(trace),
  );
  const failed = traceRequest(
    new Request('https://local/api/campaigns/id'),
    '1',
    async () => {
      await measureStage('assets', async () => {
        throw failure;
      });
      throw Error('unreachable');
    },
    (trace) => output.push(trace),
  );
  await assert.rejects(failed, (error) => error === failure);
  assert.equal((await successful).status, 200);
  const workspace = output.find((row) => row.route === '/api/workspace');
  const campaign = output.find((row) => row.route === '/api/campaigns/:id');
  assert.deepEqual(Object.keys(workspace.stages), ['auth']);
  assert.deepEqual(Object.keys(campaign.stages), ['assets']);
  assert.equal(campaign.stages.assets.failures, 1);
  assert.equal(campaign.status, 500);
  assert.doesNotMatch(JSON.stringify(output), /private error/);
  assert.equal(
    (
      await traceRequest(
        new Request('https://local/api/workspace'),
        '1',
        async () => new Response('ok'),
        () => {
          throw Error('sink failure');
        },
      )
    ).status,
    200,
  );
});
