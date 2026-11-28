import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyEventPlan, eventPlanSchema } from '../lib/event-operations.ts';
import {
  eventCue,
  previewAgendaDelay,
  focusedEventTasks,
  parseTwoDecimalInput,
  budgetBreakEven,
  lessonChecklistSchema,
  applyLessonChecklist,
} from '../lib/event-plan-enhancements.ts';
const id = (number) =>
  `20000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const cue = (number, changes = {}) => ({
  id: id(number),
  title: `Cue ${number}`,
  time: '23:50',
  dayOffset: 0,
  duration: 30,
  owner: '',
  notes: '',
  done: false,
  ...changes,
});

test('cue selection follows saved completion and manual selection without mutating schedule', () => {
  const agenda = [
    cue(2, { dayOffset: 1, time: '00:20' }),
    cue(1),
    cue(3, { done: true }),
  ];
  const snapshot = structuredClone(agenda);
  assert.equal(eventCue(agenda, null).current.id, id(1));
  assert.equal(eventCue(agenda, null).next.id, id(2));
  assert.equal(eventCue(agenda, id(2)).current.id, id(2));
  assert.equal(eventCue(agenda, id(2)).next, null);
  assert.equal(eventCue(agenda, id(3)).current.id, id(1));
  assert.equal(eventCue([], null).current, null);
  assert.equal(eventCue([cue(1, { done: true })], null).current, null);
  assert.deepEqual(agenda, snapshot);
});

test('reviewed delay crosses midnight and shifts only current and later unfinished cues', () => {
  const earlierParallel = cue(1, { time: '23:40', duration: 120 });
  const current = cue(2);
  const completedLater = cue(3, { dayOffset: 1, time: '00:00', done: true });
  const later = cue(4, { dayOffset: 1, time: '00:20' });
  const agenda = [later, earlierParallel, current, completedLater];
  const snapshot = structuredClone(agenda);
  const preview = previewAgendaDelay(agenda, current.id, 20);
  assert.equal(preview.kind, 'ready');
  assert.deepEqual(
    preview.changes.map(({ before, after }) => [
      before.id,
      after.dayOffset,
      after.time,
      after.duration,
    ]),
    [
      [id(2), 1, '00:10', 30],
      [id(4), 1, '00:40', 30],
    ],
  );
  assert.deepEqual(preview.agenda[1], earlierParallel);
  assert.deepEqual(preview.agenda[3], completedLater);
  assert.equal(preview.overlaps.has(id(1)), true);
  assert.equal(preview.overlaps.has(id(2)), true);
  assert.deepEqual(agenda, snapshot);
  assert.equal(
    eventPlanSchema.safeParse({ ...emptyEventPlan(), agenda: preview.agenda })
      .success,
    true,
  );
});

test('delay rejects missing/completed cues, fractional and oversized delays and day overflow', () => {
  for (const minutes of [0, -1, 1.5, NaN, 1441])
    assert.equal(previewAgendaDelay([cue(1)], id(1), minutes).kind, 'invalid');
  assert.equal(previewAgendaDelay([cue(1)], id(2), 10).kind, 'invalid');
  assert.equal(
    previewAgendaDelay([cue(1, { done: true })], id(1), 10).kind,
    'invalid',
  );
  assert.equal(
    previewAgendaDelay([cue(1, { dayOffset: 365 })], id(1), 20).kind,
    'invalid',
  );
});

test('money and fee inputs parse decimal digits exactly and reject partial or exponential input', () => {
  assert.equal(parseTwoDecimalInput('19.99'), 1999);
  assert.equal(parseTwoDecimalInput(' 0.29 '), 29);
  assert.equal(parseTwoDecimalInput('2.9'), 290);
  assert.equal(parseTwoDecimalInput('0'), 0);
  for (const invalid of ['', '.5', '1.001', '1e2', '-1', '1,000', '1.', 'NaN'])
    assert.equal(parseTwoDecimalInput(invalid), null);
});

test('budget scenario rounds percentage fees up per ticket and finds the first whole break-even ticket', () => {
  assert.deepEqual(
    budgetBreakEven({
      ticketPrice: 1999,
      feeBasisPoints: 290,
      fixedFee: 30,
      capacity: 100,
      plannedCosts: 100000,
    }),
    {
      kind: 'ready',
      feePerTicket: 88,
      netPerTicket: 1911,
      breakEvenTickets: 53,
      capacity: 100,
      withinCapacity: true,
      capacityBalance: 91100,
    },
  );
  const insufficient = budgetBreakEven({
    ticketPrice: 1999,
    feeBasisPoints: 290,
    fixedFee: 30,
    capacity: 52,
    plannedCosts: 100000,
  });
  assert.equal(insufficient.withinCapacity, false);
  assert.equal(insufficient.capacityBalance, -628);
});

test('budget handles zero costs and no positive ticket contribution without dividing by zero', () => {
  assert.equal(
    budgetBreakEven({
      ticketPrice: 100,
      feeBasisPoints: 0,
      fixedFee: 0,
      capacity: 1,
      plannedCosts: 0,
    }).breakEvenTickets,
    0,
  );
  assert.deepEqual(
    budgetBreakEven({
      ticketPrice: 100,
      feeBasisPoints: 10000,
      fixedFee: 30,
      capacity: 1,
      plannedCosts: 200,
    }),
    { kind: 'no-margin', feePerTicket: 130, netPerTicket: -30 },
  );
  assert.throws(() =>
    budgetBreakEven({
      ticketPrice: 100,
      feeBasisPoints: 10001,
      fixedFee: 0,
      capacity: 1,
      plannedCosts: 200,
    }),
  );
});

test('largest permitted scenario stays exact for large integer totals', () => {
  const result = budgetBreakEven({
    ticketPrice: 100000000,
    feeBasisPoints: 1,
    fixedFee: 1,
    capacity: 100000,
    plannedCosts: 10000000000,
  });
  assert.equal(result.netPerTicket, 99989999);
  assert.equal(result.capacityBalance, 9988999900000);
  assert.equal(result.breakEvenTickets, 101);
});

test('lesson checklist validates a minimal interchange format and rejects hidden history/identity fields', () => {
  const value = {
    kind: 'irsal-lesson-checklist',
    version: 1,
    title: 'Next gathering',
    tasks: [
      {
        title: 'Open doors earlier',
        phase: 'host',
        notes: 'Allow 15 extra minutes',
      },
    ],
  };
  assert.equal(lessonChecklistSchema.safeParse(value).success, true);
  for (const field of ['guests', 'history', 'payments', 'owner'])
    assert.equal(
      lessonChecklistSchema.safeParse({ ...value, [field]: [] }).success,
      false,
    );
  assert.equal(
    lessonChecklistSchema.safeParse({
      ...value,
      tasks: [{ ...value.tasks[0], owner: 'other-account' }],
    }).success,
    false,
  );
  assert.equal(
    lessonChecklistSchema.safeParse({ ...value, tasks: [] }).success,
    false,
  );
  assert.equal(
    lessonChecklistSchema.safeParse({
      ...value,
      tasks: Array(41).fill(value.tasks[0]),
    }).success,
    false,
  );
});

test('approved lessons append editable fresh tasks, deduplicate titles and preserve the existing plan', () => {
  const source = eventPlanSchema.parse({
    ...emptyEventPlan(),
    reflection: 'Private observations',
    tasks: [
      {
        id: id(1),
        title: 'Existing task',
        phase: 'prepare',
        notes: '',
        done: true,
        due: '2026-10-01',
        owner: 'Handling text',
      },
    ],
  });
  const checklist = lessonChecklistSchema.parse({
    kind: 'irsal-lesson-checklist',
    version: 1,
    title: 'Lessons',
    tasks: [
      { title: ' existing TASK ', phase: 'host', notes: '' },
      {
        title: 'Open doors earlier',
        phase: 'host',
        notes: 'Allow 15 extra minutes',
      },
      { title: 'OPEN DOORS EARLIER', phase: 'prepare', notes: '' },
    ],
  });
  const result = applyLessonChecklist(source, checklist, () => id(2));
  assert.equal(result.tasks.length, 2);
  assert.deepEqual(result.tasks[0], source.tasks[0]);
  assert.deepEqual(result.tasks[1], {
    id: id(2),
    title: 'Open doors earlier',
    phase: 'host',
    notes: 'Allow 15 extra minutes',
    owner: '',
    due: null,
    status: 'todo',
    done: false,
  });
  assert.equal(result.reflection, 'Private observations');
  assert.equal(source.tasks.length, 1);
});

test('focus includes urgent and in-progress tasks plus the selected next task, without treating owner text as identity', () => {
  const task = (number, changes) => ({
    id: id(number),
    title: `Task ${number}`,
    phase: 'prepare',
    notes: '',
    done: false,
    due: null,
    owner: '',
    ...changes,
  });
  const tasks = [
    task(1, { due: '2026-10-14' }),
    task(2, { due: '2026-10-15' }),
    task(3, { due: '2026-10-16' }),
    task(4, { status: 'in_progress' }),
    task(5, { owner: 'Taylor' }),
    task(6, {}),
    task(7, { done: true, status: 'in_progress' }),
  ];
  assert.deepEqual(
    focusedEventTasks(tasks, '2026-10-15', id(6)).map((task) => task.id),
    [id(1), id(2), id(4), id(6)],
  );
});
