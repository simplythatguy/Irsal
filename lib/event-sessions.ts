import { z } from 'zod';

const id = z.uuid();
const shortText = (max: number) => z.string().trim().max(max);
export const eventSessionSchema = z
  .object({
    id,
    title: shortText(160).min(1),
    speaker: shortText(160),
    room: shortText(160),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    timeZone: z
      .string()
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, 'Choose a named time zone.'),
    capacity: z.number().int().min(1).max(100000).nullable(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const duration = Date.parse(value.endsAt) - Date.parse(value.startsAt);
    if (duration <= 0 || duration > 7 * 86400000)
      ctx.addIssue({
        code: 'custom',
        message: 'A session must end after its start and within seven days.',
      });
  });
export type EventSession = z.infer<typeof eventSessionSchema>;
export const sessionsDraftSchema = z
  .object({
    enabled: z.boolean().default(false),
    expiresAt: z.iso.datetime().nullable().default(null),
    sessions: z.array(eventSessionSchema).max(80).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const expiry = value.expiresAt;
    if (new Set(value.sessions.map((s) => s.id)).size !== value.sessions.length)
      ctx.addIssue({
        code: 'custom',
        message: 'Every session needs its own identity.',
      });
    if (
      value.enabled &&
      (!expiry ||
        value.sessions.some((s) => Date.parse(s.endsAt) > Date.parse(expiry)))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Choose an agenda expiry after all sessions.',
      });
  });
export type SessionsDraft = z.infer<typeof sessionsDraftSchema>;
export const sessionCapabilitySchema = z
  .object({
    kind: z.enum(['order', 'rsvp']),
    manageToken: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type SessionCapability = z.infer<typeof sessionCapabilitySchema>;
export const sessionsHostWriteSchema = z
  .object({
    action: z.enum(['save', 'publish']),
    requestId: id,
    revision: z.number().int().min(0),
    draft: sessionsDraftSchema,
  })
  .strict();
export type SessionsHostWrite = z.infer<typeof sessionsHostWriteSchema>;
export const sessionsPublicInputSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.enum(['read', 'calendar']),
      ...sessionCapabilitySchema.shape,
    })
    .strict(),
  z
    .object({
      action: z.enum(['book', 'cancel']),
      ...sessionCapabilitySchema.shape,
      requestId: id,
      publishedRevision: z.number().int().min(1),
      sessionId: id,
      guestId: id,
      admissionId: id,
    })
    .strict(),
]);
export type SessionsPublicInput = z.infer<typeof sessionsPublicInputSchema>;
export const attendeeSessionsSchema = z.object({
  available: z.boolean(),
  publishedRevision: z.number().int().min(0),
  expiresAt: z.string().nullable(),
  sessions: z.array(
    eventSessionSchema.extend({
      booked: z.number().int().min(0),
      started: z.boolean(),
    }),
  ),
  tickets: z.array(
    z.object({
      guestId: id,
      admissionId: id,
      name: z.string(),
      ticketName: z.string(),
    }),
  ),
  bookings: z.array(z.object({ guestId: id, admissionId: id, sessionId: id })),
  legacyGroup: z.boolean(),
});
export type AttendeeSessionsData = z.infer<typeof attendeeSessionsSchema>;
export const eventSessionsRecordSchema = z.object({
  eventId: id,
  revision: z.number().int(),
  publishedRevision: z.number().int(),
  draft: sessionsDraftSchema,
  published: sessionsDraftSchema.nullable(),
  counts: z.array(z.object({ sessionId: id, booked: z.coerce.number().int() })),
});
export type EventSessionsRecord = z.infer<typeof eventSessionsRecordSchema>;

export function sessionTime(session: EventSession) {
  const format = new Intl.DateTimeFormat('en', {
    timeZone: session.timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    format.format(new Date(session.startsAt)) +
    ' – ' +
    format.format(new Date(session.endsAt)) +
    ' · ' +
    session.timeZone
  );
}
export function personalAgendaCalendar(data: AttendeeSessionsData) {
  const escape = (value: string) =>
    value
      .replaceAll('\\', '\\\\')
      .replaceAll('\n', '\\n')
      .replaceAll('\r', '')
      .replaceAll(',', '\\,')
      .replaceAll(';', '\\;');
  const stamp = (value: string) =>
    value
      .replaceAll('-', '')
      .replaceAll(':', '')
      .replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Irsal//Private agenda//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const booking of data.bookings) {
    const session = data.sessions.find((row) => row.id === booking.sessionId);
    const ticket = data.tickets.find(
      (row) =>
        row.guestId === booking.guestId &&
        row.admissionId === booking.admissionId,
    );
    if (!session || !ticket) continue;
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + booking.admissionId + '.' + session.id + '@agenda.irsal',
      'DTSTAMP:' + stamp(new Date().toISOString()),
      'DTSTART:' + stamp(session.startsAt),
      'DTEND:' + stamp(session.endsAt),
      'SUMMARY:' + escape(session.title),
      'LOCATION:' + escape(session.room),
      'DESCRIPTION:' +
        escape([ticket.name, session.speaker].filter(Boolean).join(' · ')),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  // Fold by UTF-8 octets so long names remain valid in calendar applications.
  return (
    lines
      .flatMap((line) => {
        const parts: string[] = [];
        let part = '';
        let bytes = 0;
        for (const character of line) {
          const size = new TextEncoder().encode(character).length;
          if (bytes + size > 73) {
            parts.push(part);
            part = ' ';
            bytes = 1;
          }
          part += character;
          bytes += size;
        }
        parts.push(part);
        return parts;
      })
      .join('\r\n') + '\r\n'
  );
}
