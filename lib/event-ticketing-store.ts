import { ApiError, database } from './server';
import { requestUser } from './request-user';
import {
  ensureEventRegistration,
  eventConflict,
  guestFromRow,
  guestWriteError,
  ownedEvent,
  readEventRegistration,
  updateEventGuest,
} from './event-operations-store';
import {
  ticketingSettingsSchema,
  publicTicketingSettingsSchema,
  ticketingWriteSchema,
  ticketOpen,
  type PublicTicketing,
  type TicketingRecord,
  type TicketingSettings,
} from './event-ticketing';
import { z } from 'zod';
import { eventPaymentAvailability } from './event-payment-store';
import { eventSchedule } from './event-schedule';
import { reportZone } from './event-dates';
type Row = Record<string, unknown>;
export async function ticketCounts(
  eventId: string,
): Promise<Record<string, number>> {
  const result = await database()
    .prepare(
      "SELECT ticket_id,sum(n)::integer AS n FROM (SELECT ticket_id,party_size AS n FROM event_guests WHERE event_id=? AND status='going' AND ticket_id IS NOT NULL UNION ALL SELECT ticket_id,quantity AS n FROM event_payment_holds WHERE event_id=?) counts GROUP BY ticket_id",
    )
    .bind(eventId, eventId)
    .all<{ ticket_id: string; n: number }>();
  return Object.fromEntries(
    result.results.map((r) => [r.ticket_id, Number(r.n)]),
  );
}
export async function readEventTicketing(
  eventId: string,
): Promise<TicketingRecord> {
  await ownedEvent(eventId);
  const row = await database()
    .prepare(
      'SELECT ticketing,ticketing_revision FROM event_registrations WHERE event_id=? AND owner_id=?',
    )
    .bind(eventId, requestUser().id)
    .first<Row>();
  return {
    eventId,
    revision: Number(row?.ticketing_revision ?? 0),
    settings: ticketingSettingsSchema.parse(row?.ticketing ?? {}),
    counts: await ticketCounts(eventId),
  };
}
export async function saveEventTicketing(eventId: string, input: unknown) {
  const value = ticketingWriteSchema.parse(input);
  const campaign = await ownedEvent(eventId, true);
  if (campaign.lifecycle?.startsAt !== undefined) {
    const saved = await readEventTicketing(eventId);
    if (
      (['startsAt', 'endsAt', 'timeZone'] as const).some(
        (key) => value.settings[key] !== saved.settings[key],
      )
    )
      throw new ApiError(
        'Edit the event schedule in Event details, then review and publish the event page.',
        409,
      );
  }
  const registration = await readEventRegistration(eventId);
  const privateListing =
    value.settings.listing === 'public' && registration.state === 'draft';
  const schedule = eventSchedule(campaign, value.settings);
  publicTicketingSettingsSchema.parse({
    ...value.settings,
    ...(privateListing
      ? { ...schedule, timeZone: schedule.timeZone ?? value.settings.timeZone }
      : {}),
  });
  await ensureEventRegistration(eventId);
  try {
    const row = await database()
      .prepare(
        "UPDATE event_registrations SET ticketing=?::jsonb,ticketing_revision=ticketing_revision+1,updated_at=now() WHERE event_id=? AND owner_id=? AND ticketing_revision=? AND (NOT ?::boolean OR (state='draft' AND EXISTS(SELECT 1 FROM campaigns WHERE id=? AND owner_id=? AND revision=? FOR SHARE))) RETURNING event_id",
      )
      .bind(
        JSON.stringify(value.settings),
        eventId,
        requestUser().id,
        value.revision,
        privateListing,
        eventId,
        requestUser().id,
        campaign.revision,
      )
      .first();
    const current = await readEventTicketing(eventId);
    if (
      !row &&
      JSON.stringify(current.settings) !== JSON.stringify(value.settings)
    )
      throw eventConflict();
    return current;
  } catch (error) {
    return ticketingError(error);
  }
}
export function ticketingError(error: unknown): never {
  if ((error as { code?: string }).code === 'P0001')
    throw new ApiError((error as Error).message, 409);
  return guestWriteError(error);
}
export async function publicTicketing(
  eventId: string,
  settings: TicketingSettings,
  accessCode = '',
): Promise<PublicTicketing> {
  const counts = await ticketCounts(eventId);
  const payment = await eventPaymentAvailability(eventId);
  const tickets = settings.tickets.filter(
    (t) =>
      !t.hidden ||
      (accessCode && t.accessCode.toLowerCase() === accessCode.toLowerCase()),
  );
  return {
    currency: settings.currency,
    refundPolicy: settings.refundPolicy,
    paymentsAvailable: payment.available,
    paymentMode: payment.mode,
    tickets: tickets.map(
      ({
        accessCode: _code,
        checkInOpensAt: _start,
        checkInClosesAt: _end,
        ...t
      }) => ({
        ...t,
        remaining:
          settings.showRemaining && t.capacity !== null
            ? Math.max(0, t.capacity - (counts[t.id] ?? 0))
            : null,
        available:
          ticketOpen(t) &&
          (t.price === 0 || payment.available) &&
          ((t.price === 0 && settings.waitlistEnabled) ||
            t.capacity === null ||
            t.capacity - (counts[t.id] ?? 0) >= t.minPerOrder),
        unavailableReason: !ticketOpen(t) ? 'sales_window'
          : !((t.price === 0 && settings.waitlistEnabled) || t.capacity === null || t.capacity - (counts[t.id] ?? 0) >= t.minPerOrder) ? 'capacity'
          : t.price > 0 && !payment.available ? 'payment' : null,
        full:
          t.capacity !== null &&
          t.capacity - (counts[t.id] ?? 0) < t.minPerOrder,
      }),
    ),
    collectAttendees: settings.collectAttendees,
    hasHiddenTickets: settings.tickets.some((t) => t.hidden),
    questions: settings.questions.filter(
      (q) =>
        !q.ticketIds.length ||
        q.ticketIds.some((id) => tickets.some((t) => t.id === id)),
    ),
    faqs: settings.faqs,
    agenda: settings.agenda,
    contactEmail: settings.contactEmail,
    opensAt: settings.opensAt,
    closesAt: settings.closesAt,
    waitlistEnabled: settings.waitlistEnabled,
    closedMessage: settings.closedMessage,
    listing: settings.listing,
    category: settings.category,
    tags: settings.tags,
  };
}
const checkInSchema = z.object({
  code: z.uuid(),
  revision: z.number().int().min(1).optional(),
  checkIn: z.boolean().default(false),
  undo: z.boolean().default(false),
});
export async function checkInEventTicket(eventId: string, input: unknown) {
  const value = checkInSchema.parse(input);
  await ownedEvent(eventId, true);
  const row = await database()
    .prepare(
      // Separate branches let each code form use its own index.
      '(SELECT * FROM event_guests WHERE event_id=? AND owner_id=? AND checkin_code=?) UNION ALL (SELECT * FROM event_guests WHERE event_id=? AND owner_id=? AND admissions @> ?::jsonb) LIMIT 1',
    )
    .bind(
      eventId,
      requestUser().id,
      value.code,
      eventId,
      requestUser().id,
      JSON.stringify([{ id: value.code }]),
    )
    .first<Row>();
  if (!row)
    throw new ApiError('This ticket does not belong to this event.', 404);
  const guest = guestFromRow(row);
  const admission = guest.admissions?.find((a) => a.id === value.code);
  if (admission) guest.admission = admission;
  if (!value.checkIn && !value.undo) return guest;
  if (value.checkIn && value.undo)
    throw new ApiError('Choose one admission action.');
  if (guest.status !== 'going')
    throw new ApiError('Only confirmed tickets can check in.', 409);
  if (!value.undo && (admission ? admission.checkedInAt : guest.checkedInAt))
    throw new ApiError('This ticket has already checked in.', 409);
  if (value.revision !== guest.revision) throw eventConflict();
  if (admission) {
    const admissions = guest.admissions!.map((a) =>
      a.id === value.code
        ? { ...a, checkedInAt: value.undo ? null : new Date().toISOString() }
        : a,
    );
    try {
      const saved = await database()
        .prepare(
          'UPDATE event_guests SET admissions=?::jsonb,revision=revision+1,updated_at=now() WHERE id=? AND event_id=? AND owner_id=? AND revision=? RETURNING *',
        )
        .bind(
          JSON.stringify(admissions),
          guest.id,
          eventId,
          requestUser().id,
          value.revision,
        )
        .first<Row>();
      if (!saved) throw eventConflict();
      const result = guestFromRow(saved);
      return {
        ...result,
        admission: result.admissions!.find((a) => a.id === value.code),
      };
    } catch (error) {
      return guestWriteError(error);
    }
  }
  return updateEventGuest(eventId, guest.id, {
    ...guest,
    revision: value.revision,
    checkedIn: !value.undo,
    resetAdmissions: value.undo,
  });
}
const reportQuerySchema = z
  .object({
    scope: z.enum(['event', 'organization', 'workspace']).default('event'),
    from: z.union([z.iso.date(), z.literal('')]).default(''),
    to: z.union([z.iso.date(), z.literal('')]).default(''),
  })
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    'End date must follow the start date.',
  );
