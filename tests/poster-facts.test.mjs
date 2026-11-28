import test from 'node:test';
import assert from 'node:assert/strict';

const { posterDrift, posterFacts } = await import('../lib/poster-facts.ts');

const now = Date.parse('2026-11-01T12:00:00Z');
const schedule = (startsAt) => ({ startsAt, endsAt: null, timeZone: 'America/Edmonton' });
const facts = { date: 'Saturday 14 November 2026', time: '8 PM', venue: 'Skyline Terrace' };

test('a poster that matches the saved schedule and place says nothing', () => {
  assert.equal(posterDrift(facts, schedule('2026-11-14T20:00:00-07:00'), 'Skyline Terrace', now), null);
  assert.equal(posterDrift({ ...facts, time: '8:00 PM', date: 'November 14, 2026' }, schedule('2026-11-14T20:00:00-07:00'), 'skyline  terrace', now), null);
});

test('a moved time, day or place names what the poster still says and prepares the edit', () => {
  assert.deepEqual(posterDrift({ ...facts, time: '8:00 PM' }, schedule('2026-11-14T19:30:00-07:00'), 'Skyline Terrace', now), {
    says: 'Poster says 8 PM',
    request: 'Update the poster: change the time to 7:30 PM. Keep everything else the same.',
  });
  assert.deepEqual(posterDrift(facts, schedule('2026-11-27T19:00:00-07:00'), 'The Annex', now), {
    says: 'Poster says Sat 14 Nov, 8 PM, Skyline Terrace',
    request:
      'Update the poster: change the date to Friday 27 November, the time to 7:00 PM and the place to The Annex. Keep everything else the same.',
  });
});

test('wording that is not one day or one time is never claimed to differ', () => {
  assert.equal(posterDrift({ ...facts, date: 'Every Friday', time: 'Evening' }, schedule('2026-11-27T19:00:00-07:00'), 'Skyline Terrace', now), null);
  assert.equal(posterDrift(null, schedule('2026-11-27T19:00:00-07:00'), 'Skyline Terrace', now), null);
});

test('a new size keeps the facts of the poster it was made from', () => {
  const source = { id: 'a', name: 'Poster', format: 'portrait', document: {}, generation: { pipeline: 'x', timings: {}, facts } };
  const size = { id: 'b', name: 'Poster 2', format: 'square', document: {}, sourceCanvasId: 'a', generation: { pipeline: 'x', timings: {}, facts: { ...facts, time: '9 PM' } } };
  assert.deepEqual(posterFacts(size, [source, size]), facts);
});
