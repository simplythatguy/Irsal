import { z } from 'zod';
import { ApiError, runtimeEnv } from './server';
import {
  requireStripe,
  stripeConfiguration,
  STRIPE_API_VERSION,
} from './stripe-connect';

export function paymentConfiguration() {
  const env = runtimeEnv() as ReturnType<typeof runtimeEnv> & {
    STRIPE_WEBHOOK_SECRET?: string;
    STRIPE_TICKETS_ENABLED?: string;
  };
  const stripe = stripeConfiguration();
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET ?? '';
  return {
    ...stripe,
    webhookSecret,
    enabled:
      stripe.configured &&
      /^whsec_\S{12,}$/.test(webhookSecret) &&
      env.STRIPE_TICKETS_ENABLED === 'true',
  };
}
export function requirePayments() {
  const config = paymentConfiguration();
  if (!config.enabled)
    throw new ApiError(
      'Paid tickets are not available yet. Contact the organizer.',
      503,
    );
  return config;
}
export class StripePaymentError extends ApiError {
  readonly definitive: boolean;
  constructor(definitive: boolean) {
    super(
      definitive
        ? 'Stripe could not start this operation. Check the organizer’s payment settings before trying again.'
        : 'Stripe has not confirmed this operation yet. Check its status before starting another attempt.',
      502,
    );
    this.definitive = definitive;
  }
}
export async function stripePaymentRequest(
  path: string,
  accountId: string,
  mode: string,
  body?: string,
  key?: string,
): Promise<unknown> {
  const config = requireStripe();
  if (
    config.mode !== mode ||
    !/^acct_[a-zA-Z0-9]+$/.test(accountId) ||
    !/^\/(checkout\/sessions|payment_intents|charges|refunds)(\/|\?|$)/.test(
      path,
    )
  )
    throw new ApiError(
      'The payment account or mode does not match this order.',
      409,
    );
  const response = await fetch('https://api.stripe.com/v1' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + config.key,
      'Stripe-Version': STRIPE_API_VERSION,
      'Stripe-Account': accountId,
      ...(body === undefined
        ? {}
        : { 'Content-Type': 'application/x-www-form-urlencoded' }),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  });
  // Never forward account credentials or treat a redirect as a safe rejection.
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new StripePaymentError(false);
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as {
      error?: { type?: string };
    } | null;
    throw new StripePaymentError(
      response.status === 400 && error?.error?.type === 'invalid_request_error',
    );
  }
  return response.json();
}
export const checkoutSessionSchema = z.object({
  id: z.string().regex(/^cs_(?:test_|live_)?[a-zA-Z0-9]+$/),
  livemode: z.boolean(),
  status: z.enum(['open', 'complete', 'expired']),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  amount_total: z.number().int().nonnegative(),
  currency: z.string(),
  client_reference_id: z.string(),
  metadata: z.object({ irsal_payment_id: z.string() }),
  payment_intent: z.union([z.string().regex(/^pi_[a-zA-Z0-9]+$/), z.null()]),
  url: z.string().nullable().optional(),
  expires_at: z.number().int(),
});
export type StripeCheckoutSession = z.infer<typeof checkoutSessionSchema>;
export const stripeChargeSchema = z.object({
  id: z.string().regex(/^ch_[a-zA-Z0-9]+$/),
  livemode: z.boolean(),
  paid: z.boolean(),
  amount: z.number().int().nonnegative(),
  amount_refunded: z.number().int().nonnegative(),
  currency: z.string(),
  payment_intent: z.string(),
  disputed: z.boolean(),
});
export const stripeIntentSchema = z.object({
  id: z.string(),
  livemode: z.boolean(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
  metadata: z.object({ irsal_payment_id: z.string() }),
  latest_charge: z.union([z.string().regex(/^ch_[a-zA-Z0-9]+$/), z.null()]),
});
export const stripeRefundSchema = z.object({
  id: z.string().regex(/^re_[a-zA-Z0-9]+$/),
  amount: z.number().int().positive(),
  currency: z.string(),
  payment_intent: z.string(),
  status: z.enum([
    'pending',
    'requires_action',
    'succeeded',
    'failed',
    'canceled',
  ]),
  metadata: z.object({ irsal_refund_id: z.string().optional() }).optional(),
});
export function safeCheckoutUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === 'checkout.stripe.com' &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export async function verifyStripeWebhook(
  raw: Uint8Array,
  signature: string | null,
) {
  const { webhookSecret, mode } = paymentConfiguration();
  if (!webhookSecret.startsWith('whsec_'))
    throw new ApiError('Payment webhooks are not configured.', 503);
  if (!signature || signature.length > 4096)
    throw new ApiError('Invalid payment signature.', 400);
  const parts = signature.split(',').map((p) => p.trim().split('='));
  const timestamps = parts.filter((p) => p[0] === 't');
  const timestamp = timestamps.length === 1 ? timestamps[0][1] : '';
  if (
    !/^\d+$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  )
    throw new ApiError('Expired payment signature.', 400);
  const prefix = new TextEncoder().encode(timestamp + '.');
  const bytes = new Uint8Array(prefix.length + raw.length);
  bytes.set(prefix);
  bytes.set(raw, prefix.length);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  let valid = false;
  for (const [, digest] of parts.filter((p) => p[0] === 'v1').slice(0, 8)) {
    if (!/^[a-f0-9]{64}$/i.test(digest)) continue;
    const expected = Uint8Array.from(digest.match(/../g)!, (n) =>
      parseInt(n, 16),
    );
    if (await crypto.subtle.verify('HMAC', key, expected, bytes)) valid = true;
  }
  if (!valid) throw new ApiError('Invalid payment signature.', 400);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new ApiError('Invalid payment event.', 400);
  }
  const event = z
    .object({
      id: z.string().regex(/^evt_[a-zA-Z0-9]+$/),
      type: z.string().max(100),
      account: z.string().regex(/^acct_[a-zA-Z0-9]+$/),
      livemode: z.boolean(),
      data: z.object({
        object: z.object({
          id: z.string().max(200),
          metadata: z.record(z.string(), z.string()).optional(),
          payment_intent: z.string().nullable().optional(),
        }),
      }),
    })
    .parse(parsed);
  if (event.livemode !== (mode === 'live'))
    throw new ApiError('This payment event belongs to a different mode.', 400);
  return event;
}
