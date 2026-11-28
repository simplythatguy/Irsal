import test from 'node:test';
import assert from 'node:assert/strict';

const { manageValues, manageGroups, manageLayout, manageLead, ticketSummary } = await import('../lib/event-manage-values.ts');
const { formatMoney } = await import('../lib/event-money.ts');

const ticket = (patch = {}) => ({ price: 0, capacity: null, ...patch });
const plan = (patch = {}) => ({ currency: 'USD', tasks: [], agenda: [], expenses: [], reflection: '', ...patch });
const facts = (patch = {}) => ({
  stage: 'live',
  schedule: { startsAt: null, endsAt: null, timeZone: null },
  date: '',
  venue: '',
  posters: 0,
  ownBranding: false,
  ...patch,
});
const text = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.tone ? `${value.text} [${value.tone}]` : value.text]));

test('a fully set up live event reports every row with something to say', () => {
  const values = manageValues(
    facts({
      schedule: { startsAt: '2026-10-30T23:00:00Z', endsAt: null, timeZone: 'America/Toronto' },
      venue: 'Student Union Courtyard',
      posters: 4,
      organization: 'Northgate Student Union',
      registration: { state: 'open', capacity: 150, registered: 42 },
      ticketing: { tickets: [ticket()], currency: 'cad', questions: [{}], listing: 'unlisted' },
      shared: 3,
      postGuests: 24,
      sources: 3,
      invitations: { sent: 12, accepted: 5 },
      scheduled: 'Reminder Thu 9:00 AM',
      readiness: [{ status: 'ready' }, { status: 'ready' }],
      sessions: { enabled: true, count: 3 },
      hub: { enabled: false },
      plan: plan({
        tasks: Array.from({ length: 9 }, (_, index) => ({ done: index < 4 })),
        agenda: Array.from({ length: 6 }, () => ({})),
        expenses: [
          { estimated: 40000, actual: 42000 },
          { estimated: 20000, actual: null },
        ],
      }),
    }),
  );
  assert.deepEqual(text(values), {
    details: 'Fri 30 Oct · Student Union Courtyard',
    tickets: 'Free · 108 left',
    questions: '1 question',
    page: 'Live · Unlisted',
    plan: '4 of 9 done · $420 of $600',
    poster: '4 sizes',
    posts: '3 live · 24 guests [result]',
    invitations: '12 sent · 5 accepted [result]',
    emails: 'Reminder Thu 9:00 AM',
    'check-in': 'Ready [result]',
    'run-of-show': '6 items',
    sessions: '3 sessions',
    reports: '3 sources',
  });
  assert.deepEqual(values.plan.progress, { value: 4, max: 9 });
  assert.deepEqual(values.tickets.progress, { value: 42, max: 150 });
});

test('a plan counts what is to do until one is done, then its done count, and is done when every task is', () => {
  assert.deepEqual(manageValues(facts({ plan: plan({ tasks: [{ done: false }, { done: false }] }) })).plan, {
    text: '2 to do',
    done: false,
  });
  assert.deepEqual(manageValues(facts({ plan: plan({ tasks: [{ done: true }, { done: false }] }) })).plan, {
    text: '1 of 2 done',
    progress: { value: 1, max: 2 },
    done: false,
  });
  assert.equal(manageValues(facts({ plan: plan({ tasks: [{ done: true }] }) })).plan.done, true);
});

test('rows without a meaningful value show none, never a zero count', () => {
  assert.deepEqual(text(manageValues(facts({ plan: plan(), shared: 0, postGuests: 0, orders: 0, invitations: { sent: 0, accepted: 0 }, ticketing: null, registration: null }))), {
    poster: 'Make one [needs]',
  });
});

