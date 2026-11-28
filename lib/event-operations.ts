import { z } from 'zod';
import { answersSchema } from './registration-answers.ts';
import { postLinkTokenSchema } from './social-post-links.ts';
import {
  publicEventLocation,
  type PublicEventLocation,
} from './event-location.ts';
import type {
  PublicTicketing,
  SavedAnswer,
  RegistrationQuestion,
} from './event-ticketing';
import type { Campaign } from './document';
import type { Admission } from './event-orders';

export const EVENT_PHASES = ['prepare', 'promote', 'host', 'followup'] as const;
export const EVENT_PHASE_LABELS = {
  prepare: 'Get ready',
  promote: 'Spread the word',
  host: 'Event day',
  followup: 'Follow through',
};
export const EVENT_KINDS = [
  'gathering',
  'workshop',
  'launch',
  'celebration',
  'custom',
] as const;
export const EVENT_KIND_LABELS = {
  gathering: 'Community gathering',
  workshop: 'Workshop',
  launch: 'Launch or open house',
  celebration: 'Celebration',
  custom: 'My own plan',
};
const text = (max: number) => z.string().trim().max(max);
const named = (max: number) => text(max).min(1);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(value + 'T12:00:00Z');
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }, 'Choose a valid date.');
const idsAreUnique = (rows: { id: string }[]) =>
  new Set(rows.map((row) => row.id)).size === rows.length;

export const EVENT_TASK_STATUSES = ['todo', 'in_progress', 'done'] as const;
export type EventTaskStatus = (typeof EVENT_TASK_STATUSES)[number];
export const EVENT_TASK_STATUS_LABELS = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
};

// Retain the completion flag for saved checklists and older clients. A legacy
// completion/reopen still wins over a stale status; only active work adds state.
export function eventTaskStatus(task: {
  done: boolean;
  status?: EventTaskStatus;
}): EventTaskStatus {
  return task.done
    ? 'done'
    : task.status === 'in_progress'
      ? 'in_progress'
      : 'todo';
}

export const eventTaskSchema = z
  .object({
    id: z.uuid(),
    title: named(200),
    phase: z.enum(EVENT_PHASES),
    done: z.boolean(),
    due: day.nullable(),
    owner: text(100),
    notes: text(1500),
    status: z.enum(EVENT_TASK_STATUSES).optional(),
  })
  .transform((task) => ({ ...task, status: eventTaskStatus(task) }));
export const eventAgendaSchema = z.object({
  id: z.uuid(),
  title: named(200),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  duration: z.number().int().min(1).max(1440),
  dayOffset: z.number().int().min(0).max(365).optional(),
  owner: text(100),
  notes: text(1500),
  done: z.boolean(),
});
export const eventExpenseSchema = z.object({
  id: z.uuid(),
  title: named(150),
  estimated: z.number().int().min(0).max(100000000),
  actual: z.number().int().min(0).max(100000000).nullable(),
  paid: z.boolean(),
});
export const eventPlanSchema = z.object({
  kind: z.enum(EVENT_KINDS),
  goal: text(500),
  target: z.number().int().min(1).max(100000).nullable(),
  currency: z.enum(['CAD', 'USD', 'GBP', 'EUR', 'AUD', 'AED', 'SAR']),
  tasks: z.array(eventTaskSchema).max(200).refine(idsAreUnique),
  agenda: z.array(eventAgendaSchema).max(100).refine(idsAreUnique),
  expenses: z.array(eventExpenseSchema).max(100).refine(idsAreUnique),
  reflection: text(4000),
});
export type EventPlan = z.infer<typeof eventPlanSchema>;
export type EventTask = z.infer<typeof eventTaskSchema>;
export function withEventTaskStatus(
  task: EventTask,
  status: EventTaskStatus,
): EventTask {
  return { ...task, status, done: status === 'done' };
}
export type EventAgendaItem = z.infer<typeof eventAgendaSchema>;
export type EventExpense = z.infer<typeof eventExpenseSchema>;
export type EventPlanRecord = {
  eventId: string;
  revision: number;
  updatedAt: string | null;
  plan: EventPlan;
};
export const eventPlanWriteSchema = z.object({
  revision: z.number().int().min(0),
  plan: eventPlanSchema,
});

