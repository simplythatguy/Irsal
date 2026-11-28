import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateJev,
  noul,
  choice,
  score,
  jevChoice,
  jevYes,
} from '../lib/typesafe.ts';
import { jevResponse } from './fixtures/jev-response.mjs';
const env = { TYPESAFE_API_KEY: 'synthetic-private-key' };
const transport =
  (overrides = {}, inspect = () => {}) =>
  async (url, options) => {
    assert.equal(url, 'https://api.typesafe.ai/v1/systemone');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-private-key');
    assert.equal(options.redirect, 'manual');
    const body = JSON.parse(options.body);
    inspect(body);
    return Response.json(jevResponse(body, overrides));
  };

test('Jev validates all three answer types and keeps off/shadow modes advisory', async () => {
  const questions = {
    yes: noul('A?'),
    action: choice('B?', { a: 'First', b: 'Second' }),
    fit: score('C?', ['Low', 'Mid', 'High']),
  };
  const value = await evaluateJev({ text: 'test' }, questions, env, {
    request: transport({ yes: 0.98, action: 'b', fit: '2' }),
  });
  assert.equal(value.status, 'checked');
  assert.equal(jevYes(value, 'yes'), true);
  assert.equal(jevChoice(value, 'action'), 'b');
  assert.equal(value.answers.fit.score, 2);
  const shadow = await evaluateJev(
    {},
    questions,
    { ...env, TYPESAFE_MODE: 'shadow' },
    { request: transport({ yes: 1 }) },
  );
  assert.equal(jevYes(shadow, 'yes'), false);
  assert.equal(jevChoice(shadow, 'action'), undefined);
  assert.equal(
    (
      await evaluateJev(
        {},
        questions,
        {},
        {
          request: () => {
            throw Error('must not call');
          },
        },
      )
    ).status,
    'off',
  );
});
test('bad probabilities, missing answers, hostile choices and malformed payloads are unavailable', async () => {
  for (const mutate of [
    (v) => {
      v.answers.a.choice = 'publish-everything';
    },
    (v) => {
      v.answers.a.probabilities = { x: 1 };
    },
    (v) => {
      v.answers.a.probabilities = { x: 0.8, y: 0.8 };
    },
    (v) => {
      delete v.answers.a;
    },
    (v) => {
      v.answers.a.confidence = 2;
    },
  ]) {
    const result = await evaluateJev(
      {},
      { a: choice('Which?', { x: 'one', y: 'two' }) },
      env,
      {
        request: async (_url, options) => {
          const value = jevResponse(JSON.parse(options.body));
          mutate(value);
          return Response.json(value);
        },
      },
    );
    assert.equal(result.status, 'unavailable');
    assert.deepEqual(result.answers, {});
  }
});
test('malformed or oversized response bodies fail closed without leaking raw content', async () => {
  for (const raw of ['invalid JSON', 'x'.repeat(250001)]) {
    const result = await evaluateJev({}, { a: noul('True?') }, env, {
      request: async () => new Response(raw),
    });
    assert.equal(result.status, 'unavailable');
    assert.equal(result.reason, 'response');
    assert.deepEqual(result.answers, {});
  }
});
test('transport retries only transient overload, honors budget, and bounds time', async () => {
  let calls = 0;
  const result = await evaluateJev({}, { a: noul('True?') }, env, {
    request: async (...args) => {
      calls++;
      return calls === 1
        ? new Response('', { status: 429, headers: { 'Retry-After': '0' } })
        : transport()(...args);
    },
  });
  assert.equal(result.status, 'checked');
  assert.equal(calls, 2);
  for (const status of [400, 401, 403, 500]) {
    calls = 0;
    const unavailable = await evaluateJev({}, { a: noul('True?') }, env, {
      request: async () => {
        calls++;
        return new Response('', { status });
      },
    });
    assert.equal(unavailable.status, 'unavailable');
    assert.equal(calls, 1);
  }
  assert.equal(
    (
      await evaluateJev('ع'.repeat(20000), { a: noul('True?') }, env, {
        request: () => {
          throw Error('must not call');
        },
      })
    ).reason,
    'budget',
  );
  const keepAlive = setTimeout(() => {}, 100);
  const timeout = await evaluateJev({}, { a: noul('True?') }, env, {
    timeoutMs: 5,
    request: async (_url, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(Error('aborted')), {
          once: true,
        }),
      ),
  });
  clearTimeout(keepAlive);
  assert.equal(timeout.status, 'unavailable');
});
