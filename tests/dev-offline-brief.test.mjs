import test from 'node:test';
import assert from 'node:assert/strict';
import { briefSchedule, monthIndex, parseBrief } from '../lib/dev-offline/brief.ts';

const now = new Date('2026-11-02T09:00:00Z');
const clock = (hour, minute = 0) => ({ hour, minute });

/** What a brief says, in the terms a reader checks: name, day, times, place. */
function read(text) {
  const brief = parseBrief(text);
  return {
    title: brief.title,
    date: brief.date?.kind === 'calendar' ? [brief.date.month + 1, brief.date.day, brief.date.year] : brief.date?.text,
    start: brief.time?.start,
    end: brief.time?.end,
    venue: brief.venue,
  };
}

const briefs = [
  [
    "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa",
    { title: "Zack & Ashley's Wedding", date: [11, 10, undefined], start: clock(18), end: clock(22), venue: 'Burj Khalifa' },
  ],
  [
    'Make a poster for Spring Mixer on May 3 at 7 pm at Hall B',
    { title: 'Spring Mixer', date: [5, 3, undefined], start: clock(19), end: undefined, venue: 'Hall B' },
  ],
  [
    'Design Week Novemeber 3rd 6-10pm at The Roxy',
    { title: 'Design Week', date: [11, 3, undefined], start: clock(18), end: clock(22), venue: 'The Roxy' },
  ],
  [
    'book club fri, dec. 5th from 6 till 10:30pm @the corner cafe',
    { title: 'book club', date: [12, 5, undefined], start: clock(18), end: clock(22, 30), venue: 'corner cafe' },
  ],
  [
    'Sept 20 2027 Harvest Gala 7pm-11pm at Museum of Modern Art',
    { title: 'Harvest Gala', date: [9, 20, 2027], start: clock(19), end: clock(23), venue: 'Museum of Modern Art' },
  ],
  [
    'Diwali night 10 Nov 6 to 10 at Community Hall',
    { title: 'Diwali night', date: [11, 10, undefined], start: clock(18), end: clock(22), venue: 'Community Hall' },
  ],
  [
    'zack and ashleys wedding nov 10 6pm until 10pm at burj khalifa',
    { title: 'zack and ashleys wedding', date: [11, 10, undefined], start: clock(18), end: clock(22), venue: 'burj khalifa' },
  ],
  [
    'Poster for the Quiz Night on the 3rd of December at 7:30 p.m. at The Crown',
    { title: 'Quiz Night', date: [12, 3, undefined], start: clock(19, 30), end: undefined, venue: 'The Crown' },
  ],
  [
    'Rooftop Jazz Night on Saturday 14 November 2026 at 8 pm at Skyline Terrace',
    { title: 'Rooftop Jazz Night', date: [11, 14, 2026], start: clock(20), end: undefined, venue: 'Skyline Terrace' },
  ],
  [
    'Event Horizon Party Dec 31 10pm to 2am at The Loft',
    { title: 'Event Horizon Party', date: [12, 31, undefined], start: clock(22), end: clock(2), venue: 'The Loft' },
  ],
  [
    'Late show tomorrow 11-2am @ basement club',
    { title: 'Late show', date: 'tomorrow', start: clock(23), end: clock(2), venue: 'basement club' },
  ],
  [
    'Welcome back night for new students on Friday at 8pm in the Student Union Courtyard, free, with a poster.',
    { title: 'Welcome back night', date: 'Friday', start: clock(20), end: undefined, venue: 'Student Union Courtyard' },
  ],
  [
    'A live music night at the warehouse, this Friday at 8.',
    { title: 'Live Music Night', date: 'this Friday', start: clock(20), end: undefined, venue: 'The Warehouse' },
  ],
  [
    'An open mic at the old library on Dec 5 at 7pm',
    { title: 'Open Mic', date: [12, 5, undefined], start: clock(19), end: undefined, venue: 'The Old Library' },
  ],
];

