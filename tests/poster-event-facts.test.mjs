import test from 'node:test';
import assert from 'node:assert/strict';
import { posterEventFacts } from '../lib/poster-event-facts.ts';

const now = Date.parse('2026-11-02T09:00:00Z');
const saved = (lifecycle, venue = 'Burj Khalifa') => ({
  event: { venue },
  lifecycle: { settlement: 'auto', timeZone: 'Asia/Dubai', ...lifecycle },
  eventLocation: null,
});
const wedding = saved({ startsAt: '2026-11-10T18:00:00+04:00', endsAt: '2026-11-10T22:00:00+04:00' });
const owner = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";

test('a stated date, time and place come back in their saved, clean form', () => {
  assert.deepEqual(posterEventFacts(wedding, [owner], now), {
    date: 'Tuesday 10 November',
    time: '6–10 PM',
    place: 'Burj Khalifa',
  });
});

test('facts the organizer never stated are not offered, so a default schedule never prints', () => {
  assert.equal(posterEventFacts(wedding, ["Zack & Ashley's Wedding"], now), undefined);
  assert.deepEqual(posterEventFacts(wedding, ['Wedding on Nov 10'], now), { date: 'Tuesday 10 November' });
  assert.deepEqual(posterEventFacts(wedding, ['Wedding, doors 6pm'], now), { time: '6–10 PM' });
  assert.deepEqual(posterEventFacts(wedding, ['Wedding @ the tower'], now), { place: 'Burj Khalifa' });
  assert.equal(posterEventFacts(saved({ startsAt: null }, ''), [owner], now), undefined);
});

test('times keep minutes only when they have them and name each half of the day when it changes', () => {
  const time = (startsAt, endsAt) => posterEventFacts(saved({ startsAt, endsAt }), ['doors 9pm'], now)?.time;
  assert.equal(time('2026-11-10T11:00:00+04:00', '2026-11-10T14:00:00+04:00'), '11 AM–2 PM');
  assert.equal(time('2026-11-10T18:30:00+04:00', '2026-11-10T22:00:00+04:00'), '6:30–10 PM');
  assert.equal(time('2026-12-31T22:00:00+04:00', '2027-01-01T02:00:00+04:00'), '10 PM–2 AM');
  assert.equal(time('2026-11-10T19:00:00+04:00'), '7 PM');
});

test('another year prints its year', () => {
  const later = saved({ startsAt: '2027-09-20T19:00:00+04:00' });
  assert.equal(posterEventFacts(later, ['Harvest Gala Sept 20 2027'], now)?.date, 'Monday 20 September 2027');
});
