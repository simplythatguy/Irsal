import { z } from 'zod';
import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { ownedEvent, guestWriteError } from './event-operations-store';
import { hashEventValue, publicRegistration } from './event-registration-store';
import {
  sessionsDraftSchema,
  sessionsHostWriteSchema,
  sessionsPublicInputSchema,
  attendeeSessionsSchema,
  eventSessionsRecordSchema,
  personalAgendaCalendar,
  type SessionCapability,
} from './event-sessions';

function sessionError(error: unknown): never {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === '42501'
  )
    throw new ApiError('This private agenda or ticket is unavailable.', 403);
  return guestWriteError(error);
}
export async function readEventSessions(eventId: string) {
  await ownedEvent(eventId);
  const raw = await database()
    .prepare(
      'SELECT revision,published_revision,draft,published FROM event_sessions WHERE event_id=? AND owner_id=?',
    )
    .bind(eventId, requestUser().id)
    .first();
  const row = raw
    ? z
        .object({
          revision: z.coerce.number(),
          published_revision: z.coerce.number(),
          draft: sessionsDraftSchema,
          published: sessionsDraftSchema.nullable(),
        })
        .parse(raw)
    : {
        revision: 0,
        published_revision: 0,
        draft: sessionsDraftSchema.parse({}),
        published: null,
      };
  const counts = await database()
    .prepare(
      'SELECT session_id AS "sessionId",count(*)::integer AS booked FROM event_session_bookings b WHERE event_id=? AND irsal_session_booking_active(event_id,guest_id,admission_id) GROUP BY session_id',
    )
    .bind(eventId)
    .all();
  return eventSessionsRecordSchema.parse({
    eventId,
    ...row,
    publishedRevision: row.published_revision,
    counts: counts.results,
  });
}
export async function writeEventSessions(eventId: string, input: unknown) {
  await ownedEvent(eventId, true);
  const value = sessionsHostWriteSchema.parse(input);
  try {
    await database()
      .prepare('SELECT irsal_write_sessions(?,?,?,?,?::jsonb)')
      .bind(
        eventId,
        requestUser().id,
        value.requestId,
        await hashEventValue(JSON.stringify(value)),
        JSON.stringify(value),
      )
      .first();
  } catch (error) {
    return sessionError(error);
  }
  return readEventSessions(eventId);
}
async function source(slug: string, capability: SessionCapability) {
  const registration = await publicRegistration(slug);
  return {
    eventId: String(registration.event_id),
    hash: await hashEventValue(capability.manageToken),
  };
}
export async function readAttendeeSessions(
  slug: string,
  capability: SessionCapability,
) {
  const { eventId, hash } = await source(slug, capability);
  try {
    const row = await database()
      .prepare('SELECT irsal_read_attendee_sessions(?,?,?) AS agenda')
      .bind(eventId, capability.kind, hash)
      .first();
    return z.object({ agenda: attendeeSessionsSchema }).parse(row).agenda;
  } catch (error) {
    return sessionError(error);
  }
}
export async function handleAttendeeSessions(slug: string, input: unknown) {
  const value = sessionsPublicInputSchema.parse(input);
  if (!('requestId' in value)) {
    const agenda = await readAttendeeSessions(slug, value);
    return {
      agenda,
      accepted: null,
      calendar:
        value.action === 'calendar' ? personalAgendaCalendar(agenda) : null,
    };
  }
  const { eventId, hash } = await source(slug, value);
  let accepted: unknown;
  try {
    const row = await database()
      .prepare('SELECT irsal_book_session(?,?,?,?,?,?::jsonb) AS result')
      .bind(
        eventId,
        value.kind,
        hash,
        value.requestId,
        await hashEventValue(JSON.stringify(value)),
        JSON.stringify(value),
      )
      .first();
    accepted = z
      .object({
        result: z.object({
          action: z.enum(['book', 'cancel']),
          guestId: z.uuid(),
          admissionId: z.uuid(),
          sessionId: z.uuid(),
        }),
      })
      .parse(row).result;
  } catch (error) {
    return sessionError(error);
  }
  return {
    agenda: await readAttendeeSessions(slug, value),
    accepted,
    calendar: null,
  };
}
