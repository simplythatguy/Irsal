import { z } from 'zod';
import { database, ApiError } from './server';
import { requestUser } from './request-user';
import { ownedEvent } from './event-operations-store';
import type { FinanceReport } from './event-finance';
import { decodeKeysetCursor, encodeKeysetCursor } from './keyset-cursor';
import { reportZone } from './event-dates';

export async function readEventFinance(
  eventId: string,
  input: unknown = {},
): Promise<FinanceReport> {
  const event = await ownedEvent(eventId);
  const query = z
    .object({
      scope: z.enum(['event', 'organization', 'workspace']).default('event'),
      mode: z.enum(['live', 'test']).default('live'),
      from: z.union([z.iso.date(), z.literal('')]).default(''),
      to: z.union([z.iso.date(), z.literal('')]).default(''),
      page: z.coerce.number().int().min(1).max(100000).default(1),
      after: z.string().max(240).default(''),
      format: z.enum(['json', 'csv']).default('json'),
    })
    .parse(input);
  if (query.from && query.to && query.from > query.to)
    throw new ApiError('The end date must follow the start date.');
  const zone = reportZone(event.lifecycle?.timeZone);
  const where = ['p.owner_id=?', 'p.mode=?'],
    values: unknown[] = [requestUser().id, query.mode];
  if (query.scope === 'event') {
    where.push('p.event_id=?');
    values.push(eventId);
  }
  if (query.scope === 'organization') {
    where.push('p.organization_id=?');
    values.push(event.campaignId);
  }
  if (query.from) {
    where.push('p.created_at>=(?::date::timestamp AT TIME ZONE ?)');
    values.push(query.from, zone);
  }
  if (query.to) {
    where.push("p.created_at<((?::date+interval '1 day') AT TIME ZONE ?)");
    values.push(query.to, zone);
  }
  const after =
    query.after && query.format !== 'csv'
      ? decodeKeysetCursor(query.after, 'Invalid payment page.')
      : null;
  const limit = query.format === 'csv' ? 10001 : 51,
    offset = query.format === 'csv' || after ? 0 : (query.page - 1) * 50;
  // One SQL statement keeps totals and rows on the same database snapshot.
  const data = await database()
    .prepare(`WITH filtered AS (
    SELECT p.*,COALESCE(c.name,'Deleted event') AS event_name,o.name AS buyer,
      GREATEST(p.provider_pending,COALESCE((SELECT sum(f.amount) FROM event_payment_refunds f WHERE f.payment_id=p.id AND f.state IN ('pending','unknown')),0)) AS pending_refund
    FROM event_payments p LEFT JOIN campaigns c ON c.id=p.event_id AND c.owner_id=p.owner_id
      LEFT JOIN event_orders o ON o.id=p.order_id AND o.owner_id=p.owner_id
    WHERE ${where.join(' AND ')}
  ), totals AS (
    SELECT currency,count(*) AS orders,count(*) FILTER(WHERE state='paid') AS "paidOrders",
      COALESCE(sum(amount) FILTER(WHERE state='paid'),0) AS collected,
      COALESCE(sum(refunded),0) AS refunded,COALESCE(sum(pending_refund),0) AS "pendingRefund",
      count(*) FILTER(WHERE state IN ('creating','open','processing')) AS "awaitingPayment",
      COALESCE(sum(amount) FILTER(WHERE state IN ('creating','open','processing')),0) AS "awaitingAmount"
    FROM filtered GROUP BY currency
  ), entries AS (
    SELECT id,event_id AS "eventId",event_name AS "eventName",order_id AS "orderId",buyer,
      created_at AS "createdAt",created_at::text AS "cursorTime",checked_at AS "checkedAt",currency,mode,state,amount,refunded,pending_refund AS "pendingRefund",attention
    FROM filtered WHERE ?::timestamptz IS NULL OR (created_at,id)<(?::timestamptz,?)
    ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?
  ) SELECT COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY currency) FROM totals t),'[]'::jsonb) AS summary,
      COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY "createdAt" DESC,id DESC) FROM entries e),'[]'::jsonb) AS rows,
      (SELECT count(*) FROM filtered) AS total,now() AS "generatedAt"`)
    .bind(
      ...values,
      after?.at ?? null,
      after?.at ?? null,
      after?.id ?? null,
      limit,
      offset,
    )
    .first<FinanceReport>();
  if (!data) throw new ApiError('The payment report could not be read.', 500);
  if (query.format === 'csv' && Number(data.total) > 10000)
    throw new ApiError(
      'Choose a narrower date range to export up to 10,000 payments.',
      409,
    );
  for (const row of data.summary)
    for (const value of Object.values(row))
      if (typeof value === 'number' && !Number.isSafeInteger(value))
        throw new ApiError(
          'A report total exceeds the supported numeric range.',
          409,
        );
  return {
    ...data,
    total: Number(data.total),
    page: query.page,
    hasMore: query.format !== 'csv' && data.rows.length > 50,
    nextCursor:
      query.format !== 'csv' && data.rows.length > 50
        ? encodeKeysetCursor(
            (data.rows[49] as { cursorTime?: string }).cursorTime,
            data.rows[49].id,
          )
        : null,
    rows: (query.format === 'csv' ? data.rows : data.rows.slice(0, 50)).map(
      ({ cursorTime: _, ...row }: FinanceReport['rows'][number] & { cursorTime?: string }) => ({
        ...row,
        createdAt: new Date(row.createdAt).toISOString(),
        checkedAt: row.checkedAt ? new Date(row.checkedAt).toISOString() : null,
      }),
    ),
    timeZone: zone,
    generatedAt: new Date(data.generatedAt).toISOString(),
  };
}