test('needs-you values: an unpublished page, open checks, a stalled paid event, thanks and notes after', () => {
  const paid = { tickets: [ticket({ price: 1500 })], currency: 'cad', questions: [], listing: 'public' };
  const draft = manageValues(facts({ stage: 'draft', registration: { state: 'draft', capacity: null, registered: 0 }, ticketing: paid, readiness: [{ status: 'attention' }, { status: 'attention' }] }));
  assert.deepEqual(draft.page, { text: 'Not published', tone: 'needs', done: false });
  assert.deepEqual(draft['check-in'], { text: '2 things to check', tone: 'needs' });
  assert.equal(draft.tickets.text, formatMoney(1500, 'cad') + ' · Unlimited');
  assert.equal(draft.questions, undefined, 'the default form has nothing to report');
  assert.deepEqual(manageValues(facts({ ticketing: paid, stalled: true, discounts: [] })).discounts, { text: 'Registrations slowed · add one', tone: 'needs' });
  assert.equal(manageValues(facts({ ticketing: { ...paid, tickets: [ticket()] }, stalled: true, discounts: [] })).discounts, undefined, 'free events need no discount');
  assert.deepEqual(manageValues(facts({ ticketing: paid, stalled: true, discounts: [{ enabled: true }, { enabled: false }] })).discounts, { text: '1 offer' });
  const after = manageValues(facts({ stage: 'settled', checkedIn: 38, plan: plan() }));
  assert.deepEqual(after['thank-you'], { text: 'Ready for 38 guests', tone: 'needs' });
  assert.deepEqual(after.notes, { text: 'Write what worked', tone: 'needs' });
  assert.equal(manageValues(facts({ stage: 'settled', checkedIn: 0, plan: plan({ reflection: 'Good night' }) }))['thank-you'], undefined);
  assert.deepEqual(manageValues(facts({ stage: 'settled', plan: plan({ reflection: 'Good night' }) })).notes, { text: 'Written' });
});

test('Orders counts paid orders when they are known', () => {
  assert.equal(manageValues(facts({ orders: 3 })).orders.text, '3 orders');
  assert.equal(manageValues(facts({ orders: 1 })).orders.text, '1 order');
  assert.equal(manageValues(facts()).orders, undefined);
});

test('ticket values count down and say when the event is full', () => {
  const free = { tickets: [ticket({ capacity: 60 }), ticket({ capacity: 40 })], currency: 'cad', questions: [], listing: 'unlisted' };
  assert.equal(ticketSummary(free, null), 'Free · 100 spots');
  assert.equal(ticketSummary(free, null, 30), 'Free · 70 left');
  assert.equal(ticketSummary(free, 30, 30), 'Free · Full');
  assert.equal(ticketSummary(free, 1), 'Free · 1 spot');
});

test('the current stage leads and This event always closes the list', () => {
  const order = (stage) => manageGroups({ stage, paid: false, settled: stage === 'settled' }).map((group) => group.title);
  assert.deepEqual(order('draft'), ['Get ready', 'Bring people', 'On the day', 'After', 'This event']);
  assert.deepEqual(order('live'), ['Bring people', 'Get ready', 'On the day', 'After', 'This event']);
  assert.deepEqual(order('event_day'), ['On the day', 'Get ready', 'Bring people', 'After', 'This event']);
  assert.deepEqual(order('settled'), ['After', 'Get ready', 'Bring people', 'On the day', 'This event']);
  const labels = (input) => manageGroups(input).flatMap((group) => group.rows.map((row) => row.label));
  assert.ok(labels({ stage: 'live', paid: true, settled: false }).includes('Orders'));
  assert.ok(!labels({ stage: 'live', paid: false, settled: false }).includes('Orders'));
  assert.ok(labels({ stage: 'settled', paid: false, settled: true }).includes('Reopen'));
  assert.ok(labels({ stage: 'live', paid: false, settled: false }).includes('Mark as ended'));
});

