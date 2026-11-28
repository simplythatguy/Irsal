import { runtimeEnv, ApiError } from './server';
import { z } from 'zod';

// Pin the public contract independently of the dashboard default.
export const STRIPE_API_VERSION = '2026-09-30.endive';
type StripeEnvironment = {
  STRIPE_SECRET_KEY?: string;
  STRIPE_CONNECT_CLIENT_ID?: string;
  STRIPE_PUBLIC_BASE_URL?: string;
  STRIPE_MODE?: 'test' | 'live';
};
export function stripeConfiguration() {
  const env = runtimeEnv() as ReturnType<typeof runtimeEnv> & StripeEnvironment;
  const mode: 'test' | 'live' = env.STRIPE_MODE === 'live' ? 'live' : 'test';
  let origin = '';
  try {
    const url = new URL(env.STRIPE_PUBLIC_BASE_URL ?? '');
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw Error();
    if (
      url.protocol !== 'https:' &&
      !(
        mode === 'test' &&
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )
    )
      throw Error();
    origin = url.origin;
  } catch {
    /* An invalid or missing base URL leaves payment setup unavailable. */
  }
  const key = env.STRIPE_SECRET_KEY ?? '',
    clientId = env.STRIPE_CONNECT_CLIENT_ID ?? '';
  const configured =
    key.startsWith('sk_' + mode + '_') &&
    key.length > 15 &&
    /^ca_[a-zA-Z0-9]+$/.test(clientId) &&
    !!origin;
  return { key, clientId, mode, origin, configured };
}
export function requireStripe() {
  const config = stripeConfiguration();
  if (!config.configured)
    throw new ApiError(
      'Payment setup is not available yet. Irsal’s Stripe configuration needs to be completed.',
      503,
    );
  return config;
}
export async function stripeAccount(accountId: string) {
  if (!/^acct_[a-zA-Z0-9]+$/.test(accountId))
    throw new ApiError('Invalid connected account.');
  const config = requireStripe();
  const response = await fetch(
    'https://api.stripe.com/v1/accounts/' + encodeURIComponent(accountId),
    {
      headers: {
        Authorization: 'Bearer ' + config.key,
        'Stripe-Version': STRIPE_API_VERSION,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    },
  );
  if (response.status >= 300 && response.status < 400)
    await response.body?.cancel();
  if (!response.ok)
    throw new ApiError(
      response.status === 403 || response.status === 404
        ? 'Stripe could not verify this connection. Reconnect the same organizer account.'
        : 'Stripe account verification is temporarily unavailable. Try again.',
      response.status === 403 || response.status === 404 ? 409 : 502,
    );
  const account = z
    .object({
      id: z.string(),
      type: z.string(),
      charges_enabled: z.boolean(),
      payouts_enabled: z.boolean(),
      details_submitted: z.boolean(),
      country: z.string().optional(),
      default_currency: z.string().optional(),
      business_profile: z.object({ name: z.string().nullable() }).nullish(),
      settings: z
        .object({
          dashboard: z
            .object({ display_name: z.string().nullable().optional() })
            .optional(),
        })
        .optional(),
    })
    .parse(await response.json());
  if (account.id !== accountId || account.type !== 'standard')
    throw new ApiError(
      'Connect the organizer’s own Stripe account with full Dashboard access.',
      409,
    );
  return account;
}
export async function exchangeStripeCode(code: string) {
  const config = requireStripe();
  const response = await fetch('https://connect.stripe.com/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + config.key,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
    }).toString(),
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  });
  if (response.status >= 300 && response.status < 400)
    await response.body?.cancel();
  if (!response.ok)
    throw new ApiError(
      'Stripe could not finish the connection. Return to Irsal and start the connection again.',
      409,
    );
  // OAuth access/refresh tokens deliberately never enter storage or responses.
  const value = z
    .object({
      stripe_user_id: z.string().regex(/^acct_[a-zA-Z0-9]+$/),
      livemode: z.boolean(),
      scope: z.literal('read_write'),
    })
    .parse(await response.json());
  if (value.livemode !== (config.mode === 'live'))
    throw new ApiError(
      'Stripe returned a different payment mode. Reconnect in the configured mode.',
      409,
    );
  return value.stripe_user_id;
}
