import { z } from 'zod';
import { ApiError, database } from './server';
import { attributeOrderToPost } from './social-post-link-store';
import { requestUser } from './request-user';
import { prepareReceiptEmailStatements } from './event-communication-store';
import { readOrderPrice } from './event-discount-store';
import { hashEventValue } from './event-registration-store';
import { guestWriteError, ownedEvent } from './event-operations-store';
import { stripeAccount } from './stripe-connect';
import {
  checkoutSessionSchema,
  paymentConfiguration,
  requirePayments,
  safeCheckoutUrl,
  stripeChargeSchema,
  stripeIntentSchema,
  stripePaymentRequest,
  StripePaymentError,
  stripeRefundSchema,
  type StripeCheckoutSession,
} from './stripe-payments';
import type { OrderPayment, RefundRequest } from './event-money';
import type { OrderInput, Admission } from './event-orders';
import type { SavedAnswer } from './registration-answers';

type Row = Record<string, unknown>;
export type PaidOrderItem = {
  id: string;
  ticketId: string | null;
  ticketName: string;
  quantity: number;
  price: number;
  answers: SavedAnswer[];
  admissions: Admission[];
};
const iso = (value: unknown) =>
  value instanceof Date ? value.toISOString() : String(value);
async function payment(id: string) {
  const row = await database()
    .prepare('SELECT * FROM event_payments WHERE id=?')
    .bind(id)
    .first<Row>();
  if (!row) throw new ApiError('Payment not found.', 404);
  return row;
}
export async function eventPaymentAvailability(eventId: string) {
  const config = paymentConfiguration();
  if (!config.enabled) return { available: false, mode: config.mode };
  const row = await database()
    .prepare(
      "SELECT p.account_id FROM organizer_payment_accounts p JOIN campaigns c ON c.group_id=p.organization_id AND c.owner_id=p.owner_id WHERE c.id=? AND p.mode=? AND p.state='connected' AND p.charges_enabled AND p.payouts_enabled AND p.details_submitted",
    )
    .bind(eventId, config.mode)
    .first();
  return { available: !!row, mode: config.mode };
}
export async function readOrderPayment(
  orderId: string,
): Promise<OrderPayment | undefined> {
  const row = await database()
    .prepare(
      "SELECT p.*,d.items AS purchase_items,COALESCE((SELECT sum(f.amount) FROM event_payment_refunds f WHERE f.payment_id=p.id AND f.state IN ('pending','unknown')),0)::integer AS pending,COALESCE((SELECT f.state FROM event_payment_refunds f WHERE f.payment_id=p.id ORDER BY f.created_at DESC,f.id DESC LIMIT 1),'none') AS refund_state FROM event_payments p LEFT JOIN event_payment_payloads d ON d.payment_id=p.id WHERE p.order_id=?",
    )
    .bind(orderId)
    .first<Row>();
  if (!row) return undefined;
  const requests = (
    await database()
      .prepare(
        'SELECT q.*,f.state AS refund_state,f.amount AS refund_amount FROM event_refund_requests q LEFT JOIN event_payment_refunds f ON f.id=q.refund_id WHERE q.order_id=? ORDER BY q.created_at DESC,q.id DESC LIMIT 10',
      )
      .bind(orderId)
      .all<Row>()
  ).results;
  return {
    id: String(row.id),
    revision: Number(row.revision),
    state: row.state as OrderPayment['state'],
    mode: row.mode as OrderPayment['mode'],
    amount: Number(row.amount),
    pricing: await readOrderPrice(orderId),
    items: ((row.purchase_items ?? []) as PaidOrderItem[]).map((item) => ({
      name: item.ticketName,
      quantity: item.quantity,
      price: item.price,
    })),
    currency: row.currency as OrderPayment['currency'],
    refunded: Number(row.refunded),
    refundPending: Math.max(Number(row.pending), Number(row.provider_pending)),
    fulfilled: !!row.fulfilled,
    checkoutUrl: row.state === 'open' ? safeCheckoutUrl(row.session_url) : null,
    expiresAt: iso(row.expires_at),
    refundPolicy: row.refund_policy as OrderPayment['refundPolicy'],
    refundState: row.refund_state as OrderPayment['refundState'],
    attention: String(row.attention),
    requests: requests.map(
      (q): RefundRequest => ({
        id: String(q.id),
        revision: Number(q.revision),
        amount: Number(q.amount),
        reason: String(q.reason),
        policy: q.policy as RefundRequest['policy'],
        policyDeadline: q.policy_deadline ? iso(q.policy_deadline) : null,
        withinPolicy: q.within_policy === null ? null : !!q.within_policy,
        state: q.state as RefundRequest['state'],
        response: String(q.response),
        refundState: q.refund_state as RefundRequest['refundState'],
        refundAmount: q.refund_amount === null ? null : Number(q.refund_amount),
        createdAt: iso(q.created_at),
      }),
    ),
  };
}
export async function beginPaidOrder(
  registration: Row,
  value: OrderInput,
  requestHash: string,
  items: PaidOrderItem[],
) {
  const config = requirePayments();
  const account = await database()
    .prepare(
      "SELECT p.account_id FROM organizer_payment_accounts p JOIN campaigns c ON c.group_id=p.organization_id AND c.owner_id=p.owner_id WHERE c.id=? AND p.mode=? AND p.state='connected' AND p.charges_enabled AND p.payouts_enabled AND p.details_submitted",
    )
    .bind(registration.event_id, config.mode)
    .first<{ account_id: string }>();
  if (!account)
    throw new ApiError('The organizer cannot accept payments yet.', 409);
  const verified = await stripeAccount(account.account_id);
  if (
    !verified.charges_enabled ||
    !verified.payouts_enabled ||
    !verified.details_submitted
  )
    throw new ApiError(
      'The organizer’s Stripe account needs attention before accepting payments.',
      409,
    );
  try {
    const db = database(),
      orderId = crypto.randomUUID();
    const statement = db
      .prepare(
        value.quoteId
          ? 'SELECT irsal_prepare_quoted_order(?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?,?,?,?,?,?,?) AS id'
          : 'SELECT irsal_prepare_paid_order(?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?,?,?,?) AS id',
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
        account.account_id,
        config.mode,
        value.acceptedTotal ?? null,
        value.acceptedCurrency ?? null,
        ...(value.quoteId
          ? [value.quoteId, value.discountCode ?? '', value.accessCode]
          : []),
      );
    const emails = await prepareReceiptEmailStatements({
      source: 'order',
      sourceId: orderId,
      eventId: String(registration.event_id),
      ownerId: String(registration.owner_id),
      manageToken: value.manageToken,
      requestId: value.requestId,
      requestHash,
      snapshot: registration.snapshot,
      slug: String(registration.slug),
      email: value.email,
      enqueue: false,
    });
    const saved = await db.batch([
      statement,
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
      ...emails,
    ]);
    const result = z.object({ id: z.uuid() }).parse(saved[0]?.results[0]);
    await resumeOrderPayment(result.id);
    return result.id;
  } catch (error) {
    return guestWriteError(error);
  }
}
function matchSession(row: Row, session: StripeCheckoutSession) {
  if (
    (row.session_id && row.session_id !== session.id) ||
    session.livemode !== (row.mode === 'live') ||
    session.amount_total !== Number(row.amount) ||
    session.currency !== row.currency ||
    session.client_reference_id !== row.id ||
    session.metadata.irsal_payment_id !== row.id ||
    session.expires_at !== Math.floor(Date.parse(iso(row.expires_at)) / 1000)
  )
    throw new ApiError(
      'Stripe returned a payment that does not match this order.',
      502,
    );
}
async function attention(id: string, message: string) {
  await database()
    .prepare(
      'UPDATE event_payments SET attention=?,checked_at=now(),updated_at=now() WHERE id=?',
    )
    .bind(message, id)
    .run();
}
export async function resumeOrderPayment(orderId: string) {
  const row = await database()
    .prepare('SELECT * FROM event_payments WHERE order_id=?')
    .bind(orderId)
    .first<Row>();
  if (!row) return;
  if (row.session_id) return reconcilePayment(String(row.id));
  if (row.state !== 'creating') return;
  const config = requirePayments();
  if (config.mode !== row.mode)
    throw new ApiError(
      'This checkout belongs to a different payment mode.',
      409,
    );
  const saved = await database()
    .prepare(
      'SELECT d.*,o.email,r.slug FROM event_payment_payloads d JOIN event_orders o ON o.id=d.order_id JOIN event_registrations r ON r.event_id=o.event_id WHERE d.payment_id=?',
    )
    .bind(row.id)
    .first<Row>();
  if (!saved) throw new ApiError('Checkout is no longer available.', 409);
  let body = typeof saved.checkout_body === 'string' ? saved.checkout_body : '';
  if (!body) {
    const form = new URLSearchParams({
      mode: 'payment',
      'payment_method_types[0]': 'card',
      customer_email: String(saved.email),
      client_reference_id: String(row.id),
      'adaptive_pricing[enabled]': 'false',
      'automatic_tax[enabled]': 'false',
      allow_promotion_codes: 'false',
      'metadata[irsal_payment_id]': String(row.id),
      'payment_intent_data[metadata][irsal_payment_id]': String(row.id),
      expires_at: String(Math.floor(Date.parse(iso(row.expires_at)) / 1000)),
      success_url:
        config.origin + '/e/' + String(saved.slug) + '?payment_return=1',
      cancel_url:
        config.origin + '/e/' + String(saved.slug) + '?payment_return=1',
    });
    const orderPrice = await readOrderPrice(orderId);
    const checkoutItems =
      orderPrice && orderPrice.discount > 0
        ? [
            {
              ticketName: 'Ticket order · ' + orderPrice.label,
              price: orderPrice.total,
              quantity: 1,
            },
          ]
        : (saved.items as PaidOrderItem[]);
    checkoutItems.forEach((item, i) => {
      form.set(`line_items[${i}][price_data][currency]`, String(row.currency));
      form.set(`line_items[${i}][price_data][unit_amount]`, String(item.price));
      form.set(
        `line_items[${i}][price_data][product_data][name]`,
        (String(saved.title) + ' · ' + item.ticketName).slice(0, 250),
      );
      form.set(`line_items[${i}][quantity]`, String(item.quantity));
    });
    const persisted = await database()
      .prepare(
        'UPDATE event_payment_payloads SET checkout_body=COALESCE(checkout_body,?) WHERE payment_id=? RETURNING checkout_body',
      )
      .bind(form.toString(), row.id)
      .first<{ checkout_body: string }>();
    body = persisted!.checkout_body;
  }
  const sent = await database()
    .prepare(
      "UPDATE event_payments SET first_sent_at=COALESCE(first_sent_at,now()) WHERE id=? AND state='creating' RETURNING first_sent_at",
    )
    .bind(row.id)
    .first<Row>();
  if (!sent) return;
  if (Date.now() - Date.parse(iso(sent.first_sent_at)) >= 23 * 3600000) {
    await attention(
      String(row.id),
      'Checkout creation is unconfirmed. The organizer must reconcile this attempt in Stripe before releasing the reserved tickets.',
    );
    throw new ApiError(
      'This checkout needs organizer review. Do not start a replacement payment.',
      409,
    );
  }
  try {
    const session = checkoutSessionSchema.parse(
      await stripePaymentRequest(
        '/checkout/sessions',
        String(row.account_id),
        String(row.mode),
        body,
        'irsal:checkout:' + String(row.id),
      ),
    );
    matchSession(row, session);
    const url = safeCheckoutUrl(session.url);
    if (session.status === 'open' && !url)
      throw new ApiError(
        'Stripe did not return a valid checkout address.',
        502,
      );
    const result = await database()
      .prepare(
        "UPDATE event_payments SET session_id=?,session_url=?,state=CASE WHEN state='creating' THEN 'open' ELSE state END,attention='',updated_at=now(),revision=revision+1 WHERE id=? AND (session_id IS NULL OR session_id=?) RETURNING id",
      )
      .bind(session.id, url, row.id, session.id)
      .first();
    if (!result)
      throw new ApiError(
        'Payment identity changed. Contact the organizer.',
        409,
      );
    if (session.status !== 'open') await reconcilePayment(String(row.id));
  } catch (error) {
    if (error instanceof StripePaymentError && error.definitive)
      await database()
        .prepare("SELECT irsal_apply_payment(?,?,NULL,'failed',NULL,NULL,0,0)")
        .bind(row.id, row.revision)
        .run();
    await attention(
      String(row.id),
      error instanceof StripePaymentError && error.definitive
        ? 'Checkout could not be created. No payment was collected.'
        : 'Checkout creation is unconfirmed. Retry this same order to check its original payment attempt.',
    );
    throw error;
  }
}
export async function reconcilePayment(id: string) {
  const row = await payment(id);
  if (typeof row.session_id !== 'string') return;
  try {
    const session = checkoutSessionSchema.parse(
      await stripePaymentRequest(
        '/checkout/sessions/' + encodeURIComponent(String(row.session_id)),
        String(row.account_id),
        String(row.mode),
      ),
    );
    matchSession(row, session);
    let state: string =
      session.status === 'expired'
        ? 'expired'
        : session.status === 'complete'
          ? 'processing'
          : 'open';
    let chargeId: string | null = null,
      refunded = Number(row.refunded),
      providerPending = Number(row.provider_pending),
      disputed = false;
    const refundReceipts: z.infer<typeof stripeRefundSchema>[] = [];
    if (session.payment_status === 'paid') {
      if (!session.payment_intent)
        throw new ApiError('Payment confirmation is incomplete.', 502);
      const intent = stripeIntentSchema.parse(
        await stripePaymentRequest(
          '/payment_intents/' + encodeURIComponent(session.payment_intent),
          String(row.account_id),
          String(row.mode),
        ),
      );
      if (
        intent.id !== session.payment_intent ||
        intent.livemode !== (row.mode === 'live') ||
        intent.amount !== Number(row.amount) ||
        intent.currency !== row.currency ||
        intent.metadata.irsal_payment_id !== row.id ||
        intent.status !== 'succeeded' ||
        !intent.latest_charge
      )
        throw new ApiError(
          'Payment confirmation does not match this order.',
          502,
        );
      const charge = stripeChargeSchema.parse(
        await stripePaymentRequest(
          '/charges/' + encodeURIComponent(intent.latest_charge),
          String(row.account_id),
          String(row.mode),
        ),
      );
      if (
        charge.id !== intent.latest_charge ||
        charge.payment_intent !== intent.id ||
        !charge.paid ||
        charge.amount !== Number(row.amount) ||
        charge.currency !== row.currency ||
        charge.livemode !== (row.mode === 'live')
      )
        throw new ApiError(
          'The payment receipt does not match this order.',
          502,
        );
      state = 'paid';
      chargeId = charge.id;
      // A charge's aggregate alone does not establish refund settlement.
      // Reconcile individual statuses, including refunds made in Stripe Dashboard.
      let after = '';
      refunded = 0;
      providerPending = 0;
      for (let page = 0; page < 10; page++) {
        const params = new URLSearchParams({
          payment_intent: intent.id,
          limit: '100',
          ...(after ? { starting_after: after } : {}),
        });
        const list = z
          .object({
            has_more: z.boolean(),
            data: z.array(stripeRefundSchema).max(100),
          })
          .parse(
            await stripePaymentRequest(
              '/refunds?' + params,
              String(row.account_id),
              String(row.mode),
            ),
          );
        for (const refund of list.data) {
          if (
            refund.payment_intent !== intent.id ||
            refund.currency !== row.currency ||
            refundReceipts.some((r) => r.id === refund.id)
          )
            throw new ApiError(
              'Refund reconciliation returned an inconsistent receipt.',
              502,
            );
          refundReceipts.push(refund);
          if (refund.status === 'succeeded') refunded += refund.amount;
          if (['pending', 'requires_action'].includes(refund.status))
            providerPending += refund.amount;
        }
        if (!list.has_more) break;
        if (!list.data.length || page === 9)
          throw new ApiError(
            'Refund reconciliation needs another review before changing this order.',
            502,
          );
        after = list.data.at(-1)!.id;
      }
      if (refunded + providerPending > Number(row.amount))
        throw new ApiError(
          'Refund totals do not match the original payment.',
          502,
        );
      disputed = charge.disputed;
    }
    const applied = await database()
      .prepare('SELECT irsal_apply_payment(?,?,?,?,?,?,?,?) AS applied')
      .bind(
        id,
        row.revision,
        session.id,
        state,
        session.payment_intent,
        chargeId,
        refunded,
        providerPending,
      )
      .first<{ applied: boolean }>();
    if (!applied?.applied) return; // A newer verified state or operation won the race.
    for (const receipt of refundReceipts) {
      if (!receipt.metadata?.irsal_refund_id) continue;
      const refund = await database()
        .prepare(
          'SELECT * FROM event_payment_refunds WHERE id=? AND payment_id=?',
        )
        .bind(receipt.metadata.irsal_refund_id, id)
        .first<Row>();
      if (refund) await applyRefundReceipt(await payment(id), refund, receipt);
    }
    if (disputed)
      await attention(
        id,
        'This payment is disputed. Review it in the organizer’s Stripe Dashboard.',
      );
    const refunds = (
      await database()
        .prepare(
          "SELECT * FROM event_payment_refunds WHERE payment_id=? AND state IN ('pending','unknown') ORDER BY created_at LIMIT 5",
        )
        .bind(id)
        .all<Row>()
    ).results;
    let submitted = false;
    for (const refund of refunds) {
      const current = await payment(id);
      if (refund.stripe_id) await reconcileRefund(current, refund);
      else {
        await submitRefund(current, refund);
        submitted = true;
      }
    }
    if (submitted) await reconcilePayment(id);
  } catch (error) {
    await attention(
      id,
      'The latest payment status could not be verified. Existing tickets and reservations have been kept.',
    );
    throw error;
  }
}
async function reconcileRefund(row: Row, refund: Row) {
  const result = stripeRefundSchema.parse(
    await stripePaymentRequest(
      '/refunds/' + encodeURIComponent(String(refund.stripe_id)),
      String(row.account_id),
      String(row.mode),
    ),
  );
  await applyRefundReceipt(row, refund, result);
}
async function applyRefundReceipt(
  row: Row,
  refund: Row,
  result: z.infer<typeof stripeRefundSchema>,
) {
  if (
    (refund.stripe_id && refund.stripe_id !== result.id) ||
    result.amount !== Number(refund.amount) ||
    result.currency !== row.currency ||
    result.payment_intent !== row.intent_id ||
    result.metadata?.irsal_refund_id !== refund.id
  )
    throw new ApiError(
      'The refund receipt does not match this operation.',
      502,
    );
  const state =
    result.status === 'succeeded'
      ? 'succeeded'
      : ['failed', 'canceled'].includes(result.status)
        ? 'failed'
        : 'pending';
  await database()
    .prepare('SELECT irsal_apply_refund(?,?,?)')
    .bind(refund.id, result.id, state)
    .run();
}
export const paymentActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('refresh') }),
  z.object({
    action: z.literal('decline_request'),
    attendeeRequestId: z.uuid(),
    requestRevision: z.number().int().positive(),
    response: z.string().trim().min(5).max(1500),
  }),
  z.object({
    action: z.literal('refund'),
    requestId: z.uuid(),
    revision: z.number().int().positive(),
    amount: z.number().int().positive().max(999999999),
    cancelTickets: z.boolean(),
    reason: z.enum(['requested_by_customer', 'duplicate', 'fraudulent']),
    attendeeRequest: z
      .object({
        id: z.uuid(),
        revision: z.number().int().positive(),
        response: z.string().trim().max(1500),
      })
      .optional(),
  }),
]);
export async function manageOwnedPayment(
  eventId: string,
  orderId: string,
  input: unknown,
) {
  const value = paymentActionSchema.parse(input),
    event = await ownedEvent(eventId);
  const row = await database()
    .prepare(
      'SELECT * FROM event_payments WHERE event_id=? AND order_id=? AND owner_id=?',
    )
    .bind(eventId, orderId, requestUser().id)
    .first<Row>();
  if (!row) throw new ApiError('Payment not found.', 404);
  if (value.action === 'refresh') {
    await resumeOrderPayment(orderId);
    return readOrderPayment(orderId);
  }
  if (value.action === 'decline_request') {
    try {
      await database()
        .prepare('SELECT irsal_decline_refund_request(?,?,?,?,?)')
        .bind(
          row.id,
          requestUser().id,
          value.attendeeRequestId,
          value.requestRevision,
          value.response,
        )
        .run();
      return readOrderPayment(orderId);
    } catch (error) {
      return guestWriteError(error);
    }
  }
  if (value.cancelTickets && event.archived)
    throw new ApiError(
      'Restore the event before cancelling its tickets. A refund without cancellation is still available.',
      409,
    );
  // Verify the charge before reserving a new refund amount; a changed balance
  // invalidates the reviewed revision. Replays retain their original identity.
  await reconcilePayment(String(row.id));
  const digest = await hashEventValue(JSON.stringify(value));
  try {
    const args: unknown[] = [
      row.id,
      requestUser().id,
      value.revision,
      value.requestId,
      digest,
      value.amount,
      value.cancelTickets,
      value.reason,
    ];
    if (value.attendeeRequest)
      args.push(
        value.attendeeRequest.id,
        value.attendeeRequest.revision,
        value.attendeeRequest.response,
      );
    await database()
      .prepare(
        value.attendeeRequest
          ? 'SELECT irsal_prepare_requested_refund(?,?,?,?,?,?,?,?,?,?,?)'
          : 'SELECT irsal_prepare_refund(?,?,?,?,?,?,?,?)',
      )
      .bind(...args)
      .run();
    const refund = (await database()
      .prepare(
        'SELECT * FROM event_payment_refunds WHERE id=? AND payment_id=?',
      )
      .bind(value.requestId, row.id)
      .first<Row>())!;
    if (refund.state === 'succeeded' || refund.state === 'failed')
      return readOrderPayment(orderId);
    if (refund.stripe_id)
      await reconcileRefund(await payment(String(row.id)), refund);
    else await submitRefund(await payment(String(row.id)), refund);
    await reconcilePayment(String(row.id));
    return readOrderPayment(orderId);
  } catch (error) {
    return guestWriteError(error);
  }
}
async function submitRefund(row: Row, refund: Row) {
  const saved = await database()
    .prepare(
      'UPDATE event_payment_refunds SET first_sent_at=COALESCE(first_sent_at,now()) WHERE id=? RETURNING first_sent_at',
    )
    .bind(refund.id)
    .first<Row>();
  if (Date.now() - Date.parse(iso(saved!.first_sent_at)) >= 23 * 3600000) {
    await database()
      .prepare("UPDATE event_payment_refunds SET state='unknown' WHERE id=?")
      .bind(refund.id)
      .run();
    throw new ApiError(
      'This refund needs reconciliation in Stripe before another request can be made.',
      409,
    );
  }
  const body = new URLSearchParams({
    payment_intent: String(row.intent_id),
    amount: String(refund.amount),
    reason: String(refund.reason),
    'metadata[irsal_refund_id]': String(refund.id),
  }).toString();
  try {
    const result = stripeRefundSchema.parse(
      await stripePaymentRequest(
        '/refunds',
        String(row.account_id),
        String(row.mode),
        body,
        'irsal:refund:' + String(refund.id),
      ),
    );
    await applyRefundReceipt(row, refund, result);
  } catch (error) {
    if (error instanceof StripePaymentError && error.definitive)
      await database()
        .prepare("SELECT irsal_apply_refund(?,NULL,'failed')")
        .bind(refund.id)
        .run();
    else
      await database()
        .prepare(
          "UPDATE event_payment_refunds SET state='unknown',updated_at=now() WHERE id=? AND state='pending'",
        )
        .bind(refund.id)
        .run();
    throw error;
  }
}
export async function processPaymentWebhook(event: {
  id: string;
  type: string;
  account: string;
  livemode: boolean;
  data: {
    object: {
      id: string;
      payment_intent?: string | null;
      metadata?: Record<string, string>;
    };
  };
}) {
  const supported = [
    'checkout.session.completed',
    'checkout.session.expired',
    'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed',
    'charge.refunded',
    'charge.dispute.created',
    'charge.dispute.closed',
    'refund.created',
    'refund.updated',
    'refund.failed',
  ];
  if (!supported.includes(event.type)) return;
  const object = event.data.object,
    config = paymentConfiguration();
  const id = object.metadata?.irsal_payment_id;
  const row = await database()
    .prepare(
      'SELECT * FROM event_payments WHERE account_id=? AND mode=? AND (id=? OR session_id=? OR charge_id=? OR intent_id=?)',
    )
    .bind(
      event.account,
      config.mode,
      id ?? '',
      object.id,
      object.id,
      object.payment_intent ?? '',
    )
    .first<Row>();
  if (!row) return; // Other direct charges in the organizer account are unrelated.
  await database()
    .prepare(
      'INSERT INTO event_payment_webhooks(id,account_id,mode,kind,object_id) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
    )
    .bind(event.id, event.account, config.mode, event.type, object.id)
    .run();
  const receipt = await database()
    .prepare('SELECT * FROM event_payment_webhooks WHERE id=?')
    .bind(event.id)
    .first<Row>();
  if (
    receipt?.account_id !== event.account ||
    receipt.mode !== config.mode ||
    receipt.kind !== event.type ||
    receipt.object_id !== object.id
  )
    throw new ApiError('Payment event identity changed.', 400);
  if (receipt.processed_at) return;
  if (!row.session_id && event.type.startsWith('checkout.session.')) {
    const session = checkoutSessionSchema.parse(
      await stripePaymentRequest(
        '/checkout/sessions/' + encodeURIComponent(object.id),
        String(row.account_id),
        String(row.mode),
      ),
    );
    matchSession(row, session);
    await database()
      .prepare(
        'UPDATE event_payments SET session_id=COALESCE(session_id,?) WHERE id=? AND (session_id IS NULL OR session_id=?)',
      )
      .bind(session.id, row.id, session.id)
      .run();
  }
  await reconcilePayment(String(row.id));
  const refundId = object.metadata?.irsal_refund_id;
  if (event.type.startsWith('refund.') && refundId) {
    const refund = await database()
      .prepare(
        'SELECT * FROM event_payment_refunds WHERE id=? AND payment_id=?',
      )
      .bind(refundId, row.id)
      .first<Row>();
    if (refund) {
      const result = stripeRefundSchema.parse(
        await stripePaymentRequest(
          '/refunds/' + encodeURIComponent(object.id),
          String(row.account_id),
          String(row.mode),
        ),
      );
      await applyRefundReceipt(await payment(String(row.id)), refund, result);
    }
  }
  await database()
    .prepare('UPDATE event_payment_webhooks SET processed_at=now() WHERE id=?')
    .bind(event.id)
    .run();
}
export async function maintainEventPayments() {
  if (!paymentConfiguration().configured) return;
  const rows = (
    await database()
      .prepare(
        "SELECT p.id,p.order_id,p.state,p.session_id FROM event_payments p WHERE state IN ('creating','open','processing','paid') AND (checked_at IS NULL OR checked_at<now()-CASE WHEN state='paid' AND NOT EXISTS(SELECT 1 FROM event_payment_refunds f WHERE f.payment_id=p.id AND f.state IN ('pending','unknown')) THEN interval '1 day' ELSE interval '5 minutes' END) ORDER BY CASE WHEN state='paid' AND NOT EXISTS(SELECT 1 FROM event_payment_refunds f WHERE f.payment_id=p.id AND f.state IN ('pending','unknown')) THEN 1 ELSE 0 END,checked_at NULLS FIRST,created_at LIMIT 5",
      )
      .all<Row>()
  ).results;
  for (const row of rows) {
    try {
      if (row.session_id) await reconcilePayment(String(row.id));
      else if (typeof row.order_id === 'string')
        await resumeOrderPayment(row.order_id);
    } catch {
      await database()
        .prepare('UPDATE event_payments SET checked_at=now() WHERE id=?')
        .bind(row.id)
        .run();
    }
  }
}
