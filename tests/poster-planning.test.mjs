import test from 'node:test';
import assert from 'node:assert/strict';
import {
  preparePosterPlan,
  PosterPlanningError,
} from '../lib/poster-planning.ts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test('copy and concepts start together, and no study plan is released before approved copy', async () => {
  const copy = deferred(),
    direction = deferred();
  const started = [],
    timings = [];
  let completed = false;
  const pending = preparePosterPlan({
    copy: () => {
      started.push('copy');
      return copy.promise;
    },
    direction: () => {
      started.push('direction');
      return direction.promise;
    },
    onTiming: (stage, ms) => timings.push({ stage, ms }),
  }).then((result) => {
    completed = true;
    return result;
  });
  assert.deepEqual(started, ['copy', 'direction']);
  direction.resolve({ explorations: ['three custom ideas'] });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(completed, false);
  copy.resolve({ copy: ['approved words'] });
  const result = await pending;
  assert.deepEqual(result.copy.copy, ['approved words']);
  assert.deepEqual(result.direction.explorations, ['three custom ideas']);
  assert.deepEqual(
    timings.map((item) => item.stage).sort((a, b) => a.localeCompare(b)),
    ['copy', 'direction'],
  );
  assert.ok(timings.every((item) => item.ms >= 0));
});

test('a failed copy request is surfaced without waiting for unfinished concepts and retains its provider cause', async () => {
  const direction = deferred();
  const cause = Object.assign(new Error('Copy provider unavailable'), {
    status: 429,
  });
  const pending = preparePosterPlan({
    copy: async () => {
      throw cause;
    },
    direction: () => direction.promise,
    onTiming() {},
  });
  await assert.rejects(pending, (error) => {
    assert.ok(error instanceof PosterPlanningError);
    assert.equal(error.stage, 'copy');
    assert.equal(error.cause, cause);
    assert.equal(error.cause.status, 429);
    return true;
  });
  direction.reject(new Error('Later independent failure'));
  await Promise.resolve();
});

test('a failed concept request cannot release copy as a completed plan', async () => {
  const cause = new Error('No valid concepts');
  await assert.rejects(
    preparePosterPlan({
      copy: async () => ({ copy: ['approved words'] }),
      direction: async () => {
        throw cause;
      },
      onTiming() {},
    }),
    (error) => error.stage === 'direction' && error.cause === cause,
  );
});
