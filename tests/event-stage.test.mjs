import test from 'node:test';
import assert from 'node:assert/strict';

const { stagePanel, registrationStall, postAttribution, nextTaskValue } = await import('../lib/event-stage.ts');
const { ticketSummary } = await import('../lib/event-manage-values.ts');
const { formatMoney } = await import('../lib/event-money.ts');

const DAY = 86400000;
const now = Date.parse('2026-10-31T15:00:00Z');
const ticket = (patch = {}) => ({ id: 't1', name: 'General', price: 0, capacity: null, ...patch });
const settings = (patch = {}) => ({ currency: 'cad', tickets: [ticket()], questions: [], listing: 'unlisted', ...patch });

const input = (patch = {}) => ({
  stage: 'live',
  now,
  schedule: { startsAt: new Date(now + 10 * DAY).toISOString(), endsAt: null, timeZone: 'UTC' },
  facts: { going: 42, capacity: 150, checkedIn: 0 },
  venue: 'Student Union Courtyard',
  pinned: false,
  slug: 'welcome-back',
  host: 'irsal.ai',
  ticketing: settings(),
  hasTasks: false,
  ...patch,
});
const ids = (panel) => panel.rows.map((row) => row.id ?? row.kind);

test('draft shows what is set with a tick and what is missing with its one action', () => {
  const panel = stagePanel(input({ stage: 'draft', facts: { going: 0, capacity: 150, checkedIn: 0 } }));
  assert.equal(panel.title, 'Ready to publish · 3 of 4');
  assert.deepEqual(panel.rows, [
    { kind: 'ready', id: 'tickets', label: 'Tickets', value: 'Free · 150 spots', to: 'tickets' },
    { kind: 'ready', id: 'questions', label: 'Questions', value: 'Name and email', to: 'questions' },
    { kind: 'missing', id: 'spot', label: 'Exact spot for directions', action: 'Add spot', to: 'details' },
    { kind: 'ready', id: 'page', label: 'Event page', value: 'Unlisted', detail: 'irsal.ai/e/welcome-back', to: 'page' },
  ]);
});

test('draft rows follow the saved setup', () => {
  const panel = stagePanel(
    input({
      stage: 'draft',
      pinned: true,
      facts: { going: 0, capacity: null, checkedIn: 0 },
      ticketing: settings({
        tickets: [ticket({ price: 1200 }), ticket({ id: 't2', price: 2000 })],
        questions: [{}, {}],
        listing: 'public',
      }),
    }),
  );
  assert.deepEqual(
    panel.rows.map((row) => row.value),
    ['From ' + formatMoney(1200, 'cad') + ' · Unlimited', 'Name, email and 2 questions', 'Student Union Courtyard', 'Listed'],
  );
  const placeless = stagePanel(input({ stage: 'draft', venue: '', ticketing: undefined }));
  assert.deepEqual(placeless.rows, [
    { kind: 'missing', id: 'spot', label: 'Where it happens', action: 'Add place', to: 'details' },
  ]);
});

test('registrations stall after three quiet days while spots remain and the event is more than two days away', () => {
  const base = { now, startsAt: new Date(now + 10 * DAY).toISOString(), going: 42, capacity: 150 };
  assert.equal(registrationStall({ ...base, daily: [{ date: '2026-10-28', registrations: 3 }] }), '2026-10-28');
  assert.equal(registrationStall({ ...base, daily: [{ date: '2026-10-29', registrations: 3 }] }), null);
  assert.equal(registrationStall({ ...base, daily: [] }), null, 'never started is not stalled');
  assert.equal(registrationStall({ ...base, going: 150, daily: [{ date: '2026-10-20', registrations: 3 }] }), null, 'full');
  assert.equal(
    registrationStall({ ...base, startsAt: new Date(now + 2 * DAY).toISOString(), daily: [{ date: '2026-10-20', registrations: 3 }] }),
    null,
    'too close to the start',
  );
  assert.equal(registrationStall({ ...base, startsAt: null, daily: [{ date: '2026-10-20', registrations: 3 }] }), null);
});

const report = (daily, posts = []) => ({ daily, posts });
const post = (id, platform, going, checked_in = 0, account = '') => ({ id, platform, account, going, checked_in });

test('live shows this week: the stall nudge, the next scheduled send and the next task', () => {
  const panel = stagePanel(
    input({
      ticketing: settings({ tickets: [ticket({ price: 1500 })] }),
      discounts: [],
      report: report([{ date: '2026-10-27', registrations: 4 }], [post('a', 'instagram', 18), post('b', 'x', 6), post('c', 'linkedin', 0)]),
      messages: [
        { kind: 'message', state: 'confirmed', cancelledAt: null, sendAt: '2026-11-05T09:00:00Z', recipientCount: 42 },
        { kind: 'message', state: 'confirmed', cancelledAt: null, sendAt: '2026-10-30T09:00:00Z', recipientCount: 40 },
      ],
      hasTasks: true,
    }),
  );
  assert.equal(panel.title, 'This week');
  assert.deepEqual(panel.rows, [
    { kind: 'nudge', id: 'stalled', icon: 'attention', label: 'Registrations slowed since Tuesday', action: 'Offer a discount', to: 'discounts' },
    { kind: 'value', id: 'scheduled', icon: 'bell', label: 'Message to 42 guests', value: 'Thu 9:00 AM', to: 'message' },
    { kind: 'task' },
  ]);
});