export function emptyEventPlan(): EventPlan {
  return {
    kind: 'gathering',
    goal: '',
    target: null,
    currency: 'CAD',
    tasks: [],
    agenda: [],
    expenses: [],
    reflection: '',
  };
}

/** Native, editable suggestions. Applying a template never books, generates or sends. */
export function eventPlanTemplate(
  kind: EventPlan['kind'],
  makeId: () => string = () => crypto.randomUUID(),
): EventPlan {
  const plan = { ...emptyEventPlan(), kind };
  if (kind === 'custom') return plan;
  const specifics: Record<Exclude<EventPlan['kind'], 'custom'>, string[]> = {
    gathering: [
      'Confirm the venue and accessibility',
      'Arrange food, drinks and dietary options',
      'Invite a few people who can help welcome guests',
    ],
    workshop: [
      'Confirm the facilitator and learning outcome',
      'Prepare materials and test the equipment',
      'Share what participants should bring',
    ],
    launch: [
      'Confirm the venue and product demonstration',
      'Prepare the welcome experience and talking points',
      'Invite partners and your first supporters',
    ],
    celebration: [
      'Confirm the venue and guest capacity',
      'Arrange food, music and any special moments',
      'Confirm helpers and the setup time',
    ],
  };
  const rows: [EventTask['phase'], string][] = [
    ['prepare', 'Set the date, location and event details'],
    ...specifics[kind].map((title): [EventTask['phase'], string] => [
      'prepare',
      title,
    ]),
    ['promote', 'Create the event poster'],
    ['promote', 'Open registration and test the guest experience'],
    ['promote', 'Review and share the announcement'],
    ['promote', 'Remind guests of the time and location'],
    ['host', 'Confirm the running order with your helpers'],
    ['host', 'Welcome and check in guests'],
    ['followup', 'Thank guests and ask what they enjoyed'],
    ['followup', 'Record the results and one improvement for next time'],
  ];
  return {
    ...plan,
    tasks: rows.map(([phase, title]) => ({
      id: makeId(),
      title,
      phase,
      done: false,
      status: 'todo',
      due: null,
      owner: '',
      notes: '',
    })),
  };
}

export function planProgress(plan: EventPlan) {
  return {
    done: plan.tasks.filter((task) => task.done).length,
    total: plan.tasks.length,
  };
}
export function eventBudget(plan: EventPlan) {
  return plan.expenses.reduce(
    (sum, item) => ({
      estimated: sum.estimated + item.estimated,
      actual: sum.actual + (item.actual ?? 0),
      recorded: sum.recorded + Number(item.actual !== null),
      paid: sum.paid + (item.paid ? (item.actual ?? 0) : 0),
    }),
    { estimated: 0, actual: 0, recorded: 0, paid: 0 },
  );
}

export const GUEST_STATUSES = ['going', 'waitlist', 'cancelled'] as const;
export const GUEST_STATUS_LABELS = {
  going: 'Going',
  waitlist: 'Waitlist',
  cancelled: 'Cancelled',
};
export const guestInputSchema = z.object({
  name: named(150),
  email: z
    .union([z.email().max(254), z.literal('')])
    .transform((v) => v.toLowerCase()),
  partySize: z.number().int().min(1).max(10),
  status: z.enum(GUEST_STATUSES),
  notes: text(1500),
});
export const guestCreateSchema = guestInputSchema.extend({ id: z.uuid() });
export const guestUpdateSchema = guestInputSchema.extend({
  revision: z.number().int().min(1),
  checkedIn: z.boolean(),
  resetAdmissions: z.boolean().optional(),
});
export type GuestInput = z.infer<typeof guestInputSchema>;
export type EventGuest = GuestInput & {
  id: string;
  eventId: string;
  revision: number;
  source: 'manual' | 'import' | 'rsvp';
  checkedInAt: string | null;
  createdAt: string;
  updatedAt: string;
  ticketId?: string | null;
  ticketName?: string;
  answers?: SavedAnswer[];
  trackingSource?: string;
  checkInCode?: string;
  orderId?: string | null;
  checkedInCount?: number;
  admissions?: Admission[];
  admission?: Admission;
};
export type GuestSummary = {
  going: number;
  waitlist: number;
  cancelled: number;
  checkedIn: number;
  total: number;
};
export type EventGuests = {
  guests: EventGuest[];
  summary: GuestSummary;
  limit: number;
  truncated: boolean;
  nextCursor: string | null;
};
export const guestImportSchema = z.object({
  guests: z.array(guestCreateSchema).min(1).max(500),
});