for (const [text, expected] of briefs)
  test(`reads ${JSON.stringify(text)}`, () => assert.deepEqual(read(text), expected));

test('a bare range that ends on a smaller hour is daytime; one that grows stays evening', () => {
  const range = (text) => [read(text).start, read(text).end];
  assert.deepEqual(range('Open studio Dec 5 9 to 5 at The Barn'), [clock(9), clock(17)]);
  assert.deepEqual(range('Brunch Dec 5 11 to 2 at The Barn'), [clock(11), clock(14)]);
  assert.deepEqual(range('Market Dec 5 12 to 4 at The Barn'), [clock(12), clock(16)]);
  assert.deepEqual(range('Diwali night 10 Nov 6 to 10 at Community Hall'), [clock(18), clock(22)]);
  assert.deepEqual(range('Late show tomorrow 11-2am @ basement club'), [clock(23), clock(2)]);
});

test('a name alone stays the name, even when it starts with a request word', () => {
  assert.deepEqual(parseBrief('Design Week'), { title: 'Design Week' });
  assert.deepEqual(parseBrief('The Long Table'), { title: 'The Long Table' });
});

test('every printed fact is a verbatim excerpt of the brief', () => {
  const text = "Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa";
  const brief = parseBrief(text);
  assert.equal(brief.date.text, 'Nove 10');
  assert.equal(brief.time.text, '6pm until 10pm');
  for (const line of [brief.title, brief.date.text, brief.time.text, brief.venue])
    assert.ok(text.includes(line), line);
});

test('misspelled and abbreviated months resolve, ordinary words do not', () => {
  for (const [word, month] of [['Nove', 10], ['Novemeber', 10], ['Sept', 8], ['dec.', 11], ['Febuary', 1], ['jan', 0]])
    assert.equal(monthIndex(word), month, word);
  for (const word of ['Wedding', 'Mixer', 'Jane', 'Design', 'Spring', 'on'])
    assert.equal(monthIndex(word), -1, word);
});

test('the schedule is the stated clock time in the host zone, with an end after midnight on the next day', () => {
  assert.deepEqual(
    briefSchedule(parseBrief("Zack & Ashley's Wedding Nove 10 6pm until 10pm @ Burj Khalifa"), 'Asia/Dubai', now),
    { startsAt: '2026-11-10T18:00:00+04:00', endsAt: '2026-11-10T22:00:00+04:00' },
  );
  assert.deepEqual(
    briefSchedule(parseBrief('Event Horizon Party Dec 31 10pm to 2am at The Loft'), 'America/New_York', now),
    { startsAt: '2026-12-31T22:00:00-05:00', endsAt: '2027-01-01T02:00:00-05:00' },
  );
});

test('a date without a year is its next occurrence, and no date leaves the default schedule', () => {
  assert.equal(briefSchedule(parseBrief('Picnic Oct 3 at noon'), 'UTC', now).startsAt, '2027-10-03T12:00:00+00:00');
  assert.equal(briefSchedule(parseBrief('Quiz at 8pm @ The Crown'), 'UTC', now), null);
  assert.deepEqual(
    briefSchedule(parseBrief('Book swap Friday'), 'UTC', now),
    { startsAt: '2026-11-06T19:00:00+00:00', endsAt: null },
  );
});

test('a sentence about the poster states no date, time or place', () => {
  const brief = parseBrief('I dont like the poster thats currently there, generate a couple for me to choose from');
  assert.equal(brief.date, undefined);
  assert.equal(brief.time, undefined);
  assert.equal(brief.venue, undefined);
  assert.equal(parseBrief('Movie night Friday at 8 in the evening').venue, undefined, 'a time of day is not a place');
});

test('"this Friday at 8" is the coming Friday at 8 PM in the host zone', () => {
  assert.deepEqual(
    briefSchedule(parseBrief('A live music night at the warehouse, this Friday at 8.'), 'Asia/Dubai', now),
    { startsAt: '2026-11-06T20:00:00+04:00', endsAt: null },
  );
});
