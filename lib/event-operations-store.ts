import { ApiError, database } from './server';
import { requestUser } from './request-user';
import type { Campaign } from './document';
import {
  emptyEventPlan,
  eventPlanSchema,
  eventPlanWriteSchema,
  guestCreateSchema,
  guestUpdateSchema,
  guestImportSchema,
  type EventPlanRecord,
  type EventGuest,
  type EventGuests,
  type EventRegistration,
} from './event-operations';

type Row = Record<string, unknown>;
const owner = () => requestUser().id;
export const eventConflict = () =>
  new ApiError(
    'This event changed in another window. Refresh and try again. Your unsaved changes are still here.',
    409,
  );
const iso = (value: unknown) =>
  value instanceof Date ? value.toISOString() : String(value);

export async function ownedEvent(eventId: string, active = false) {
  const row = await database()
    .prepare('SELECT payload,revision FROM campaigns WHERE id=? AND owner_id=?')
    .bind(eventId, owner())
    .first<{ payload: Campaign; revision: number }>();
  if (!row) throw new ApiError('Event not found.', 404);
  if (active && row.payload.archived)
    throw new ApiError('Restore this event before making changes.', 409);
  return { ...row.payload, id: eventId, revision: row.revision };
}
export async function readEventPlan(eventId: string): Promise<EventPlanRecord> {
  await ownedEvent(eventId);
  const row = await database()
    .prepare('SELECT * FROM event_plans WHERE event_id=? AND owner_id=?')
    .bind(eventId, owner())
    .first<Row>();
  return row
    ? {
        eventId,
        revision: Number(row.revision),
        updatedAt: iso(row.updated_at),
        plan: eventPlanSchema.parse(row.payload),
      }
    : { eventId, revision: 0, updatedAt: null, plan: emptyEventPlan() };
}
export async function saveEventPlan(eventId: string, input: unknown) {
  await ownedEvent(eventId, true);
  const value = eventPlanWriteSchema.parse(input);
  if (value.revision === 0) {
    await database()
      .prepare(
        'INSERT INTO event_plans(event_id,owner_id,payload) VALUES(?,?,?::jsonb) ON CONFLICT(event_id) DO NOTHING',
      )
      .bind(eventId, owner(), JSON.stringify(value.plan))
      .run();
  } else {
    const result = await database()
      .prepare(
        'UPDATE event_plans SET payload=?::jsonb, revision=revision+1, updated_at=now() WHERE event_id=? AND owner_id=? AND revision=? RETURNING event_id',
      )
      .bind(JSON.stringify(value.plan), eventId, owner(), value.revision)
      .first();
    if (result) return readEventPlan(eventId);
  }
  const current = await readEventPlan(eventId);
  // An exact replay after a lost response is successful; a stale edit is not.
  if (JSON.stringify(current.plan) !== JSON.stringify(value.plan))
    throw eventConflict();
  return current;
}

export function registrationFromRow(row: Row): EventRegistration {
  return {
    eventId: String(row.event_id),
    revision: Number(row.revision),
    slug: String(row.slug),
    publicSlug: typeof row.public_slug === 'string' ? row.public_slug : null,
    state: row.state as EventRegistration['state'],
    capacity: row.capacity === null ? null : Number(row.capacity),
    registered: Number(row.registered),
    snapshot: row.snapshot as EventRegistration['snapshot'],
    designRevision:
      row.design_revision == null ? null : Number(row.design_revision),
    updatedAt: iso(row.updated_at),
  };
}
export async function readEventRegistration(
  eventId: string,
): Promise<EventRegistration> {
  await ownedEvent(eventId);
  const row = await database()
    .prepare(
      'SELECT * FROM event_registrations WHERE event_id=? AND owner_id=?',
    )
    .bind(eventId, owner())
    .first<Row>();
  return row
    ? registrationFromRow(row)
    : {
        eventId,
        revision: 0,
        slug: null,
        state: 'draft',
        capacity: null,
        registered: 0,
        snapshot: null,
        designRevision: null,
        updatedAt: null,
      };
}
export async function ensureEventRegistration(eventId: string) {
  await ownedEvent(eventId, true);
  await database()
    .prepare(
      'INSERT INTO event_registrations(event_id,owner_id,slug) VALUES(?,?,?) ON CONFLICT(event_id) DO NOTHING',
    )
    .bind(eventId, owner(), crypto.randomUUID())
    .run();
}