export type EventPageSnapshot = {
  title: string;
  organizer: string;
  description: string;
  date: string;
  time: string;
  venue: string;
  location?: PublicEventLocation;
  website: string;
  startsAt: string | null;
  endsAt: string | null;
  timeZone: string | null;
  coverAssetId: string | null;
};
/** Exact public fields, shared by the native review and publication store. */
export function eventPageDetails(
  campaign: Pick<Campaign, 'event' | 'lifecycle' | 'eventLocation'>,
): Omit<EventPageSnapshot, 'coverAssetId'> {
  const event = campaign.event;
  const location = publicEventLocation(campaign.eventLocation, event.venue);
  return {
    title: (event.title ?? '').trim().slice(0, 200),
    organizer: (event.organizer ?? '').trim().slice(0, 200),
    description: (event.description ?? '').trim().slice(0, 6000),
    date: (event.date ?? '').trim().slice(0, 200),
    time: (event.time ?? '').trim().slice(0, 100),
    venue: (event.venue ?? '').trim().slice(0, 500),
    ...(location ? { location } : {}),
    website: (event.website ?? '').trim().slice(0, 2000),
    startsAt: campaign.lifecycle?.startsAt ?? null,
    endsAt: campaign.lifecycle?.endsAt ?? null,
    timeZone: campaign.lifecycle?.timeZone ?? null,
  };
}
export type EventRegistration = {
  eventId: string;
  revision: number;
  slug: string | null;
  publicSlug?: string | null;
  state: 'draft' | 'open' | 'closed';
  capacity: number | null;
  registered: number;
  snapshot: EventPageSnapshot | null;
  designRevision: number | null;
  updatedAt: string | null;
};
export const eventRegistrationWriteSchema = z.object({
  revision: z.number().int().min(0),
  designRevision: z.number().int().min(1),
  ticketingRevision: z.number().int().min(0).optional(),
  state: z.enum(['open', 'closed', 'draft']),
  capacity: z.number().int().min(1).max(100000).nullable(),
  canvasId: z.string().min(1).max(80).nullable(),
});
export type PublicEvent = Omit<EventPageSnapshot, 'coverAssetId'> & {
  organizerSlug?: string | null;
  /** The published organizer page's name, shown when the snapshot names no organizer. */
  organizerName?: string | null;
  slug: string;
  canonicalSlug?: string;
  registrationSlug?: string;
  open: boolean;
  full: boolean;
  cover: string | null;
  ticketing?: PublicTicketing;
};
export const rsvpSchema = z.object({
  requestId: z.uuid(),
  manageToken: z.string().regex(/^[a-f0-9]{64}$/),
  name: named(150),
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  partySize: z.number().int().min(1).max(10),
  website: z.literal('').default(''),
  ticketId: z.uuid().optional(),
  accessCode: z.string().trim().max(80).optional(),
  answers: answersSchema.optional(),
  trackingSource: z
    .string()
    .regex(/^[a-zA-Z0-9._-]{0,80}$/)
    .optional(),
  via: postLinkTokenSchema,
});
export const rsvpManageSchema = z.object({
  manageToken: z.string().regex(/^[a-f0-9]{64}$/),
  cancel: z.boolean().default(false),
  update: z.object({ name: named(150), answers: answersSchema }).optional(),
  revision: z.number().int().min(1).optional(),
});
export type RsvpReceipt = {
  status: EventGuest['status'];
  name: string;
  partySize: number;
  checkedIn: boolean;
  checkedInCount?: number;
  revision?: number;
  ticketName?: string;
  ticketId?: string | null;
  checkInCode?: string | null;
  answers?: SavedAnswer[];
  questions?: RegistrationQuestion[];
  confirmationMessage?: string;
  onlineUrl?: string;
  allowEdits?: boolean;
};

