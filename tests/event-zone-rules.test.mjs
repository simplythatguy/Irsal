import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !context.parentURL?.includes('/node_modules/') && !extname(specifier))
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { publicEventDate, zonedStartsAt } = await import('../lib/event-dates.ts');
const { eventLifecycleSchema } = await import('../lib/event-workspace.ts');

// Two tz data versions disagree about Alberta from 2026: older rules keep
// Mountain daylight saving (as Denver does), newer rules stay on UTC-6 after
// the spring 2026 change. A browser and a Worker can ship either one, so one
// saved schedule passes through both.
const CHANGE = Date.parse('2026-03-08T09:00:00Z');
const OLDER = { 'America/Edmonton': () => 'America/Denver' };
const NEWER = { 'America/Edmonton': (at) => (at < CHANGE ? 'America/Denver' : 'Etc/GMT+6') };

function under(rules, run) {
  const Real = Intl.DateTimeFormat;
  function Runtime(locales, options = {}) {
    const rule = rules[options.timeZone];
    if (!rule) return new Real(locales, options);
    const at = (date) => new Real(locales, { ...options, timeZone: rule(Number(date ?? Date.now())) });
    return {
      format: (date) => at(date).format(date),
      formatToParts: (date) => at(date).formatToParts(date),
      resolvedOptions: () => ({ ...new Real(locales, options).resolvedOptions(), timeZone: options.timeZone }),
    };
  }
  Runtime.prototype = Real.prototype;
  Runtime.supportedLocalesOf = (locales, options) => Real.supportedLocalesOf(locales, options);
  Intl.DateTimeFormat = Runtime;
  try {
    return run();
  } finally {
    Intl.DateTimeFormat = Real;
  }
}

const zone = 'America/Edmonton';
// 8 PM on 14 November, typed in a browser with the older rules.
const typed = '2026-11-15T03:00:00.000Z';

test('a start typed under one zone-rule version prints the same clock time under another', () => {
  const saved = under(OLDER, () => {
    const lifecycle = eventLifecycleSchema.parse({
      startsAt: zonedStartsAt(typed, zone),
      timeZone: zone,
      settlement: 'auto',
    });
    return { lifecycle, text: publicEventDate(lifecycle.startsAt, zone).time };
  });
  assert.equal(saved.lifecycle.startsAt, '2026-11-14T20:00:00-07:00');
  assert.equal(saved.text, '8:00 PM');

  const published = under(NEWER, () => {
    const lifecycle = eventLifecycleSchema.parse(saved.lifecycle);
    return { lifecycle, text: publicEventDate(lifecycle.startsAt, zone).time };
  });
  assert.equal(published.text, saved.text, 'private and public times agree');
  assert.equal(published.lifecycle.startsAt, '2026-11-14T20:00:00-06:00', 'the newer rules own the instant');
});

test('a bare UTC instant still reads through each runtime’s own rules', () => {
  assert.equal(under(OLDER, () => publicEventDate(typed, zone).time), '8:00 PM');
  assert.equal(under(NEWER, () => publicEventDate(typed, zone).time), '9:00 PM');
});

test('an offset the zone never uses is still rejected', () => {
  const wrong = { startsAt: '2026-11-14T20:00:00-02:00', timeZone: zone, settlement: 'auto' };
  assert.equal(under(NEWER, () => eventLifecycleSchema.safeParse(wrong)).success, false);
});

test('a stored offset from older rules still parses after the rules change', () => {
  const stored = { startsAt: '2026-12-12T17:00:00-07:00', timeZone: zone, settlement: 'auto' };
  const parsed = under(NEWER, () => eventLifecycleSchema.safeParse(stored));
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.startsAt, '2026-12-12T17:00:00-06:00');
  assert.equal(under(NEWER, () => publicEventDate(parsed.data.startsAt, zone).time), '5:00 PM');
});

test('guest and host date lines print the saved clock time under other zone rules', async () => {
  const { eventDateLine } = await import('../lib/event-page-state.ts');
  const schedule = { startsAt: '2026-11-14T20:00:00-07:00', endsAt: null, timeZone: zone };
  const now = Date.parse('2026-11-01T12:00:00Z');
  const line = (rules) => under(rules, () => eventDateLine(schedule, { date: '', time: '' }, { now }));
  assert.equal(line(OLDER), 'Saturday 14 November · 8:00 PM');
  assert.equal(line(NEWER), line(OLDER));
});

test('a published start without an end still makes a calendar entry at its stated time', async () => {
  const { eventCalendar } = await import('../lib/event-ticketing.ts');
  const ics = under(NEWER, () =>
    eventCalendar(
      { slug: 'jazz', title: 'Rooftop Jazz Night', description: '', venue: 'Skyline Terrace', startsAt: '2026-11-14T20:00:00-07:00', endsAt: null, timeZone: zone },
      'https://example.test/e/jazz',
    ),
  );
  assert.match(ics, /DTSTART:20261115T020000Z/, '8 PM under the rules this Worker ships');
  assert.doesNotMatch(ics, /DTEND/);
});

test('Details, Manage → Event page and the public page show one clock time under other zone rules', async () => {
  const { scheduleClock } = await import('../lib/event-dates.ts');
  const { formatEventDate } = await import('../lib/moment-label.ts');
  const { eventClockInstant } = await import('../lib/event-dates.ts');
  const { eventEndCandidates } = await import('../lib/event-management.ts');
  const schedule = { startsAt: '2026-11-14T20:00:00-07:00', endsAt: '2026-11-14T23:00:00-07:00', timeZone: zone };
  for (const rules of [OLDER, NEWER])
    under(rules, () => {
      const clock = scheduleClock(schedule);
      assert.equal(clock.start, '2026-11-14T20:00:00', 'Details edits the saved start');
      assert.equal(clock.end, '2026-11-14T23:00:00', 'Details edits the saved end');
      assert.ok(eventEndCandidates(clock.start, zone).includes(clock.startOccurrence), 'its instant is one this runtime can save');
      const page = formatEventDate(eventClockInstant(schedule.startsAt, zone), zone, { short: true, zone: 'auto' });
      assert.match(page, /8:00 PM/, 'Manage → Event page');
      assert.equal(publicEventDate(schedule.startsAt, zone).time, '8:00 PM', 'the public page');
    });
});
