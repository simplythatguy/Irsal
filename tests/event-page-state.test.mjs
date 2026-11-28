import test from 'node:test';
import assert from 'node:assert/strict';

const { clockTime, eventMoment, guestPageState, hostPageState } = await import(
  '../lib/event-page-state.ts'
);

const guest = (patch = {}) => ({
  moment: 'upcoming',
  open: true,
  full: false,
  waitlistEnabled: true,
  spotsLeft: null,
  priceLabel: 'Free',
  invitationOnly: false,
  organizer: 'Northgate Student Union',
  registration: 'none',
  checkedIn: false,
  invitation: null,
  ...patch,
});

const guestRows = [
  {
    row: 'Invited',
    facts: guest({ invitation: { inviterName: 'Sara Ahmed', note: 'Bring a friend.' } }),
    status: { text: 'Sara Ahmed invited you', tone: 'action', quote: 'Bring a friend.' },
    main: 'Accept',
    beside: 'decline',
  },
  {
    row: 'Open, free',
    facts: guest(),
    status: { text: 'Free', tone: 'neutral' },
    main: 'Register',
    beside: 'more',
  },
  {
    row: 'Open, paid',
    facts: guest({ priceLabel: 'From $10', spotsLeft: 40 }),
    status: { text: 'From $10', tone: 'neutral' },
    main: 'Register',
    beside: 'more',
  },
  {
    row: 'Few spots left',
    facts: guest({ spotsLeft: 8 }),
    status: { text: '8\u00a0spots left', tone: 'action' },
    main: 'Register',
    beside: 'more',
  },
  {
    row: 'One spot left',
    facts: guest({ spotsLeft: 1 }),
    status: { text: '1\u00a0spot left', tone: 'action' },
    main: 'Register',
    beside: 'more',
  },
  {
    row: 'Full, waitlist open',
    facts: guest({ full: true, spotsLeft: 0 }),
    status: { text: 'Full · waitlist open', tone: 'neutral' },
    main: 'Join waitlist',
    beside: 'more',
  },
  {
    row: 'On the waitlist',
    facts: guest({ full: true, registration: 'waitlist' }),
    status: { text: 'You’re on the waitlist', tone: 'waitlist' },
    main: null,
    beside: 'more',
  },
  {
    row: 'Going',
    facts: guest({ registration: 'going' }),
    status: { text: 'You’re going', tone: 'confirmed' },
    main: 'My ticket',
    beside: 'more',
  },
  {
    row: 'Going beats a stale invitation',
    facts: guest({ registration: 'going', invitation: { inviterName: 'Sara Ahmed', note: null } }),
    status: { text: 'You’re going', tone: 'confirmed' },
    main: 'My ticket',
    beside: 'more',
  },
  {
    row: 'Past, attended',
    facts: guest({ moment: 'ended', registration: 'going', checkedIn: true }),
    status: { text: 'Ended · you went', tone: 'neutral' },
    main: 'More from Northgate Student Union',
    beside: 'more',
  },
  {
    row: 'Past',
    facts: guest({ moment: 'ended', open: false }),
    status: { text: 'Ended', tone: 'neutral' },
    main: 'More from Northgate Student Union',
    beside: 'more',
  },
  {
    row: 'Registration closed',
    facts: guest({ open: false }),
    status: { text: 'Registration closed', tone: 'neutral' },
    main: null,
    beside: 'more',
  },
  {
    row: 'Full without a waitlist',
    facts: guest({ full: true, waitlistEnabled: false }),
    status: { text: 'Full', tone: 'neutral' },
    main: null,
    beside: 'more',
  },
  {
    row: 'Payment pending',
    facts: guest({ registration: 'pending_payment' }),
    status: { text: 'Payment pending', tone: 'action' },
    main: 'View order',
    beside: 'more',
  },
];

for (const { row, facts, status, main, beside } of guestRows) {
  test(`guest state: ${row}`, () => {
    const state = guestPageState(facts);
    assert.deepEqual(state.status, status);
    assert.equal(state.main?.label ?? null, main);
    assert.equal(state.beside, beside);
  });
}

test('guest More offers Cancel registration only once registered and Leave waitlist only while waiting', () => {
  assert.deepEqual(guestPageState(guest()).more, { cancelRegistration: false, leaveWaitlist: false });
  assert.deepEqual(guestPageState(guest({ registration: 'going' })).more, { cancelRegistration: true, leaveWaitlist: false });
  assert.deepEqual(guestPageState(guest({ registration: 'waitlist' })).more, { cancelRegistration: false, leaveWaitlist: true });
  assert.deepEqual(guestPageState(guest({ moment: 'ended', registration: 'going' })).more, { cancelRegistration: false, leaveWaitlist: false });
});

