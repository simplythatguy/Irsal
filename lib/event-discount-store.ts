import { z } from 'zod';
import { database, ApiError } from './server';
import { requestUser } from './request-user';
import {
  ownedEvent,
  ensureEventRegistration,
  guestWriteError,
} from './event-operations-store';
import { publicRegistration } from './event-registration-store';
import {
  discountSettingsSchema,
  discountWriteSchema,
  quoteInputSchema,
  orderQuoteSchema,
  orderPriceSchema,
  type EventDiscountRecord,
} from './event-discounts';

export async function readEventDiscounts(
  eventId: string,
): Promise<EventDiscountRecord> {
  await ownedEvent(eventId);
  const row = await database()
    .prepare(
      'SELECT d.revision,d.settings,r.ticketing FROM event_registrations r LEFT JOIN event_discount_settings d ON d.event_id=r.event_id AND d.owner_id=r.owner_id WHERE r.event_id=? AND r.owner_id=?',
    )
    .bind(eventId, requestUser().id)
    .first<{
      revision: number | null;
      settings: unknown;
      ticketing: unknown;
    }>();
  const currency = z
    .object({ currency: z.string().default('cad') })
    .parse(row?.ticketing ?? {}).currency;
  const settings = discountSettingsSchema.parse(
    row?.settings ?? { currency, offers: [] },
  );
  const rows = await database()
    .prepare(
      "SELECT offer_id,state,count(*)::integer AS n FROM event_discount_redemptions WHERE event_id=? AND owner_id=? AND state<>'released' GROUP BY offer_id,state",
    )
    .bind(eventId, requestUser().id)
    .all<{ offer_id: string; state: string; n: number }>();
  const uses: EventDiscountRecord['uses'] = {};
  for (const use of rows.results) {
    const current = uses[use.offer_id] ?? { reserved: 0, consumed: 0 };
    if (use.state === 'reserved') current.reserved = Number(use.n);
    if (use.state === 'consumed') current.consumed = Number(use.n);
    uses[use.offer_id] = current;
  }
  return { eventId, revision: Number(row?.revision ?? 0), settings, uses };
}
export async function saveEventDiscounts(eventId: string, input: unknown) {
  await ownedEvent(eventId, true);
  await ensureEventRegistration(eventId);
  const value = discountWriteSchema.parse(input);
  try {
    await database()
      .prepare('SELECT irsal_save_event_discounts(?,?,?,?::jsonb)')
      .bind(
        eventId,
        requestUser().id,
        value.revision,
        JSON.stringify(value.settings),
      )
      .run();
    return readEventDiscounts(eventId);
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function createPublicOrderQuote(slug: string, input: unknown) {
  const value = quoteInputSchema.parse(input),
    registration = await publicRegistration(slug, true);
  try {
    const result = await database()
      .prepare('SELECT irsal_create_order_quote(?,?::jsonb,?,?) AS quote')
      .bind(
        registration.event_id,
        JSON.stringify(value.items),
        value.discountCode,
        value.accessCode,
      )
      .first<{ quote: unknown }>();
    return orderQuoteSchema.parse(result?.quote);
  } catch (error) {
    return guestWriteError(error);
  }
}
export async function readOrderPrice(orderId: string) {
  const row = await database()
    .prepare('SELECT price FROM event_order_prices WHERE order_id=?')
    .bind(orderId)
    .first<{ price: unknown }>();
  return row ? orderPriceSchema.parse(row.price) : undefined;
}
export async function submittedOrderQuote(
  eventId: string,
  id: string | undefined,
) {
  if (!id) return null;
  const row = await database()
    .prepare('SELECT price FROM event_order_quotes WHERE id=? AND event_id=?')
    .bind(id, eventId)
    .first<{ price: unknown }>();
  if (!row)
    throw new ApiError('Review the current ticket total before ordering.', 409);
  return orderPriceSchema.parse(row.price);
}