test('posts that brought guests are attributed by platform, busiest first, for the stats line', () => {
  assert.deepEqual(postAttribution([post('a', 'instagram', 18), post('b', 'x', 6), post('c', 'linkedin', 0)]), {
    label: 'Your Instagram and X posts brought',
    going: 24,
  });
  assert.deepEqual(postAttribution([post('a', 'x', 1)]), { label: 'Your X post brought', going: 1 });
  assert.equal(postAttribution([post('c', 'linkedin', 0)]), null);
  assert.equal(postAttribution(undefined), null);
});

test('the stall nudge stays off while registrations flow and shares again for free or discounted events', () => {
  const flowing = stagePanel(input({ report: report([{ date: '2026-10-30', registrations: 2 }]) }));
  assert.deepEqual(ids(flowing), []);
  const quiet = report([{ date: '2026-10-20', registrations: 2 }]);
  const free = stagePanel(input({ report: quiet }));
  assert.deepEqual(free.rows[0], { kind: 'nudge', id: 'stalled', icon: 'attention', label: 'Registrations slowed since 20 Oct', action: 'Share again', to: 'share' });
  const paid = settings({ tickets: [ticket({ price: 1500 })] });
  assert.deepEqual(ids(stagePanel(input({ report: quiet, ticketing: paid }))), [], 'waits for the offers');
  const offering = stagePanel(input({ report: quiet, ticketing: paid, discounts: [{ enabled: true }] }));
  assert.equal(offering.rows[0].action, 'Share again');
});

test('queued guest reminders count as the next send; confirmations and past sends do not', () => {
  const email = (patch) => ({ state: 'queued', purpose: 'reminder', sendAt: '2026-11-02T14:00:00Z', ...patch });
  const panel = stagePanel(
    input({
      emails: [email(), email(), email({ purpose: 'confirmation' }), email({ sendAt: '2026-10-30T14:00:00Z' })],
      messages: [{ kind: 'message', state: 'confirmed', cancelledAt: '2026-10-30T00:00:00Z', sendAt: '2026-11-01T09:00:00Z', recipientCount: 9 }],
    }),
  );
  assert.deepEqual(panel.rows, [
    { kind: 'value', id: 'scheduled', icon: 'bell', label: 'Reminder to 2 guests', value: 'Mon 2:00 PM', to: 'emails' },
  ]);
});

test('event day shows the run of show now and next, then a walk-in', () => {
  const agenda = (title, time) => ({ id: title, title, time, duration: 30, owner: '', notes: '', done: false });
  const panel = stagePanel(
    input({
      stage: 'event_day',
      agenda: { items: [], current: agenda('Food trucks open', '19:30'), next: { ...agenda('Brunch', '12:00'), dayOffset: 1 } },
    }),
  );
  assert.equal(panel.title, 'Run of show');
  assert.deepEqual(panel.rows, [
    { kind: 'value', id: 'now', icon: 'now', label: 'Now · Food trucks open', value: '7:30 PM', to: 'plan.run_of_show' },
    { kind: 'value', id: 'next', icon: 'next', label: 'Next · Brunch', value: '12:00 PM · Day 2', to: 'plan.run_of_show' },
    { kind: 'value', id: 'walk_in', icon: 'walk_in', label: 'Walk-in guest', value: 'Add guest', to: 'guests.add' },
  ]);
  const empty = stagePanel(input({ stage: 'event_day', agenda: { items: [], current: null, next: null } }));
  assert.equal(empty.title, 'On the day');
  assert.deepEqual(empty.rows[0], { kind: 'value', id: 'run_of_show', icon: 'next', label: 'Run of show', value: 'Add', to: 'plan.run_of_show' }, 'event day always offers its run of show');
  const finished = stagePanel(input({ stage: 'event_day', agenda: { items: [{}, {}], current: null, next: null } }));
  assert.equal(finished.rows[0].value, 'All 2 done');
  assert.deepEqual(ids(stagePanel(input({ stage: 'event_day' }))), ['walk_in'], 'an unread plan adds no guess');
});