export function guestFromRow(row: Row): EventGuest {
  return {
    id: String(row.id),
    eventId: String(row.event_id),
    revision: Number(row.revision),
    name: String(row.name),
    email: String(row.email),
    partySize: Number(row.party_size),
    status: row.status as EventGuest['status'],
    source: row.source as EventGuest['source'],
    notes: String(row.notes),
    checkedInAt: row.checked_in_at ? iso(row.checked_in_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ticketId: typeof row.ticket_id === 'string' ? row.ticket_id : null,
    ticketName: typeof row.ticket_name === 'string' ? row.ticket_name : '',
    answers: (row.answers ?? []) as EventGuest['answers'],
    trackingSource:
      typeof row.tracking_source === 'string' ? row.tracking_source : '',
    checkInCode: typeof row.checkin_code === 'string' ? row.checkin_code : '',
    orderId: typeof row.order_id === 'string' ? row.order_id : null,
    checkedInCount: Number(
      row.checked_in_count ?? (row.checked_in_at ? row.party_size : 0),
    ),
    admissions: (row.admissions ?? []) as EventGuest['admissions'],
  };
}
export async function readEventGuests(
  eventId: string,
  options: { search?: string; status?: string; cursor?: string } = {},
): Promise<EventGuests> {
  await ownedEvent(eventId);
  const db = database();
  const search = (options.search ?? '')
      .replace(/\p{Cc}/gu, '')
      .trim()
      .slice(0, 200),
    status = options.status ?? 'all',
    cursor = options.cursor ?? '';
  let after: string[] = [];
  if (cursor) {
    try {
      if (cursor.length > 180) throw Error();
      after = atob(cursor.replaceAll('-', '+').replaceAll('_', '/')).split('|');
      if (
        after.length !== 2 ||
        !Number.isFinite(Date.parse(after[0])) ||
        !/^[a-f0-9-]{36}$/i.test(after[1])
      )
        throw Error();
    } catch {
      throw new ApiError('Invalid guest page.');
    }
  }
  if (
    !['all', 'going', 'waitlist', 'cancelled', 'checked-in', 'not-checked-in'].includes(status)
  )
    throw new ApiError('Invalid guest filter.');
  const where = [
    'event_id=? AND owner_id=?',
    ...(search
      ? [
          "irsal_guest_search(name,email,admissions) LIKE lower(?) ESCAPE '!'",
        ]
      : []),
    ...(status === 'checked-in'
      ? ['checked_in_count>0']
      : status === 'not-checked-in'
        ? ["status='going' AND checked_in_count<party_size"]
        : status === 'all'
        ? []
        : ['status=?']),
    ...(cursor ? ['(created_at,id)>(?::timestamptz,?)'] : []),
  ].join(' AND ');
  const term = '%' + search.replace(/[!%_]/g, '!$&') + '%';
  const values = [
    eventId,
    owner(),
    ...(search ? [term] : []),
    ...(['all', 'checked-in', 'not-checked-in'].includes(status) ? [] : [status]),
    ...after,
  ];
  const results = await db.batch([
    db
      .prepare(
        'SELECT *,created_at::text AS cursor_time FROM event_guests WHERE ' +
          where +
          ' ORDER BY created_at,id LIMIT 201',
      )
      .bind(...values),
    db
      .prepare(
        "SELECT COALESCE(sum(party_size) FILTER (WHERE status='going'),0)::integer AS going,COALESCE(sum(party_size) FILTER (WHERE status='waitlist'),0)::integer AS waitlist,COALESCE(sum(party_size) FILTER (WHERE status='cancelled'),0)::integer AS cancelled,COALESCE(sum(checked_in_count),0)::integer AS checked_in,count(*)::integer AS total FROM event_guests WHERE event_id=? AND owner_id=?",
      )
      .bind(eventId, owner()),
  ]);
  const summary = results[1].results[0];
  const guests = results[0].results.slice(0, 200).map(guestFromRow);
  return {
    guests,
    summary: {
      going: Number(summary.going),
      waitlist: Number(summary.waitlist),
      cancelled: Number(summary.cancelled),
      checkedIn: Number(summary.checked_in),
      total: Number(summary.total),
    },
    limit: 200,
    truncated: results[0].results.length > 200,
    nextCursor:
      results[0].results.length > 200
        ? btoa(
            String(results[0].results[199].cursor_time) +
              '|' +
              guests.at(-1)!.id,
          )
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replace(/=+$/, '')
        : null,
  };
}
export function guestWriteError(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === 'P0001') throw new ApiError((error as Error).message, 409);
  if (code === '40P01' || code === '40001')
    throw new ApiError(
      'Another registration changed at the same time. Retry this action.',
      409,
    );
  if (code === '23502') throw eventConflict();
  if (code === '23505')
    throw new ApiError(
      'A guest with that email is already on this event’s list. Edit the existing guest instead.',
      409,
    );
  if (code === '23514')
    throw new ApiError(
      'There are not enough available places. Use the waitlist or increase the event capacity.',
      409,
    );
  if (code === '42501')
    throw new ApiError('This event is no longer available for changes.', 409);
  throw error;
}
export async function addEventGuest(eventId: string, input: unknown) {
  const value = guestCreateSchema.parse(input);
  await ensureEventRegistration(eventId);
  const previous = await database()
    .prepare(
      'SELECT * FROM event_guests WHERE id=? AND event_id=? AND owner_id=?',
    )
    .bind(value.id, eventId, owner())
    .first<Row>();
  if (previous) {
    const guest = guestFromRow(previous);
    if (
      guest.name !== value.name ||
      guest.email !== value.email ||
      guest.partySize !== value.partySize ||
      guest.status !== value.status ||
      guest.notes !== value.notes
    )
      throw eventConflict();
    return guest;
  }
  try {
    const row = await database()
      .prepare(
        "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,notes,source) VALUES(?,?,?,?,?,?,?,?,'manual') ON CONFLICT(id) DO UPDATE SET id=CASE WHEN event_guests.event_id=excluded.event_id AND event_guests.owner_id=excluded.owner_id AND event_guests.name=excluded.name AND event_guests.email=excluded.email AND event_guests.party_size=excluded.party_size AND event_guests.status=excluded.status AND event_guests.notes=excluded.notes THEN event_guests.id ELSE NULL END RETURNING *",
      )
      .bind(
        value.id,
        eventId,
        owner(),
        value.name,
        value.email,
        value.partySize,
        value.status,
        value.notes,
      )
      .first<Row>();
    return guestFromRow(row!);
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function updateEventGuest(
  eventId: string,
  guestId: string,
  input: unknown,
) {
  await ownedEvent(eventId, true);
  const value = guestUpdateSchema.parse(input);
  if (value.checkedIn && value.status !== 'going')
    throw new ApiError('Only confirmed guests can check in.');
  try {
    const row = await database()
      .prepare(
        "UPDATE event_guests SET name=?,email=?,party_size=?,status=?,notes=?,admissions=CASE WHEN ? THEN (SELECT jsonb_agg(jsonb_set(a,'{checkedInAt}','null'::jsonb) ORDER BY n) FROM jsonb_array_elements(admissions) WITH ORDINALITY p(a,n)) ELSE admissions END,checked_in_at=CASE WHEN ? THEN COALESCE(checked_in_at,now()) ELSE NULL END,revision=revision+1,updated_at=now() WHERE id=? AND event_id=? AND owner_id=? AND revision=? AND (order_id IS NULL OR status=?) RETURNING *",
      )
      .bind(
        value.name,
        value.email,
        value.partySize,
        value.status,
        value.notes,
        value.resetAdmissions ?? false,
        value.checkedIn,
        guestId,
        eventId,
        owner(),
        value.revision,
        value.status,
      )
      .first<Row>();
    if (row) return guestFromRow(row);
    const current = await database()
      .prepare(
        'SELECT * FROM event_guests WHERE id=? AND event_id=? AND owner_id=?',
      )
      .bind(guestId, eventId, owner())
      .first<Row>();
    if (!current) throw new ApiError('Guest not found.', 404);
    if (current.order_id && current.status !== value.status)
      throw new ApiError(
        'Change ticket status from Orders to keep the whole order together.',
        409,
      );
    const guest = guestFromRow(current);
    if (
      guest.name === value.name &&
      guest.email === value.email &&
      guest.partySize === value.partySize &&
      guest.status === value.status &&
      guest.notes === value.notes &&
      !!guest.checkedInAt === value.checkedIn
    )
      return guest;
    throw eventConflict();
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function deleteEventGuest(
  eventId: string,
  guestId: string,
  revision: number,
) {
  await ownedEvent(eventId, true);
  const row = await database()
    .prepare(
      'DELETE FROM event_guests WHERE id=? AND event_id=? AND owner_id=? AND revision=? AND order_id IS NULL RETURNING id',
    )
    .bind(guestId, eventId, owner(), revision)
    .first();
  if (!row) {
    const current = await database()
      .prepare(
        'SELECT order_id FROM event_guests WHERE id=? AND event_id=? AND owner_id=?',
      )
      .bind(guestId, eventId, owner())
      .first<Row>();
    if (current?.order_id)
      throw new ApiError(
        'Cancel the order from Orders. Individual order records cannot be removed.',
        409,
      );
    throw eventConflict();
  }
  return { deleted: true };
}
export async function importEventGuests(eventId: string, input: unknown) {
  const { guests } = guestImportSchema.parse(input);
  if (new Set(guests.map((g) => g.id)).size !== guests.length)
    throw new ApiError('Each imported guest needs a unique ID.');
  await ensureEventRegistration(eventId);
  const db = database();
  try {
    // One transaction: invalid email/capacity/replayed bytes roll back the entire file.
    const results = await db.batch(
      guests.map((g) =>
        db
          .prepare(
            "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,notes,source) VALUES(?,?,?,?,?,?,?,?,'import') ON CONFLICT(id) DO UPDATE SET id=CASE WHEN event_guests.event_id=excluded.event_id AND event_guests.owner_id=excluded.owner_id AND event_guests.name=excluded.name AND event_guests.email=excluded.email AND event_guests.party_size=excluded.party_size AND event_guests.status=excluded.status AND event_guests.notes=excluded.notes THEN event_guests.id ELSE NULL END RETURNING id",
          )
          .bind(
            g.id,
            eventId,
            owner(),
            g.name,
            g.email,
            g.partySize,
            g.status,
            g.notes,
          ),
      ),
    );
    if (results.some((r) => !r.results.length)) throw eventConflict();
    return { imported: guests.length };
  } catch (error) {
    return guestWriteError(error);
  }
}
