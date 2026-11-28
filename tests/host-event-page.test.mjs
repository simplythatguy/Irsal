import test from 'node:test';
import assert from 'node:assert/strict';

const {
  completeTask,
  hostFacts,
  planCountLabel,
  publishedSnapshot,
} = await import('../components/event-page/host-page-model.ts');
const { eventDateLine, hostPageState, publicPageState } = await import('../lib/event-page-state.ts');

const snapshot = {
  title: 'Welcome Back Night',
  organizer: 'Northgate Student Union',
  description: 'Music and food trucks.',
  date: 'Friday 30 October',
  time: '7:00 PM',
  venue: 'Student Union Courtyard',
  location: { address: 'Student Union Courtyard', lat: 43.66, lng: -79.39 },
  website: '',
  startsAt: '2026-11-06T19:00:00-05:00',
  endsAt: '2026-11-06T22:00:00-05:00',
  timeZone: 'America/Toronto',
  coverAssetId: '20000000-0000-4000-8000-000000000001',
};
const registration = (patch = {}) => ({
  state: 'open',
  snapshot,
  registered: 42,
  capacity: 150,
  ...patch,
});
const task = (id, done = false, due = null) => ({
  id,
  title: 'Task ' + id,
  phase: 'prepare',
  done,
  status: done ? 'done' : 'todo',
  due,
  owner: '',
  notes: '',
});

test('a draft page keeps its snapshot private', () => {
  assert.equal(publishedSnapshot(registration({ state: 'draft' })), null);
  assert.equal(publishedSnapshot(registration({ state: 'closed' })), snapshot);
});

test('host facts count only posts their platform confirmed live, and real guests', () => {
  const facts = hostFacts({
    schedule: { startsAt: snapshot.startsAt, endsAt: snapshot.endsAt, timeZone: snapshot.timeZone },
    settled: false,
    registration: registration(),
    checkedIn: 0,
    deliveries: [
      { status: 'published' },
      { status: 'scheduled' },
      { status: 'failed' },
      { status: 'published' },
      { status: 'processed' },
      { status: 'queued' },
      { status: 'unconfirmed' },
      { status: 'cancelled' },
    ],
    now: Date.parse('2026-11-01T12:00:00Z'),
  });
  assert.deepEqual(facts, {
    moment: 'upcoming',
    settled: false,
    published: true,
    going: 42,
    capacity: 150,
    checkedIn: 0,
    postsLive: 2,
  });
  assert.equal(hostPageState(facts).status.text, '42\u00a0going · 108\u00a0left · 2\u00a0posts live');
  const draft = hostFacts({ ...facts, schedule: { startsAt: null, endsAt: null, timeZone: null }, registration: null, deliveries: [], now: 0 });
  assert.equal(draft.published, false);
  assert.equal(draft.going, 0);
});

test('completing a task marks it done and counts real progress', () => {
  const plan = {
    tasks: [task('a', true), task('b'), task('c'), task('d', true)],
    agenda: [],
    expenses: [],
  };
  const next = completeTask(plan, 'b');
  assert.equal(next.tasks[1].done, true);
  assert.equal(next.tasks[1].status, 'done');
  assert.equal(next.tasks[2].done, false);
  assert.equal(planCountLabel(next), '3 of 4 done');
  assert.equal(plan.tasks[1].done, false, 'the saved plan is not mutated');
});

test('View as guest computes the same state as the public page for an unregistered guest', () => {
  const event = {
    ...snapshot,
    open: true,
    full: false,
    ticketing: {
      currency: 'cad',
      waitlistEnabled: true,
      hasHiddenTickets: false,
      tickets: [{ hidden: false, available: true, full: false, remaining: 5, price: 0 }],
    },
  };
  const viewer = { registration: 'none', checkedIn: false, invitation: null };
  const now = Date.parse('2026-11-01T12:00:00Z');
  const state = publicPageState(event, now, viewer);
  assert.deepEqual(state.status, { text: '5\u00a0spots left', tone: 'action' });
  assert.deepEqual(state.main, { kind: 'register', label: 'Register' });
  assert.equal(eventDateLine(event, event, { now }), 'Friday 6 November · 7:00–10:00 PM');
  const closed = publicPageState({ ...event, open: false }, now, viewer);
  assert.equal(closed.status.text, 'Registration closed');
  assert.equal(closed.main, null);
});