test('after shows where guests came from, then wraps up with the report and notes, never zero counts', () => {
  const panel = stagePanel(
    input({
      stage: 'settled',
      facts: { going: 142, capacity: 150, checkedIn: 118 },
      report: report([], [post('a', 'instagram', 40, 34, '@northgatesu'), post('b', 'linkedin', 25, 21, 'Northgate SU'), post('c', 'x', 3, 0)]),
      reflection: '',
    }),
  );
  assert.equal(panel.title, 'Where they came from');
  assert.deepEqual(panel.rows, [
    { kind: 'value', id: 'source:a', icon: { platform: 'instagram' }, label: 'Instagram · @northgatesu', value: '34 guests', to: 'posts' },
    { kind: 'value', id: 'source:b', icon: { platform: 'linkedin' }, label: 'LinkedIn · Northgate SU', value: '21 guests', to: 'posts' },
  ]);
  assert.deepEqual(panel.after, {
    title: 'Wrap up',
    rows: [
      { kind: 'value', id: 'report', icon: 'report', label: 'Report', value: '', to: 'reports' },
      { kind: 'value', id: 'notes', icon: 'notes', label: 'Write what worked', value: 'Notes', to: 'plan.notes' },
    ],
  });
  const unattributed = stagePanel(input({ stage: 'settled', facts: { going: 9, capacity: null, checkedIn: 7 }, report: report([], []) }));
  assert.equal(unattributed.title, 'Wrap up');
  assert.deepEqual(ids(unattributed), ['report']);
  const empty = stagePanel(input({ stage: 'settled', facts: { going: 0, capacity: null, checkedIn: 0 }, report: report([], []), reflection: 'Went well' }));
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.title, 'Wrap up');
});

test('a panel never shows more than four rows', () => {
  const panel = stagePanel(
    input({
      stage: 'event_day',
      agenda: { items: [], current: { title: 'A', time: '19:00' }, next: { title: 'B', time: '20:00' } },
      messages: [{ kind: 'message', state: 'confirmed', cancelledAt: null, sendAt: '2026-11-01T09:00:00Z', recipientCount: 2 }],
      emails: [],
    }),
  );
  assert.equal(panel.rows.length, 4);
});

test('ticket summary', () => {
  assert.equal(ticketSummary(settings({ tickets: [ticket({ capacity: 60 }), ticket({ id: 't2', capacity: 40 })] }), null), 'Free · 100 spots');
  assert.equal(ticketSummary(settings(), 1), 'Free · 1 spot');
});

test('Thank guests prefills Message for those who came unless the host is already writing', async () => {
  const { ReadCache } = await import('../lib/read-cache.ts');
  const { prefillMessage, messageDraftKey } = await import('../lib/event-message-draft.ts');
  const cache = new ReadCache();
  prefillMessage(cache, 'e1', 'checked_in', 'Thank you for coming.');
  const draft = cache.peekState(messageDraftKey('e1'));
  assert.equal(draft.audience, 'checked_in');
  assert.equal(draft.text, 'Thank you for coming.');
  assert.deepEqual(draft.step, { kind: 'compose' });
  cache.rememberState(messageDraftKey('e2'), { audience: 'going', text: 'Doors at 7', step: { kind: 'compose' } });
  prefillMessage(cache, 'e2', 'checked_in', 'Thank you for coming.');
  assert.equal(cache.peekState(messageDraftKey('e2')).text, 'Doors at 7');
  cache.rememberState(messageDraftKey('e3'), { audience: 'going', text: 'Sent', step: { kind: 'sent' } });
  prefillMessage(cache, 'e3', 'checked_in', 'Thank you for coming.');
  assert.equal(cache.peekState(messageDraftKey('e3')).audience, 'checked_in');
});

test('the This week task row ends in its due day, else its owner, never its stage', () => {
  const task = (patch) => ({ due: null, owner: '', phase: 'prepare', ...patch });
  assert.equal(nextTaskValue(task({ due: '2026-11-05' }), '2026-11-01'), 'Due Thu');
  assert.equal(nextTaskValue(task({ due: '2026-11-01' }), '2026-11-01'), 'Due today');
  assert.equal(nextTaskValue(task({ due: '2026-11-02' }), '2026-11-01'), 'Due tomorrow');
  assert.equal(nextTaskValue(task({ due: '2026-10-30' }), '2026-11-01'), 'Overdue');
  assert.equal(nextTaskValue(task({ due: '2026-11-20' }), '2026-11-01'), 'Due 20 Nov');
  assert.equal(nextTaskValue(task({ due: '2027-01-08' }), '2026-11-01'), 'Due 8 Jan 2027');
  assert.equal(nextTaskValue(task({ owner: 'Sam' }), '2026-11-01'), 'Sam');
  assert.equal(nextTaskValue(task({ phase: 'promote' }), '2026-11-01'), null);
});

test('a poster that still prints the old facts leads This week and on the day, opening Poster', () => {
  const poster = { says: 'Poster says 7 PM', request: 'Update the poster: change the time to 8:00 PM. Keep everything else the same.' };
  for (const stage of ['live', 'event_day']) {
    const panel = stagePanel(input({ stage, hasTasks: true, poster }));
    assert.deepEqual(panel.rows[0], { kind: 'nudge', id: 'poster', icon: 'poster', label: 'Poster says 7 PM', action: 'Update', to: 'poster' });
  }
  assert.ok(!ids(stagePanel(input({ stage: 'draft', poster }))).includes('poster'));
  assert.ok(!ids(stagePanel(input({ hasTasks: true }))).includes('poster'));
});
