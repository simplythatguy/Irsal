import { database } from './server';
import { attributeOrderToPost } from './social-post-link-store';
import { prepareReceiptEmailStatements } from './event-communication-store';
import { readOrderPrice, submittedOrderQuote } from './event-discount-store';
import { ApiError } from './http-security';
import { requestUser } from './request-user';
import { publicRegistration, hashEventValue } from './event-registration-store';
import { guestWriteError, ownedEvent } from './event-operations-store';
import {
  ticketingSettingsSchema,
  ticketOpen,
  validateRegistrationAnswers,
} from './event-ticketing';
import {
  orderInputSchema,
  orderManageSchema,
  type Admission,
  type OrderReceipt,
  type OrderItem,
} from './event-orders';
import type { SavedAnswer, RegistrationAnswers } from './registration-answers';
import { z } from 'zod';
import { decodeKeysetCursor, encodeKeysetCursor } from './keyset-cursor';
import {
  beginPaidOrder,
  readOrderPayment,
  resumeOrderPayment,
} from './event-payment-store';

type Row = Record<string, unknown>;
function answersFor(
  registration: Row,
  ticketId: string | null,
  answers: RegistrationAnswers,
) {
  try {
    return validateRegistrationAnswers(
      ticketingSettingsSchema.parse(registration.ticketing).questions,
      ticketId ?? undefined,
      answers,
    );
  } catch (error) {
    throw new ApiError((error as Error).message);
  }
}
async function orderReceipt(
  order: Row,
  registration: Row,
): Promise<OrderReceipt> {
  const rows = (
    await database()
      .prepare(
        'SELECT * FROM event_guests WHERE order_id=? AND event_id=? AND owner_id=? ORDER BY order_line,id',
      )
      .bind(order.id, registration.event_id, registration.owner_id)
      .all<Row>()
  ).results;
  const settings = ticketingSettingsSchema.parse(registration.ticketing ?? {});
  const items: OrderItem[] = rows.map((row) => ({
    id: String(row.id),
    revision: Number(row.revision),
    ticketId: typeof row.ticket_id === 'string' ? row.ticket_id : null,
    ticketName:
      typeof row.ticket_name === 'string' && row.ticket_name
        ? row.ticket_name
        : 'General admission',
    status: row.status as OrderItem['status'],
    quantity: Number(row.party_size),
    admissions: row.admissions as Admission[],
    answers: row.answers as SavedAnswer[],
  }));
  const states = new Set(items.map((item) => item.status));
  const admitted = items.some((item) =>
    item.admissions.some((a) => a.checkedInAt),
  );
  const payment = await readOrderPayment(String(order.id));
  return {
    id: String(order.id),
    revision: Number(order.revision),
    name: String(order.name),
    email: String(order.email),
    payment,
    pricing: await readOrderPrice(String(order.id)),
    status:
      payment &&
      !payment.fulfilled &&
      !['expired', 'failed'].includes(payment.state)
        ? 'pending'
        : states.size === 0
          ? 'cancelled'
          : states.size > 1
            ? 'mixed'
            : items[0].status,
    items,
    questions: settings.questions.filter(
      (q) =>
        !q.ticketIds.length ||
        items.some(
          (item) => item.ticketId && q.ticketIds.includes(item.ticketId),
        ),
    ),
    collectAttendees: settings.collectAttendees,
    allowEdits:
      settings.allowEdits &&
      !admitted &&
      !!items.length &&
      items.every((item) => item.status !== 'cancelled'),
    canCancel:
      !payment &&
      !admitted &&
      items.some((item) => item.status !== 'cancelled'),
    confirmationMessage: settings.confirmationMessage,
    onlineUrl: items.some((item) => item.status === 'going')
      ? settings.onlineUrl
      : '',
    createdAt: String(order.created_at),
  };
}
async function findOrder(
  eventId: unknown,
  column: 'id' | 'request_id' | 'manage_hash',
  value: string,
) {
  return database()
    .prepare(`SELECT * FROM event_orders WHERE event_id=? AND ${column}=?`)
    .bind(eventId, value)
    .first<Row>();
}
export async function registerEventOrder(slug: string, input: unknown) {
  const value = orderInputSchema.parse(input);
  const registration = await publicRegistration(slug),
    requestHash = await hashEventValue(JSON.stringify(value));
  const prior = await findOrder(
    registration.event_id,
    'request_id',
    value.requestId,
  );
  if (prior) {
    if (prior.request_hash !== requestHash)
      throw new ApiError('This order attempt changed. Start a new order.', 409);
    await resumeOrderPayment(String(prior.id));
    return orderReceipt(prior, registration);
  }
  await publicRegistration(slug, true);
  const settings = ticketingSettingsSchema.parse(registration.ticketing ?? {});
  const items = value.items.map((item) => {
    const ticket = settings.tickets.find((t) => t.id === item.ticketId);
    if ((settings.tickets.length && !ticket) || (item.ticketId && !ticket))
      throw new ApiError('Choose an available ticket type.', 409);
    if (ticket) {
      if (
        ticket.hidden &&
        (!value.accessCode ||
          value.accessCode.toLowerCase() !== ticket.accessCode.toLowerCase())
      )
        throw new ApiError('Enter the invitation code for this ticket.', 403);
      if (!ticketOpen(ticket))
        throw new ApiError('Registration for this ticket is not open.', 409);
      if (
        item.quantity < ticket.minPerOrder ||
        item.quantity > ticket.maxPerOrder
      )
        throw new ApiError(
          `Choose between ${ticket.minPerOrder} and ${ticket.maxPerOrder} ${ticket.name} tickets.`,
        );
    }
    if (settings.collectAttendees && item.attendees.length !== item.quantity)
      throw new ApiError('Add details for every attendee.');
    const answers = settings.collectAttendees
      ? []
      : answersFor(registration, item.ticketId, item.answers);
    const admissions: Admission[] = Array.from(
      { length: item.quantity },
      (_, index) => {
        const person = item.attendees[index];
        return {
          id: crypto.randomUUID(),
          name:
            person?.name ?? (index === 0 ? value.name : 'Guest ' + (index + 1)),
          email: person?.email ?? (index === 0 ? value.email : ''),
          answers: settings.collectAttendees
            ? answersFor(registration, item.ticketId, person!.answers)
            : [],
          checkedInAt: null,
        };
      },
    );
    return {
      id: crypto.randomUUID(),
      ticketId: item.ticketId,
      ticketName: ticket?.name ?? '',
      price: ticket?.price ?? 0,
      quantity: item.quantity,
      answers,
      admissions,
    };
  });
  if (value.discountCode && !value.quoteId)
    throw new ApiError(
      'Apply the discount and review the current total before ordering.',
      409,
    );
  const quote = await submittedOrderQuote(
    String(registration.event_id),
    value.quoteId,
  );
  if (items.some((item) => item.price > 0) && quote?.total !== 0) {
    const id = await beginPaidOrder(registration, value, requestHash, items);
    return orderReceipt(
      (await findOrder(registration.event_id, 'id', id))!,
      registration,
    );
  }
  try {
    const orderId = crypto.randomUUID();
    const db = database();
    const freeCreate = db
      .prepare(
        'SELECT irsal_create_free_order(?,?,?,?,?,?,?,?,?,?,?::jsonb) AS id',
      )
      .bind(
        registration.event_id,
        registration.owner_id,
        registration.ticketing_revision,
        orderId,
        value.name,
        value.email,
        value.requestId,
        requestHash,
        await hashEventValue(value.manageToken),
        value.trackingSource,
        JSON.stringify(items),
      );
    const create = value.quoteId
      ? db
          .prepare(
            'SELECT irsal_prepare_quoted_order(?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?,?,?,?,?,?,?) AS id',
          )
          .bind(
            registration.event_id,
            registration.owner_id,
            registration.ticketing_revision,
            orderId,
            crypto.randomUUID(),
            value.name,
            value.email,
            value.requestId,
            requestHash,
            await hashEventValue(value.manageToken),
            value.trackingSource,
            JSON.stringify(items),
            null,
            null,
            value.acceptedTotal ?? null,
            value.acceptedCurrency ?? null,
            value.quoteId,
            value.discountCode ?? '',
            value.accessCode,
          )
      : freeCreate;
    const emailStatements = await prepareReceiptEmailStatements({
      source: 'order',
      sourceId: orderId,
      eventId: String(registration.event_id),
      ownerId: String(registration.owner_id),
      email: value.email,
      manageToken: value.manageToken,
      requestId: value.requestId,
      requestHash,
      snapshot: registration.snapshot,
      slug: String(registration.slug),
    });
    const result = await db.batch([
      create,
      ...(value.via
        ? [
            attributeOrderToPost(
              db,
              orderId,
              String(registration.event_id),
              value.via,
            ),
          ]
        : []),
      ...emailStatements,
    ]);
    const created = z.object({ id: z.string() }).parse(result[0].results[0]);
    return orderReceipt(
      (await findOrder(registration.event_id, 'id', created.id))!,
      registration,
    );
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function manageEventOrder(slug: string, input: unknown) {
  const value = orderManageSchema.parse(input),
    registration = await publicRegistration(slug);
  const hash = await hashEventValue(value.manageToken),
    order = await findOrder(registration.event_id, 'manage_hash', hash);
  if (!order)
    throw new ApiError(
      'This order could not be found. Use your original private confirmation link.',
      404,
    );
  if (value.action === 'read') return orderReceipt(order, registration);
  if (value.action === 'refresh') {
    await resumeOrderPayment(String(order.id));
    return orderReceipt(
      (await findOrder(registration.event_id, 'id', String(order.id)))!,
      registration,
    );
  }
  if (value.action === 'request_refund') {
    if (!value.refund)
      throw new ApiError('Add the amount and reason for your refund request.');
    try {
      await database()
        .prepare('SELECT irsal_request_refund(?,?,?,?,?,?,?)')
        .bind(
          registration.event_id,
          hash,
          value.refund.requestId,
          await hashEventValue(JSON.stringify(value.refund)),
          value.refund.revision,
          value.refund.amount,
          value.refund.reason,
        )
        .run();
      return orderReceipt(order, registration);
    } catch (error) {
      return guestWriteError(error);
    }
  }
  if (!value.revision)
    throw new ApiError('Reload your order before making changes.', 409);
  const current = await orderReceipt(order, registration);
  let items: { id: string; answers: SavedAnswer[]; admissions: Admission[] }[] =
    [];
  if (value.action === 'update') {
    if (
      !current.allowEdits ||
      !value.items ||
      value.items.length !== current.items.length ||
      new Set(value.items.map((i) => i.id)).size !== value.items.length
    )
      throw new ApiError(
        'This order changed or can no longer be edited. Reload your confirmation.',
        409,
      );
    items = value.items.map((item) => {
      const saved = current.items.find((i) => i.id === item.id);
      if (
        !saved ||
        item.attendees.length !== saved.quantity ||
        item.attendees.some((a, i) => a.id !== saved.admissions[i].id)
      )
        throw new ApiError(
          'Include every attendee in the original order.',
          409,
        );
      return {
        id: item.id,
        answers: current.collectAttendees
          ? []
          : answersFor(registration, saved.ticketId, item.answers),
        admissions: item.attendees.map((a) => ({
          id: a.id,
          name: a.name,
          email: a.email,
          answers: current.collectAttendees
            ? answersFor(registration, saved.ticketId, a.answers)
            : [],
          checkedInAt: null,
        })),
      };
    });
  }
  try {
    await database()
      .prepare('SELECT irsal_manage_free_order(?,?,?,?,?,?::jsonb)')
      .bind(
        registration.event_id,
        hash,
        value.revision,
        registration.ticketing_revision,
        value.action,
        JSON.stringify(items),
      )
      .first();
    return orderReceipt(
      (await findOrder(registration.event_id, 'id', String(order.id)))!,
      registration,
    );
  } catch (error) {
    return guestWriteError(error);
  }
}

/** Host lookup is still tied to the exact owned event, never a public email search. */
export async function readOwnedOrder(eventId: string, orderId: string) {
  await ownedEvent(eventId);
  const order = await database()
    .prepare(
      'SELECT * FROM event_orders WHERE id=? AND event_id=? AND owner_id=?',
    )
    .bind(orderId, eventId, requestUser().id)
    .first<Row>();
  if (!order) throw new ApiError('Order not found.', 404);
  const registration = await database()
    .prepare(
      'SELECT * FROM event_registrations WHERE event_id=? AND owner_id=?',
    )
    .bind(eventId, requestUser().id)
    .first<Row>();
  return orderReceipt(order, registration!);
}

export async function changeOwnedOrder(
  eventId: string,
  orderId: string,
  input: unknown,
) {
  await ownedEvent(eventId, true);
  const value = z
    .object({
      revision: z.number().int().min(1),
      status: z.enum(['going', 'cancelled']),
    })
    .parse(input);
  try {
    await database()
      .prepare('SELECT irsal_change_free_order_status(?,?,?,?,?)')
      .bind(eventId, requestUser().id, orderId, value.revision, value.status)
      .first();
    return readOwnedOrder(eventId, orderId);
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function readOwnedOrders(eventId: string, input: unknown = {}) {
  const event = await ownedEvent(eventId);
  const query = z
    .object({
      search: z.string().trim().max(200).default(''),
      scope: z.enum(['event', 'organization', 'workspace']).default('event'),
      page: z.coerce.number().int().min(1).max(10000).default(1),
      after: z.string().max(240).default(''),
      refundRequests: z.enum(['all', 'pending']).default('all'),
    })
    .parse(input);
  const search = query.search.replace(/\p{Cc}/gu, '').trim();
  const after = query.after
    ? decodeKeysetCursor(query.after, 'Invalid order page.')
    : null;
  const where = ['o.owner_id=?'],
    values: unknown[] = [requestUser().id];
  if (query.scope === 'event') {
    where.push('o.event_id=?');
    values.push(eventId);
  } else if (query.scope === 'organization') {
    where.push('c.group_id=?');
    values.push(event.campaignId);
  }
  if (search) {
    // Each branch is served by its own trigram index.
    where.push(
      "o.id IN (SELECT id FROM event_orders WHERE owner_id=? AND (lower(name)||chr(1)||lower(email)||chr(1)||lower(id)) LIKE lower(?) ESCAPE '!' UNION SELECT order_id FROM event_guests WHERE owner_id=? AND order_id IS NOT NULL AND irsal_admission_search(admissions) LIKE lower(?) ESCAPE '!')",
    );
    const term = '%' + search.replace(/[!%_]/g, '!$&') + '%';
    values.push(requestUser().id, term, requestUser().id, term);
  }
  if (query.refundRequests === 'pending')
    where.push(
      "EXISTS(SELECT 1 FROM event_refund_requests q LEFT JOIN event_payment_refunds f ON f.id=q.refund_id WHERE q.order_id=o.id AND (q.state='requested' OR f.state='failed') AND p.refunded<p.amount)",
    );
  if (after) {
    where.push('(o.created_at,o.id)<(?::timestamptz,?)');
    values.push(after.at, after.id);
  }
  // Choose the page from the ordered index first, then aggregate only its rows.
  const rows = (
    await database()
      .prepare(
        `WITH selected AS (
          SELECT o.id FROM event_orders o JOIN campaigns c ON c.id=o.event_id AND c.owner_id=o.owner_id
          LEFT JOIN event_payments p ON p.order_id=o.id WHERE ` +
          where.join(' AND ') +
          ` ORDER BY o.created_at DESC,o.id DESC LIMIT 51 OFFSET ?)
        SELECT o.id,o.event_id AS "eventId",o.name,o.email,o.created_at AS "createdAt",o.created_at::text AS cursor_time,c.name AS "eventName",COALESCE((c.payload->>'archived')::boolean,false) AS archived,
          COALESCE(sum(g.party_size),(SELECT sum((i->>'quantity')::integer) FROM jsonb_array_elements(d.items) i),0)::integer AS quantity,
          COALESCE(sum(g.checked_in_count),0)::integer AS "checkedIn",
          EXISTS(SELECT 1 FROM event_refund_requests q LEFT JOIN event_payment_refunds f ON f.id=q.refund_id WHERE q.order_id=o.id AND (q.state='requested' OR f.state='failed') AND p.refunded<p.amount) AS "refundRequested",
          CASE WHEN p.id IS NOT NULL AND NOT p.fulfilled AND p.state NOT IN ('expired','failed') THEN 'pending'
            WHEN count(DISTINCT g.status)>1 THEN 'mixed' ELSE COALESCE(min(g.status),'cancelled') END AS status
          FROM selected s JOIN event_orders o ON o.id=s.id JOIN campaigns c ON c.id=o.event_id AND c.owner_id=o.owner_id
          LEFT JOIN event_guests g ON g.order_id=o.id LEFT JOIN event_payments p ON p.order_id=o.id LEFT JOIN event_payment_payloads d ON d.payment_id=p.id
          GROUP BY o.id,c.id,p.id,d.payment_id ORDER BY o.created_at DESC,o.id DESC`,
      )
      .bind(...values, after ? 0 : (query.page - 1) * 50)
      .all<Record<string, unknown>>()
  ).results;
  const orders = rows.slice(0, 50).map(({ cursor_time: _, ...order }) => order);
  return {
    orders,
    page: query.page,
    hasMore: rows.length > 50,
    nextCursor:
      rows.length > 50
        ? encodeKeysetCursor(rows[49].cursor_time, rows[49].id)
        : null,
  };
}