test('a guest status line never contains a guest count', () => {
  for (const { facts } of guestRows)
    assert.doesNotMatch(guestPageState(facts).status.text, /\d+ (?:going|guests|registered|people|came)/);
});

const host = (patch = {}) => ({
  moment: 'upcoming',
  settled: false,
  published: true,
  going: 42,
  capacity: 150,
  checkedIn: 0,
  postsLive: 3,
  ...patch,
});

const hostRows = [
  {
    row: 'Draft',
    facts: host({ published: false, going: 0, postsLive: 0 }),
    status: { text: 'Draft · not public', tone: 'neutral' },
    main: 'Publish',
    beside: ['Invite'],
  },
  {
    row: 'Live',
    facts: host(),
    status: { text: '42\u00a0going · 108\u00a0left · 3\u00a0posts live', tone: 'neutral' },
    main: 'Share',
    beside: ['Invite', 'Message'],
  },
  {
    row: 'Live before a post is sent',
    facts: host({ postsLive: 0 }),
    status: { text: '42\u00a0going · 108\u00a0left', tone: 'neutral' },
    main: 'Share',
    beside: ['Invite', 'Message'],
  },
  {
    row: 'Live without capacity or guests',
    facts: host({ going: 0, capacity: null, postsLive: 1 }),
    status: { text: '0\u00a0going · 1\u00a0post live', tone: 'neutral' },
    main: 'Share',
    beside: ['Invite', 'Message'],
  },
  {
    row: 'Event day',
    facts: host({ moment: 'event_day', checkedIn: 28 }),
    status: { text: 'Today · 28 of 42 checked in', tone: 'neutral', progress: { done: 28, total: 42 } },
    main: 'Check in',
    beside: ['Message everyone'],
  },
  {
    row: 'Settled',
    facts: host({ moment: 'ended', settled: true, checkedIn: 38 }),
    status: { text: 'Ended · 38 of 42 came', tone: 'neutral' },
    main: 'Run it again',
    beside: ['Thank guests'],
  },
  {
    row: 'Settled by override before the date',
    facts: host({ settled: true, going: 0 }),
    status: { text: 'Ended', tone: 'neutral' },
    main: 'Run it again',
    beside: [],
  },
  {
    row: 'Event day without guests has no one to message',
    facts: host({ moment: 'event_day', going: 0 }),
    status: { text: 'Today · 0 of 0 checked in', tone: 'neutral', progress: { done: 0, total: 0 } },
    main: 'Check in',
    beside: [],
  },
  {
    row: 'Draft on its event day stays a draft',
    facts: host({ moment: 'event_day', published: false }),
    status: { text: 'Draft · not public', tone: 'neutral' },
    main: 'Publish',
    beside: ['Invite'],
  },
];

for (const { row, facts, status, main, beside } of hostRows) {
  test(`host state: ${row}`, () => {
    const state = hostPageState(facts);
    assert.deepEqual(state.status, status);
    assert.equal(state.main.label, main);
    assert.deepEqual(state.secondary.map((action) => action.label), beside);
  });
}

test('event day starts at midnight in the event time zone and lasts until it ends', () => {
  const schedule = {
    startsAt: '2026-10-31T01:00:00.000Z', // 7:00 PM 30 October in Edmonton
    endsAt: '2026-10-31T04:00:00.000Z',
    timeZone: 'America/Edmonton',
  };
  assert.equal(eventMoment(schedule, Date.parse('2026-10-30T05:59:00.000Z')), 'upcoming');
  assert.equal(eventMoment(schedule, Date.parse('2026-10-30T06:00:00.000Z')), 'event_day');
  assert.equal(eventMoment(schedule, Date.parse('2026-10-31T03:59:00.000Z')), 'event_day');
  assert.equal(eventMoment(schedule, Date.parse('2026-10-31T04:00:00.000Z')), 'ended');
});

test('without an exact end the event ends with its local start day', () => {
  const schedule = { startsAt: '2026-10-31T01:00:00.000Z', endsAt: null, timeZone: 'America/Edmonton' };
  assert.equal(eventMoment(schedule, Date.parse('2026-10-31T05:59:00.000Z')), 'event_day');
  assert.equal(eventMoment(schedule, Date.parse('2026-10-31T06:00:00.000Z')), 'ended');
});

