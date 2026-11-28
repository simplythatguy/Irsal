import test from 'node:test';
import assert from 'node:assert/strict';
import { momentLabel } from '../lib/moment-label.ts';

const now = Date.parse('2026-10-31T15:00:00Z');
const at = (iso) => momentLabel(iso, { now, timeZone: 'UTC' });

test('moments read day first on a 12-hour clock, naming the days around now', () => {
  assert.equal(at('2026-10-31T13:17:00Z'), 'Today · 1:17 PM');
  assert.equal(at('2026-10-30T09:05:00Z'), 'Yesterday · 9:05 AM');
  assert.equal(at('2026-11-01T20:00:00Z'), 'Tomorrow · 8:00 PM');
  assert.equal(at('2026-10-12T13:17:00Z'), '12 Oct · 1:17 PM');
  assert.equal(at('2027-01-02T09:00:00Z'), '2 Jan 2027 · 9:00 AM');
  assert.equal(at('not a date'), '');
});