const draftValues = (patch = {}) =>
  manageValues(
    facts({
      stage: 'draft',
      schedule: { startsAt: '2026-10-30T23:00:00Z', endsAt: null, timeZone: 'UTC' },
      venue: 'Courtyard',
      posters: 1,
      registration: { state: 'draft', capacity: null, registered: 0 },
      ticketing: { tickets: [ticket()], currency: 'cad', questions: [], listing: 'unlisted' },
      plan: plan({ tasks: [{ done: true }, { done: false }] }),
      ...patch,
    }),
  );

test('every job shows only rows with something to report; silent rows wait in More tools', () => {
  const layout = manageLayout(manageGroups({ stage: 'draft', paid: false, settled: false }), draftValues(), { going: 0, capacity: null, checkedIn: 0 });
  assert.equal(layout.lead.group.title, 'Get ready');
  assert.deepEqual(
    layout.lead.items.map((item) => [item.label, item.state?.text, item.state?.tone]),
    [
      ['Details', 'Fri 30 Oct · Courtyard', undefined],
      ['Tickets', 'Free · Unlimited', undefined],
      ['Event page', 'Not published', 'needs'],
      ['Plan', '1 of 2 done', 'needs'],
      ['Poster', '1 size', undefined],
    ],
    'what is still undone in a leading Get ready asks for the host',
  );
  assert.deepEqual(layout.lead.headline, { value: 3, rest: ' of 5', max: 5, phrase: '3 of 5 ready' });
  assert.deepEqual(layout.groups, [], 'nothing else has anything to report yet');
  assert.deepEqual(
    layout.more.map((entry) => entry.label).slice(0, 4),
    ['Questions', 'Branding', 'Posts', 'Invitations'],
  );
  assert.equal(layout.event.title, 'This event');
});

test('the leading job keeps its next step in blue even before it has anything to report', () => {
  const values = draftValues({ plan: plan() });
  const layout = manageLayout(manageGroups({ stage: 'draft', paid: false, settled: false }), values, { going: 0, capacity: null, checkedIn: 0 });
  const plan_ = layout.lead.items.find((item) => item.label === 'Plan');
  assert.deepEqual([plan_.state, plan_.next], [{ text: 'Add tasks', tone: 'needs' }, true]);
  assert.deepEqual(
    layout.lead.items.map((item) => item.label),
    ['Details', 'Tickets', 'Event page', 'Plan', 'Poster'],
    'the next step keeps its place among the rows',
  );
  assert.ok(!layout.more.some((entry) => entry.label === 'Plan'));
  const started = manageLayout(
    manageGroups({ stage: 'draft', paid: false, settled: false }),
    draftValues({ plan: plan({ tasks: [{ done: false }, { done: false }] }) }),
    { going: 0, capacity: null, checkedIn: 0 },
  );
  assert.deepEqual(
    started.lead.items.find((item) => item.label === 'Plan').state.text,
    '2 to do',
    'an untouched plan says what is to do, never asks to start a task that exists',
  );
  const live = manageLayout(manageGroups({ stage: 'live', paid: false, settled: false }), {}, { going: 3, capacity: null, checkedIn: 0 });
  assert.deepEqual(live.lead.items.map((item) => [item.label, item.state.text]), [['Posts', 'Share it']]);
});

test('blue ink belongs to the leading job, or to every job in the event week', () => {
  const values = { ...draftValues(), 'check-in': { text: '1 thing to check', tone: 'needs' } };
  const groups = manageGroups({ stage: 'draft', paid: false, settled: false });
  const layout = (eventWeek) => manageLayout(groups, values, { going: 0, capacity: null, checkedIn: 0, eventWeek });
  const quiet = layout(false);
  assert.deepEqual(quiet.groups, [], 'a quiet single row waits in More tools');
  assert.deepEqual(quiet.more.find((item) => item.label === 'Check-in setup').state, { text: '1 thing to check', tone: undefined });
  const week = layout(true);
  assert.deepEqual(
    week.groups.map((group) => [group.title, group.items.map((item) => [item.label, item.state])]),
    [['On the day', [['Check-in setup', { text: '1 thing to check', tone: 'needs' }]]]],
    'a row that needs the host keeps its job on show, under the job’s name',
  );
});