export async function eventRegistrationReport(
  eventId: string,
  input: unknown = {},
) {
  const event = await ownedEvent(eventId),
    query = reportQuerySchema.parse(input);
  // Days are the event's own calendar days, as every other surface names them.
  const zone = reportZone(event.lifecycle?.timeZone);
  const db = database(),
    owner = requestUser().id;
  const predicates = ['g.owner_id=?'],
    args: unknown[] = [owner];
  if (query.scope === 'event') {
    predicates.push('g.event_id=?');
    args.push(eventId);
  } else if (query.scope === 'organization') {
    predicates.push('c.group_id=?');
    args.push(event.campaignId);
  }
  if (query.from) {
    predicates.push('g.created_at>=(?::date)::timestamp AT TIME ZONE ?');
    args.push(query.from, zone);
  }
  if (query.to) {
    predicates.push('g.created_at<(?::date+1)::timestamp AT TIME ZONE ?');
    args.push(query.to, zone);
  }
  const from =
      ' FROM event_guests g JOIN campaigns c ON c.id=g.event_id AND c.owner_id=g.owner_id',
    where = ' WHERE ' + predicates.join(' AND '),
    scope = from + where;
  const results = await db.batch([
    db
      .prepare(
        "SELECT COALESCE(NULLIF(g.ticket_name,''),'General admission') AS label,c.name AS event,g.status,COALESCE(sum(g.party_size),0)::integer AS people,COALESCE(sum(g.checked_in_count),0)::integer AS checked_in" +
          scope +
          ' GROUP BY g.event_id,g.ticket_id,g.ticket_name,c.name,g.status ORDER BY c.name,g.ticket_name,g.status',
      )
      .bind(...args),
    db
      .prepare(
        "SELECT COALESCE(NULLIF(g.tracking_source,''),'Direct / unknown') AS label,count(DISTINCT COALESCE(g.order_id,g.id))::integer AS registrations,COALESCE(sum(g.party_size) FILTER(WHERE g.status='going'),0)::integer AS people" +
          scope +
          ' GROUP BY g.tracking_source ORDER BY people DESC,g.tracking_source',
      )
      .bind(...args),
    db
      .prepare(
        "SELECT to_char(g.created_at AT TIME ZONE ?,'YYYY-MM-DD') AS date,count(DISTINCT COALESCE(g.order_id,g.id))::integer AS registrations,COALESCE(sum(g.party_size),0)::integer AS people" +
          scope +
          ' GROUP BY 1 ORDER BY 1 DESC LIMIT 366',
      )
      .bind(zone, ...args),
    // A post's own link, resolved at registration against the same event.
    db
      .prepare(
        "SELECT d.id,c.name AS event,d.payload->'account'->>'platform' AS platform,d.payload->'account'->>'name' AS account,COALESCE(d.payload->'options'->>'postType',d.payload->>'format') AS post_type,COALESCE(d.published_at,d.scheduled_at,d.created_at) AS posted_at,COALESCE(sum(g.party_size) FILTER(WHERE g.status='going'),0)::integer AS going,COALESCE(sum(g.checked_in_count),0)::integer AS checked_in" +
          from +
          ' LEFT JOIN event_orders o ON o.id=g.order_id AND o.event_id=g.event_id AND o.owner_id=g.owner_id JOIN social_post_links l ON l.token=COALESCE(o.post_link,g.post_link) AND l.event_id=g.event_id AND l.owner_id=g.owner_id JOIN social_deliveries d ON d.id=l.delivery_id AND d.owner_id=l.owner_id' +
          where +
          " GROUP BY d.id,c.id HAVING sum(g.party_size) FILTER(WHERE g.status='going')>0 OR sum(g.checked_in_count)>0 ORDER BY going DESC,posted_at,d.id LIMIT 200",
      )
      .bind(...args),
    db
      .prepare(
        "SELECT c.id,c.name AS label,count(DISTINCT COALESCE(g.order_id,g.id))::integer AS registrations,COALESCE(sum(g.party_size) FILTER(WHERE g.status='going'),0)::integer AS people,COALESCE(sum(g.checked_in_count),0)::integer AS checked_in" +
          scope +
          ' GROUP BY c.id,c.name ORDER BY c.name,c.id LIMIT 1000',
      )
      .bind(...args),
  ]);
  return {
    tickets: results[0].results,
    sources: results[1].results,
    daily: results[2].results,
    posts: results[3].results,
    events: results[4].results,
    scope: query.scope,
    timeZone: zone,
    generatedAt: new Date().toISOString(),
  };
}
