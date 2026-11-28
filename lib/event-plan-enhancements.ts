import { z } from 'zod';
import {
  EVENT_PHASES,
  eventPlanSchema,
  eventTaskStatus,
  type EventAgendaItem,
  type EventPlan,
  type EventTask,
} from './event-operations.ts';
import {
  agendaOverlaps,
  agendaStart,
  chronologicalAgenda,
} from './event-planning.ts';

export function eventCue(items: EventAgendaItem[], preferredId: string | null) {
  const remaining = chronologicalAgenda(items).filter((item) => !item.done);
  const current =
    remaining.find((item) => item.id === preferredId) ?? remaining[0] ?? null;
  const index = current ? remaining.indexOf(current) : -1;
  return { current, next: remaining[index + 1] ?? null, remaining };
}

export function previewAgendaDelay(
  items: EventAgendaItem[],
  currentId: string,
  minutes: number,
) {
  const current = items.find((item) => item.id === currentId && !item.done);
  if (!current)
    return { kind: 'invalid', error: 'Choose an unfinished cue.' } as const;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    return {
      kind: 'invalid',
      error: 'Choose a delay from 1 to 1,440 whole minutes.',
    } as const;
  const start = agendaStart(current);
  const changes = chronologicalAgenda(items)
    .filter((item) => !item.done && agendaStart(item) >= start)
    .map((item) => {
      const moved = agendaStart(item) + minutes;
      return {
        before: item,
        after: {
          ...item,
          dayOffset: Math.floor(moved / 1440),
          time: `${String(Math.floor((moved % 1440) / 60)).padStart(2, '0')}:${String(moved % 60).padStart(2, '0')}`,
        },
      };
    });
  if (changes.some(({ after }) => (after.dayOffset ?? 0) > 365))
    return {
      kind: 'invalid',
      error: 'The delayed schedule would exceed event day 366.',
    } as const;
  const byId = new Map(changes.map(({ after }) => [after.id, after]));
  const agenda = items.map((item) => byId.get(item.id) ?? item);
  return {
    kind: 'ready',
    agenda,
    changes,
    overlaps: agendaOverlaps(agenda),
  } as const;
}

export function focusedEventTasks(
  tasks: EventTask[],
  today: string,
  preferredId: string | null,
) {
  return tasks.filter(
    (task) =>
      eventTaskStatus(task) !== 'done' &&
      (task.id === preferredId ||
        eventTaskStatus(task) === 'in_progress' ||
        (!!task.due && task.due <= today)),
  );
}

// Decimal input becomes cents or basis points before arithmetic, without a
// floating-point multiplication of a user-entered decimal.
export function parseTwoDecimalInput(input: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
export const budgetScenarioSchema = z.object({
  ticketPrice: z.number().int().min(0).max(100000000),
  feeBasisPoints: z.number().int().min(0).max(10000),
  fixedFee: z.number().int().min(0).max(100000000),
  capacity: z.number().int().min(1).max(100000),
  plannedCosts: z.number().int().min(0).max(10000000000),
});
export function budgetBreakEven(input: z.infer<typeof budgetScenarioSchema>) {
  const scenario = budgetScenarioSchema.parse(input);
  const price = BigInt(scenario.ticketPrice);
  // Round the assumed percentage fee up per ticket to the next cent.
  const percentageFee =
    (price * BigInt(scenario.feeBasisPoints) + BigInt(9999)) / BigInt(10000);
  const fees = percentageFee + BigInt(scenario.fixedFee);
  const net = price - fees;
  if (net <= BigInt(0))
    return {
      kind: 'no-margin',
      feePerTicket: Number(fees),
      netPerTicket: Number(net),
    } as const;
  const costs = BigInt(scenario.plannedCosts);
  const tickets = (costs + net - BigInt(1)) / net;
  return {
    kind: 'ready',
    feePerTicket: Number(fees),
    netPerTicket: Number(net),
    breakEvenTickets: Number(tickets),
    capacity: scenario.capacity,
    withinCapacity: tickets <= BigInt(scenario.capacity),
    capacityBalance: Number(net * BigInt(scenario.capacity) - costs),
  } as const;
}

const lessonTaskSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  phase: z.enum(EVENT_PHASES),
  notes: z.string().trim().max(1500),
});
export const lessonChecklistSchema = z.strictObject({
  kind: z.literal('irsal-lesson-checklist'),
  version: z.literal(1),
  title: z.string().trim().min(1).max(150),
  tasks: z.array(lessonTaskSchema).min(1).max(40),
});
export type LessonChecklist = z.infer<typeof lessonChecklistSchema>;
export type LessonTask = LessonChecklist['tasks'][number];
export function applyLessonChecklist(
  plan: EventPlan,
  checklist: LessonChecklist,
  makeId: () => string = () => crypto.randomUUID(),
) {
  const parsed = lessonChecklistSchema.parse(checklist);
  const existing = new Set(
    plan.tasks.map((task) => task.title.trim().toLocaleLowerCase()),
  );
  const tasks: EventTask[] = [];
  for (const task of parsed.tasks) {
    const key = task.title.trim().toLocaleLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    tasks.push({
      ...task,
      id: makeId(),
      done: false,
      status: 'todo',
      due: null,
      owner: '',
    });
  }
  return eventPlanSchema.parse({ ...plan, tasks: [...plan.tasks, ...tasks] });
}
