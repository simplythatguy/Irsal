import assert from 'node:assert/strict';
import test from 'node:test';
import { countLabel } from '../lib/count-label.ts';

test('a count never breaks from its noun', () => {
  assert.equal(countLabel(4, 'task'), '4 tasks');
  assert.equal(countLabel(1, 'task'), '1 task');
  assert.equal(countLabel(2, 'person', 'people'), '2 people');
});