/** Spreadsheet exports must not execute formulas in names, notes or emails. */
export function csvCell(value: string | number | boolean | null | undefined) {
  const string = String(value ?? '');
  // Spreadsheet applications ignore leading ASCII controls before formulas.
  // eslint-disable-next-line no-control-regex
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(string) ? "'" + string : string;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function guestsCsv(guests: EventGuest[]) {
  return (
    '\uFEFF' +
    [
      [
        'Name',
        'Email',
        'Party size',
        'Status',
        'Checked in',
        'Notes',
        'Ticket',
        'Source',
        'Registration answers',
        'Order ID',
        'Checked-in people',
        'Individual attendees',
      ],
      ...guests.map((g) => [
        g.name,
        g.email,
        g.partySize,
        GUEST_STATUS_LABELS[g.status],
        g.checkedInAt ?? '',
        g.notes,
        g.ticketName ?? '',
        g.trackingSource ?? '',
        (g.answers ?? [])
          .map(
            (a) =>
              a.label +
              ': ' +
              (Array.isArray(a.value) ? a.value.join('; ') : String(a.value)),
          )
          .join('\n'),
        g.orderId ?? '',
        g.checkedInCount ?? (g.checkedInAt ? g.partySize : 0),
        (g.admissions ?? [])
          .map((a) =>
            [
              a.name,
              a.email,
              a.checkedInAt ? 'Checked in' : 'Not checked in',
              ...a.answers.map(
                (answer) =>
                  answer.label +
                  ': ' +
                  (Array.isArray(answer.value)
                    ? answer.value.join('; ')
                    : String(answer.value)),
              ),
            ]
              .filter(Boolean)
              .join(' · '),
          )
          .join('\n'),
      ]),
    ]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n')
  );
}

/** Bounded RFC 4180 reader; no silent column shifts or partially accepted files. */
export function parseGuestCsv(
  source: string,
  makeId: () => string = () => crypto.randomUUID(),
) {
  if (source.length > 300000)
    throw new Error('Choose a CSV smaller than 300 KB.');
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  const input = source.replace(/^\uFEFF/, '');
  for (let i = 0; i <= input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else if (char === undefined)
        throw new Error('A quoted CSV field is not closed.');
      else cell += char;
    } else if (
      char === ',' ||
      char === '\n' ||
      char === '\r' ||
      char === undefined
    ) {
      row.push(cell.trim());
      cell = '';
      closed = false;
      if (char !== ',') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (char === '\r' && input[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (closed || char === '"')
      throw new Error('Check the quotes and separators in this CSV.');
    else cell += char;
  }
  const header = rows.shift()?.map((v) => v.toLowerCase());
  if (!header?.includes('name'))
    throw new Error(
      'The CSV needs a Name column. Email, Party size, Status and Notes are optional.',
    );
  if (new Set(header).size !== header.length)
    throw new Error('Use each column heading only once.');
  if (!rows.length || rows.length > 500)
    throw new Error('Import between 1 and 500 guests at a time.');
  const read = (values: string[], key: string) =>
    values[header.indexOf(key)] ?? '';
  return rows.map((values, index) => {
    if (values.length !== header.length)
      throw new Error(`Row ${index + 2} has a different number of columns.`);
    const status = read(values, 'status').toLowerCase() || 'going';
    const result = guestCreateSchema.safeParse({
      id: makeId(),
      name: read(values, 'name'),
      email: read(values, 'email'),
      partySize: Number(read(values, 'party size') || 1),
      status,
      notes: read(values, 'notes'),
    });
    if (!result.success)
      throw new Error(
        `Check the name, email, party size or status on row ${index + 2}. Use going, waitlist or cancelled.`,
      );
    return result.data;
  });
}
