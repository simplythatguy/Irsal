import { z } from 'zod';
import type { RegistrationAnswers, SavedAnswer } from './registration-answers';
import { ticketCurrencySchema, refundPolicySchema } from './event-money';
import { eventClockInstant } from './event-dates';

const text = (max: number) => z.string().trim().max(max);
const name = (max: number) => text(max).min(1);
const instant = z.iso.datetime({ offset: true }).nullable();
export const ticketTypeSchema = z
  .object({
    id: z.uuid(),
    name: name(100),
    description: text(1000),
    price: z.number().int().min(0).max(99999999).default(0),
    capacity: z.number().int().min(1).max(100000).nullable(),
    minPerOrder: z.number().int().min(1).max(10),
    maxPerOrder: z.number().int().min(1).max(10),
    opensAt: instant,
    closesAt: instant,
    hidden: z.boolean(),
    accessCode: text(80),
    checkInOpensAt: instant,
    checkInClosesAt: instant,
  })
  .superRefine((v, ctx) => {
    if (v.minPerOrder > v.maxPerOrder)
      ctx.addIssue({
        code: 'custom',
        message: 'Minimum quantity must not exceed the maximum.',
        path: ['minPerOrder'],
      });
    for (const [a, b] of [
      ['opensAt', 'closesAt'],
      ['checkInOpensAt', 'checkInClosesAt'],
    ] as const)
      if (v[a] && v[b] && Date.parse(v[a]) >= Date.parse(v[b]))
        ctx.addIssue({
          code: 'custom',
          message: 'End time must follow the start time.',
          path: [b],
        });
    if (v.hidden && !v.accessCode)
      ctx.addIssue({
        code: 'custom',
        message: 'Hidden tickets need an access code.',
        path: ['accessCode'],
      });
  });
export const registrationQuestionSchema = z
  .object({
    id: z.uuid(),
    label: name(300),
    type: z.enum(['text', 'paragraph', 'single', 'multiple', 'terms']),
    required: z.boolean(),
    options: z.array(name(150)).max(20),
    ticketIds: z.array(z.uuid()).max(20),
    condition: z.object({ questionId: z.uuid(), equals: name(150) }).nullable(),
  })
  .superRefine((v, ctx) => {
    if (['single', 'multiple'].includes(v.type) && v.options.length < 2)
      ctx.addIssue({
        code: 'custom',
        message: 'Add at least two choices.',
        path: ['options'],
      });
    if (new Set(v.options).size !== v.options.length)
      ctx.addIssue({
        code: 'custom',
        message: 'Use each choice only once.',
        path: ['options'],
      });
  });
export const ticketingSettingsSchema = z
  .object({
    tickets: z.array(ticketTypeSchema).max(20).default([]),
    currency: ticketCurrencySchema.default('cad'),
    refundPolicy: refundPolicySchema.default('contact_host'),
    questions: z.array(registrationQuestionSchema).max(20).default([]),
    faqs: z
      .array(
        z.object({ id: z.uuid(), question: name(200), answer: name(2000) }),
      )
      .max(20)
      .default([]),
    agenda: z
      .array(
        z.object({
          id: z.uuid(),
          time: name(100),
          title: name(200),
          description: text(1000),
        }),
      )
      .max(40)
      .default([]),
    confirmationMessage: text(3000).default(''),
    onlineUrl: z
      .union([z.url({ protocol: /^https$/ }).max(2000), z.literal('')])
      .default(''),
    contactEmail: z.union([z.email().max(254), z.literal('')]).default(''),
    allowEdits: z.boolean().default(true),
    collectAttendees: z.boolean().default(false),
    opensAt: instant.default(null),
    closesAt: instant.default(null),
    startsAt: instant.default(null),
    endsAt: instant.default(null),
    timeZone: z
      .string()
      .max(100)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, 'Choose a valid time zone.')
      .default('UTC'),
    waitlistEnabled: z.boolean().default(true),
    waitlistLimit: z.number().int().min(1).max(100000).nullable().default(null),
    showRemaining: z.boolean().default(false),
    closedMessage: text(1000).default(''),
    listing: z.enum(['unlisted', 'public']).default('unlisted'),
    category: text(80).default(''),
    tags: z.array(name(40)).max(10).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.tickets.some((t) => t.price > 0) && !v.contactEmail)
      ctx.addIssue({
        code: 'custom',
        path: ['contactEmail'],
        message:
          'Add a public contact email in Form & page → Event page before selling paid tickets.',
      });
    for (const [a, b] of [
      ['opensAt', 'closesAt'],
      ['startsAt', 'endsAt'],
    ] as const)
      if (v[a] && v[b] && Date.parse(v[a]) >= Date.parse(v[b]))
        ctx.addIssue({
          code: 'custom',
          message: 'End time must follow the start time.',
          path: [b],
        });
    for (const field of ['tickets', 'questions', 'faqs', 'agenda'] as const)
      if (new Set(v[field].map((x) => x.id)).size !== v[field].length)
        ctx.addIssue({
          code: 'custom',
          message: 'Each item needs its own ID.',
          path: [field],
        });
    for (const [i, q] of v.questions.entries()) {
      if (q.ticketIds.some((id) => !v.tickets.some((t) => t.id === id)))
        ctx.addIssue({
          code: 'custom',
          message: 'Choose existing ticket types.',
          path: ['questions', i, 'ticketIds'],
        });
      if (q.condition) {
        const parent = v.questions
          .slice(0, i)
          .find((p) => p.id === q.condition!.questionId);
        if (
          !parent ||
          parent.condition ||
          !['single', 'multiple'].includes(parent.type) ||
          !parent.options.includes(q.condition.equals)
        )
          ctx.addIssue({
            code: 'custom',
            message:
              'A condition must use a choice from an earlier, unconditional question.',
            path: ['questions', i, 'condition'],
          });
      }
    }
  });