test('a free-text schedule stays upcoming', () => {
  assert.equal(eventMoment({ startsAt: null, endsAt: null, timeZone: null }, Date.now()), 'upcoming');
});

test('the date line reads from the exact schedule in the event time zone', async () => {
  const { eventDateLine } = await import('../lib/event-page-state.ts');
  const fallback = { date: '30 October', time: '7 PM' };
  const options = { now: Date.parse('2026-10-31T12:00:00Z') };
  assert.equal(
    eventDateLine({ startsAt: '2026-10-31T01:00:00.000Z', endsAt: '2026-10-31T04:00:00.000Z', timeZone: 'America/Edmonton' }, fallback, options),
    'Friday 30 October · 7:00–10:00 PM',
  );
  assert.equal(
    eventDateLine({ startsAt: '2026-10-30T16:00:00.000Z', endsAt: '2026-10-31T01:00:00.000Z', timeZone: 'America/Edmonton' }, fallback, options),
    'Friday 30 October · 10:00 AM–7:00 PM',
  );
  assert.equal(
    eventDateLine({ startsAt: '2026-10-31T01:00:00.000Z', endsAt: null, timeZone: 'America/Edmonton' }, fallback, options),
    'Friday 30 October · 7:00 PM',
  );
  assert.equal(eventDateLine({ startsAt: null, endsAt: null, timeZone: null }, fallback, options), 'Friday 30 October · 7:00 PM');
});

test('emails print the event date as the event page does, never relative to when they are read', async () => {
  const { communicationParts } = await import('../lib/event-communications.ts');
  const email = (snapshot) =>
    communicationParts({ purpose: 'confirmation', snapshot: { title: 'Rooftop Jazz Night', venue: 'Skyline Terrace', ...snapshot }, publicUrl: 'https://irsal.ai/e/jazz', privateUrl: '' });
  assert.match(email({ date: 'November 14, 2026', time: '8:00 PM' }).when, /^Saturday 14 November( 2026)? · 8:00 PM · Skyline Terrace$/);
  assert.match(
    email({ date: 'November 14, 2026', time: '8:00 PM', startsAt: '2026-11-14T20:00:00-07:00', endsAt: '2026-11-14T23:00:00-07:00', timeZone: 'America/Edmonton' }).text,
    /\n\nSaturday 14 November( 2026)? · 8:00–11:00 PM · Skyline Terrace\n\n/,
  );
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  assert.doesNotMatch(email({ date: '', time: '', startsAt: soon, endsAt: null, timeZone: 'UTC' }).when, /^(Today|Tomorrow)/);
  assert.equal(email({ date: 'Doors at dusk', time: '', venue: '' }).when, 'Doors at dusk');
});

test('agenda times read as 12-hour clock times and free text stays as written', () => {
  assert.equal(clockTime('18:00'), '6:00 PM');
  assert.equal(clockTime('00:30'), '12:30 AM');
  assert.equal(clockTime('12:05'), '12:05 PM');
  assert.equal(clockTime('After dinner'), 'After dinner');
});

test('every schedule date reads "Friday 30 October · 7:00 PM"; typed wording counts only when it names one day', async () => {
  const { eventDateLine } = await import('../lib/event-page-state.ts');
  const { formatEventDate } = await import('../lib/moment-label.ts');
  const now = Date.parse('2026-10-31T12:00:00Z');
  const none = { startsAt: null, endsAt: null, timeZone: null };
  const line = (date, time, options = {}) => eventDateLine(none, { date, time }, { now, ...options });
  assert.equal(line('Saturday, December 12, 2026', '5 PM'), 'Saturday 12 December · 5:00 PM');
  assert.equal(line('Fri Nov 6', '7–10pm'), 'Friday 6 November · 7:00 PM');
  assert.equal(line('2026-11-14', '19:30'), 'Saturday 14 November · 7:30 PM');
  assert.equal(line('December 12', ''), 'Saturday 12 December');
  assert.equal(line('Every Friday', '7 PM'), 'Every Friday · 7 PM');
  assert.equal(line('Every Friday', '7 PM', { wording: false }), '');
  assert.equal(line('12–14 December', '', { wording: false }), '');
  assert.equal(
    eventDateLine({ startsAt: '2036-10-24T17:00:00Z', endsAt: null, timeZone: 'America/Toronto' }, { date: 'x', time: '' }, { now }),
    'Friday 24 October 2036 · 1:00 PM',
  );
  assert.equal(
    formatEventDate(Date.parse('2026-11-14T20:00:00Z'), 'UTC', { zone: true, now }),
    'Saturday 14 November · 8:00 PM UTC',
  );
});