test('every job on show is named; one-row jobs fold into More tools with their values', () => {
  const values = {
    ...draftValues(),
    posts: { text: '1 live', tone: 'result' },
    invitations: { text: '3 sent' },
    'check-in': { text: '1 thing to check' },
    reports: { text: '1 of 1 in' },
  };
  const layout = manageLayout(manageGroups({ stage: 'draft', paid: false, settled: false }), values, { going: 1, capacity: null, checkedIn: 0 });
  assert.deepEqual(
    layout.groups.map((group) => [group.title, group.items.map((item) => item.label)]),
    [['Bring people', ['Posts', 'Invitations']]],
  );
  assert.deepEqual(
    layout.more.filter((item) => item.state).map((item) => [item.label, item.state.text]),
    [['Check-in setup', '1 thing to check'], ['Reports', '1 of 1 in']],
  );
  const labels = layout.more.map((item) => item.label);
  assert.deepEqual(
    labels.slice(labels.indexOf('Check-in setup')),
    ['Check-in setup', 'Run of show', 'Sessions and agenda', 'Attendee hub', 'Reports', 'Thank-you message', 'Notes'],
    'More tools keeps job order',
  );
});

test('Reports says what only it knows, never the going count the page already leads with', () => {
  const reports = (patch) => manageValues(facts({ registration: { state: 'open', capacity: null, registered: 4 }, ...patch })).reports?.text;
  assert.equal(reports({}), undefined);
  assert.equal(reports({ sources: 3 }), '3 sources');
  assert.equal(reports({ sources: 3, recent: 2 }), '2 this week');
  assert.equal(reports({ recent: 2, checkedIn: 1 }), '1 of 4 in');
  assert.equal(reports({ stage: 'event_day', recent: 2, checkedIn: 1 }), '2 this week', 'Check-in setup already counts the door that day');
  assert.equal(reports({ stage: 'settled', checkedIn: 3 }), '3 came of 4');
});

test('a published event still preparing leads with Get ready until its first guest, then Bring people', () => {
  const values = draftValues({ stage: 'live', registration: { state: 'open', capacity: null, registered: 0 } });
  assert.equal(manageLead('live', values, { going: 0 }), 'ready');
  assert.equal(manageLead('live', values, { going: 2 }), 'people', 'people going make bringing more the job');
  const ready = draftValues({ registration: { state: 'open', capacity: null, registered: 0 }, plan: plan({ tasks: [{ done: true }] }) });
  assert.equal(manageLead('live', ready, { going: 0 }), 'people');
  assert.equal(manageLead('event_day', values, { going: 1 }), 'day');
  assert.deepEqual(
    manageGroups({ stage: 'live', paid: false, settled: false, lead: 'ready' }).map((group) => group.id),
    ['ready', 'people', 'day', 'after', 'event'],
  );
});

test('each moment leads with its own progress', () => {
  const lead = (stage, counts) => manageLayout(manageGroups({ stage, paid: false, settled: stage === 'settled' }), {}, counts).lead.headline;
  assert.deepEqual(lead('live', { going: 42, capacity: 150, checkedIn: 0 }), { value: 42, rest: ' of 150 going', max: 150, phrase: '42 of 150 going' });
  assert.deepEqual(lead('live', { going: 42, capacity: null, checkedIn: 0 }), { value: 42, rest: ' going', max: null, phrase: '42 going' });
  assert.equal(lead('live', { going: 0, capacity: 150, checkedIn: 0 }), null, 'no zero counts');
  assert.deepEqual(lead('event_day', { going: 42, capacity: null, checkedIn: 12 }), { value: 12, rest: ' of 42 in', max: 42, phrase: '12 of 42 checked in' });
  assert.deepEqual(lead('settled', { going: 42, capacity: null, checkedIn: 38 }), { value: 38, rest: ' came', max: 42, phrase: '38 came' });
});