export const publicTicketingSettingsSchema = ticketingSettingsSchema.refine(
  (settings) => settings.listing !== 'public' || !!(settings.startsAt && settings.endsAt),
  {
    message: 'Public directory listings need exact event start and end times.',
    path: ['startsAt'],
  },
);
export type TicketType = z.infer<typeof ticketTypeSchema>;
export type RegistrationQuestion = z.infer<typeof registrationQuestionSchema>;
export type TicketingSettings = z.infer<typeof ticketingSettingsSchema>;
export type TicketingRecord = {
  eventId: string;
  revision: number;
  settings: TicketingSettings;
  counts: Record<string, number>;
};
export const ticketingWriteSchema = z.object({
  revision: z.number().int().min(0),
  settings: ticketingSettingsSchema,
});
export {
  answerValueSchema,
  answersSchema,
  type RegistrationAnswers,
  type SavedAnswer,
} from './registration-answers';
export type PublicTicket = Omit<
  TicketType,
  'accessCode' | 'checkInOpensAt' | 'checkInClosesAt'
> & { remaining: number | null; available: boolean; full: boolean; unavailableReason?: 'sales_window' | 'capacity' | 'payment' | null };
export type PublicTicketing = {
  currency: TicketingSettings['currency'];
  refundPolicy: TicketingSettings['refundPolicy'];
  paymentsAvailable: boolean;
  paymentMode: 'test' | 'live';
  collectAttendees: boolean;
  tickets: PublicTicket[];
  hasHiddenTickets: boolean;
  questions: RegistrationQuestion[];
  faqs: TicketingSettings['faqs'];
  agenda: TicketingSettings['agenda'];
  contactEmail: string;
  opensAt: string | null;
  closesAt: string | null;
  waitlistEnabled: boolean;
  closedMessage: string;
  listing: TicketingSettings['listing'];
  category: string;
  tags: string[];
};
export const emptyTicketing = () => ticketingSettingsSchema.parse({});
export function visibleQuestion(
  q: RegistrationQuestion,
  ticketId: string | undefined,
  answers: RegistrationAnswers,
) {
  if (q.ticketIds.length && (!ticketId || !q.ticketIds.includes(ticketId)))
    return false;
  if (!q.condition) return true;
  const value = answers[q.condition.questionId];
  return Array.isArray(value)
    ? value.includes(q.condition.equals)
    : value === q.condition.equals;
}
export function validateRegistrationAnswers(
  questions: RegistrationQuestion[],
  ticketId: string | undefined,
  raw: RegistrationAnswers,
): SavedAnswer[] {
  const saved: SavedAnswer[] = [];
  const accepted: RegistrationAnswers = {};
  for (const q of questions) {
    if (!visibleQuestion(q, ticketId, accepted)) continue;
    const value = raw[q.id];
    const missing =
      value === undefined ||
      value === '' ||
      value === false ||
      (Array.isArray(value) && !value.length);
    if (missing) {
      if (q.required) throw new Error('Answer “' + q.label + '”.');
      else continue;
    }
    const valid =
      q.type === 'terms'
        ? value === true
        : q.type === 'multiple'
          ? Array.isArray(value) &&
            new Set(value).size === value.length &&
            value.every((v) => q.options.includes(v))
          : q.type === 'single'
            ? typeof value === 'string' && q.options.includes(value)
            : typeof value === 'string' &&
              value.trim().length > 0 &&
              value.length <= (q.type === 'text' ? 300 : 2000);
    if (!valid) throw new Error('Check your answer to “' + q.label + '”.');
    accepted[q.id] = value;
    saved.push({ id: q.id, label: q.label, value });
  }
  return saved;
}
export const ticketOpen = (
  ticket: Pick<TicketType, 'opensAt' | 'closesAt'>,
  now = Date.now(),
) =>
  (!ticket.opensAt || Date.parse(ticket.opensAt) <= now) &&
  (!ticket.closesAt || Date.parse(ticket.closesAt) > now);

/** RFC 5545 text escaping and UTF-8-safe 75-octet line folding. */
export function eventCalendar(
  event: {
    slug: string;
    title: string;
    description: string;
    venue: string;
    startsAt: string | null;
    endsAt: string | null;
    timeZone?: string | null;
  },
  url: string,
) {
  if (!event.startsAt)
    throw new Error('The host has not set an exact start time.');
  const esc = (v: string) =>
    v
      .replaceAll('\\', '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replaceAll(';', '\\;')
      .replaceAll(',', '\\,');
  // The published clock time under this Worker's zone rules, as the page prints it.
  const stamp = (v: string) =>
    new Date(event.timeZone ? eventClockInstant(v, event.timeZone) : Date.parse(v))
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Irsal//Events//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + event.slug + '@irsal',
    'DTSTAMP:' + stamp(new Date().toISOString()),
    'DTSTART:' + stamp(event.startsAt),
    ...(event.endsAt ? ['DTEND:' + stamp(event.endsAt)] : []),
    'SUMMARY:' + esc(event.title),
    'DESCRIPTION:' + esc(event.description),
    'LOCATION:' + esc(event.venue),
    'URL:' + esc(url),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return (
    lines
      .map((line) => {
        const parts: string[] = [];
        let part = '',
          bytes = 0;
        for (const char of line) {
          const size = new TextEncoder().encode(char).length;
          if (bytes + size > 75) {
            parts.push(part);
            part = ' ';
            bytes = 1;
          }
          part += char;
          bytes += size;
        }
        parts.push(part);
        return parts.join('\r\n');
      })
      .join('\r\n') + '\r\n'
  );
}
