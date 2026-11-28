import { database, ApiError } from './server';
import { requestUser } from './request-user';
import { hashEventValue } from './event-registration-store';
import {
  exchangeStripeCode,
  requireStripe,
  stripeAccount,
  stripeConfiguration,
} from './stripe-connect';
import type { OrganizerPayments } from './organizer-payments';
import { paymentConfiguration } from './stripe-payments';
type Row = Record<string, unknown>;
type PaymentRow = Row & {
  mode: 'test' | 'live';
  revision: number;
  account_id: string | null;
  label: string;
  state: OrganizerPayments['state'];
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  country: string;
  currency: string;
  checked_at: string | Date | null;
};
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
const COOKIE = 'irsal-stripe-connect';
export function stripeConnectCookie(value: string, request: Request) {
  return `${COOKIE}=${value}; Path=/api/payments/stripe/callback; HttpOnly; SameSite=Lax; Max-Age=${value ? 600 : 0}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
}
function cookie(request: Request) {
  return (
    (request.headers.get('cookie') ?? '')
      .split(';')
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(COOKIE + '='))
      ?.slice(COOKIE.length + 1) ?? ''
  );
}
async function ownedOrganization(id: string, active = false) {
  const row = await database()
    .prepare(
      'SELECT name,archived FROM campaign_groups WHERE id=? AND owner_id=?',
    )
    .bind(id, requestUser().id)
    .first<Row>();
  if (!row) throw new ApiError('Organization not found.', 404);
  if (active && row.archived)
    throw new ApiError(
      'Restore the organization before changing its payment connection.',
      409,
    );
  return row;
}
export async function readOrganizerPayments(
  id: string,
): Promise<OrganizerPayments> {
  await ownedOrganization(id);
  const row = await database()
    .prepare(
      'SELECT * FROM organizer_payment_accounts WHERE organization_id=? AND owner_id=?',
    )
    .bind(id, requestUser().id)
    .first<PaymentRow>();
  const config = stripeConfiguration();
  return {
    organizationId: id,
    configured: config.configured,
    checkoutEnabled:
      paymentConfiguration().enabled &&
      row?.state === 'connected' &&
      row.mode === config.mode &&
      !!row.charges_enabled &&
      !!row.payouts_enabled &&
      !!row.details_submitted,
    mode:
      row?.mode === 'live'
        ? 'live'
        : row?.mode === 'test'
          ? 'test'
          : config.mode,
    revision: Number(row?.revision ?? 0),
    accountId: typeof row?.account_id === 'string' ? row.account_id : null,
    label: row?.label ?? '',
    state: (row?.state ?? 'unconnected') as OrganizerPayments['state'],
    chargesEnabled: !!row?.charges_enabled && row.mode === config.mode,
    payoutsEnabled: !!row?.payouts_enabled && row.mode === config.mode,
    detailsSubmitted: !!row?.details_submitted,
    country: row?.country ?? '',
    currency: row?.currency ?? '',
    checkedAt: row?.checked_at ? new Date(row.checked_at).toISOString() : null,
  };
}
export async function beginOrganizerConnect(id: string, request: Request) {
  await ownedOrganization(id, true);
  const config = requireStripe(),
    user = requestUser();
  await database()
    .prepare(
      'INSERT INTO organizer_payment_accounts(organization_id,owner_id,mode) VALUES(?,?,?) ON CONFLICT(organization_id) DO NOTHING',
    )
    .bind(id, user.id, config.mode)
    .run();
  const current = await readOrganizerPayments(id);
  if (current.mode !== config.mode)
    throw new ApiError(
      'This organization is connected in another payment mode. Keep test and live organizations separate.',
      409,
    );
  const state = nonce(),
    browserNonce = nonce();
  await database()
    .prepare(
      'DELETE FROM organizer_payment_oauth WHERE owner_id=? AND expires_at<now()',
    )
    .bind(user.id)
    .run();
  await database()
    .prepare(
      "INSERT INTO organizer_payment_oauth(state_hash,organization_id,owner_id,workos_id,email,nonce_hash,mode,expected_revision,expires_at) VALUES(?,?,?,?,?,?,?,?,now()+interval '10 minutes')",
    )
    .bind(
      await hashEventValue(state),
      id,
      user.id,
      user.workosId,
      user.email,
      await hashEventValue(browserNonce),
      config.mode,
      current.revision,
    )
    .run();
  const url = new URL('https://connect.stripe.com/oauth/authorize');
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    scope: 'read_write',
    state,
    redirect_uri: config.origin + '/api/payments/stripe/callback',
  }).toString();
  return { url: url.href, cookie: stripeConnectCookie(browserNonce, request) };
}
async function saveAccount(id: string, accountId: string, revision: number) {
  const account = await stripeAccount(accountId),
    config = requireStripe();
  const other = await database()
    .prepare(
      'SELECT 1 FROM organizer_payment_accounts WHERE account_id=? AND organization_id<>?',
    )
    .bind(accountId, id)
    .first();
  if (other)
    throw new ApiError(
      'This Stripe account is already connected to another organization.',
      409,
    );
  const saved = await database()
    .prepare(
      "UPDATE organizer_payment_accounts SET account_id=?,label=?,charges_enabled=?,payouts_enabled=?,details_submitted=?,country=?,currency=?,state='connected',checked_at=now(),revision=revision+1 WHERE organization_id=? AND owner_id=? AND revision=? AND mode=? AND (account_id IS NULL OR account_id=?) RETURNING organization_id",
    )
    .bind(
      account.id,
      account.business_profile?.name ??
        account.settings?.dashboard?.display_name ??
        'Stripe account',
      account.charges_enabled,
      account.payouts_enabled,
      account.details_submitted,
      account.country ?? '',
      account.default_currency ?? '',
      id,
      requestUser().id,
      revision,
      config.mode,
      account.id,
    )
    .first();
  if (!saved)
    throw new ApiError(
      'The connection changed or a different Stripe account was selected. Refresh and reconnect the original account.',
      409,
    );
  return readOrganizerPayments(id);
}
export async function finishOrganizerConnect(request: Request) {
  const config = requireStripe(),
    url = new URL(request.url),
    state = url.searchParams.get('state') ?? '',
    code = url.searchParams.get('code') ?? '',
    browserNonce = cookie(request),
    user = requestUser();
  if (
    !/^[a-f0-9]{64}$/.test(state) ||
    !/^[a-f0-9]{64}$/.test(browserNonce) ||
    !code ||
    code.length > 1000 ||
    url.searchParams.has('error')
  )
    throw new ApiError(
      'Connection was not completed. Return to Irsal and try again.',
      400,
    );
  const attempt = await database()
    .prepare(
      'UPDATE organizer_payment_oauth SET consumed_at=now() WHERE state_hash=? AND nonce_hash=? AND owner_id=? AND workos_id=? AND email=? AND mode=? AND consumed_at IS NULL AND expires_at>now() RETURNING organization_id,expected_revision',
    )
    .bind(
      await hashEventValue(state),
      await hashEventValue(browserNonce),
      user.id,
      user.workosId,
      user.email,
      config.mode,
    )
    .first<Row>();
  if (!attempt)
    throw new ApiError(
      'This connection link expired or was already used. Start again from Irsal.',
      409,
    );
  const id = String(attempt.organization_id);
  await ownedOrganization(id, true);
  const accountId = await exchangeStripeCode(code);
  await saveAccount(id, accountId, Number(attempt.expected_revision));
  return config.origin + '/payments/return';
}
export async function refreshOrganizerPayments(id: string) {
  await ownedOrganization(id, true);
  const current = await readOrganizerPayments(id);
  if (!current.accountId)
    throw new ApiError('Connect a Stripe account first.', 409);
  try {
    return await saveAccount(id, current.accountId, current.revision);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409)
      await database()
        .prepare(
          "UPDATE organizer_payment_accounts SET state='unavailable',charges_enabled=false,payouts_enabled=false,revision=revision+1 WHERE organization_id=? AND owner_id=? AND revision=?",
        )
        .bind(id, requestUser().id, current.revision)
        .run();
    throw error;
  }
}
