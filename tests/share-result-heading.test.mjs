import test from 'node:test';
import assert from 'node:assert/strict';
import { shareResultHeading } from '../lib/share-review-outcome.ts';

const outcome = (counts) => {
  const full = { accepted: 0, confirmed: 0, failed: 0, unconfirmed: 0, cancelled: 0, removed: 0, ...counts };
  return { ...full, total: Object.values(full).reduce((sum, n) => sum + n, 0) };
};
const heading = (counts, platforms = ['X (Twitter)'], scheduledOnly = false) =>
  shareResultHeading(outcome(counts), { scheduledOnly, platforms });

test('no title claims success while any receipt is still in flight', () => {
  for (const counts of [
    { accepted: 1 },
    { accepted: 2, confirmed: 1 },
    { unconfirmed: 1 },
    { accepted: 1, failed: 1 },
  ]) {
    const { title } = heading(counts);
    assert.match(title, /^(Sending|Checking) /, JSON.stringify(counts));
    assert.doesNotMatch(title, /sent|live/i);
  }
});

test('each settled or partial state names what really happened', () => {
  assert.deepEqual(heading({ accepted: 1 }), { title: 'Sending 1 post', status: 'Going live on X (Twitter)', repeats: false });
  assert.equal(heading({ accepted: 3 }, ['X (Twitter)', 'LinkedIn', 'Slack']).status, 'Posting now');
  assert.equal(heading({ accepted: 2, confirmed: 1 }).status, 'Live on 1 of 3');
  assert.equal(heading({ accepted: 1, failed: 1 }).status, 'Going live on X (Twitter) · 1 failed');
  assert.deepEqual(heading({ confirmed: 2 }), { title: '2\u00a0posts live.', status: 'Live on every account.', repeats: true });
  assert.deepEqual(heading({ confirmed: 2, failed: 1 }), { title: '2 of 3 posts live.', status: '1 failed', repeats: false });
  assert.equal(heading({ failed: 1 }).title, '1 post failed.');
  assert.equal(heading({ accepted: 2 }, [], true).title, '2 posts scheduled.');
  assert.equal(heading({ cancelled: 1 }).title, 'No posts sent');
});
