import test from 'node:test';
import assert from 'node:assert/strict';
import { latestMetrics } from '../lib/social-state.ts';

test('latest metrics preserve the first snapshot on ties without mutating history', () => {
  const older = Object.freeze({
    recordedAt: '2026-10-01',
    metrics: { likes: 8 },
  });
  const newest = Object.freeze({
    recordedAt: '2026-10-03',
    metrics: { likes: 0 },
  });
  const tie = Object.freeze({
    recordedAt: '2026-10-03',
    metrics: { likes: 99 },
  });
  const records = Object.freeze([older, newest, tie]);
  assert.equal(latestMetrics(records), newest);
  assert.deepEqual(records, [older, newest, tie]);
  assert.equal(latestMetrics([]), null);
  assert.equal(latestMetrics([older]), older);
});

test('legacy invalid timestamps retain the existing stable-sort result', () => {
  const dates = ['2026-10-02', 'invalid', '2026-10-05', '2026-10-01'];
  for (let offset = 0; offset < dates.length; offset++) {
    const records = dates.map((_, index) => ({
      recordedAt: dates[(index + offset) % dates.length],
      metrics: { likes: index },
    }));
    const expected = [...records].sort(
      (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt),
    )[0];
    assert.equal(latestMetrics(Object.freeze(records)), expected);
  }
});

test('latest metrics inspect each valid timestamp once as history grows', () => {
  for (const size of [128, 1024, 4096]) {
    let reads = 0;
    const records = Array.from({ length: size }, (_, index) => {
      const time = new Date(
        1700000000000 + ((index * 421) % size) * 1000,
      ).toISOString();
      return {
        get recordedAt() {
          reads++;
          return time;
        },
        metrics: { likes: index },
      };
    });
    const result = latestMetrics(records);
    assert.equal(reads, size);
    assert.equal(
      result.recordedAt,
      new Date(1700000000000 + (size - 1) * 1000).toISOString(),
    );
  }
});
