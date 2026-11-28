import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/event-workspace-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        ['server', 'auth'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL(
            './fixtures/event-workspace-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { runAsUser } = await import('../lib/request-user.ts');
const store = await import('../lib/organizer-payment-store.ts');
const stripe = await import('../lib/stripe-connect.ts');
const route = await import('../app/api/organizers/[id]/payments/route.ts');
const callback = await import('../app/api/payments/stripe/callback/route.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const foreign = {
  id: 'team',
  email: 'team@example.test',
  workosId: 'workos_team',
};
const groupId = 'a0000000-0000-4000-8000-000000000002';
const asOwner = (fn) => runAsUser(owner, fn);
const req = (action, origin = 'https://studio.example') =>
  new Request(
    'https://studio.example/api/organizers/' + groupId + '/payments',
    {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    },
  );
const context = { params: Promise.resolve({ id: groupId }) };
const config = {
  STRIPE_SECRET_KEY: 'sk_test_contract_fixture_only',
  STRIPE_CONNECT_CLIENT_ID: 'ca_fixture',
  STRIPE_PUBLIC_BASE_URL: 'https://studio.example',
  STRIPE_MODE: 'test',
};
const account = (patch = {}) => ({
  id: 'acct_organizer',
  type: 'standard',
  charges_enabled: true,
  payouts_enabled: false,
  details_submitted: true,
  country: 'CA',
  default_currency: 'cad',
  business_profile: { name: 'Northstar Events' },
  ...patch,
});
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = { ...config };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Northstar',now())",
    [groupId],
  );
  const originalFetch = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({
      url:
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
      options,
    });
    assert.equal(
      options.headers.Authorization,
      'Bearer ' + config.STRIPE_SECRET_KEY,
    );
    assert.equal(options.redirect, 'manual');
    if (
      (typeof url === 'string'
        ? url
        : url instanceof URL
          ? url.href
          : url.url) === 'https://connect.stripe.com/oauth/token'
    ) {
      assert.equal(
        new URLSearchParams(options.body).get('grant_type'),
        'authorization_code',
      );
      return Response.json({
        stripe_user_id: 'acct_organizer',
        livemode: false,
        scope: 'read_write',
        access_token: 'must_not_be_stored',
        refresh_token: 'must_not_be_stored',
      });
    }
    assert.equal(
      typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
      'https://api.stripe.com/v1/accounts/acct_organizer',
    );
    assert.equal(options.headers['Stripe-Version'], stripe.STRIPE_API_VERSION);
    return Response.json(account());
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    state.env = {};
    await pg.close();
  });
  return { pg, calls };
}
async function start() {
  return asOwner(() => store.beginOrganizerConnect(groupId, req('connect')));
}
function returnRequest(attempt, patch = {}) {
  const url = new URL('https://studio.example/api/payments/stripe/callback');
  url.searchParams.set('state', new URL(attempt.url).searchParams.get('state'));
  url.searchParams.set('code', 'ac_fixture');
  for (const [k, v] of Object.entries(patch)) url.searchParams.set(k, v);
  return new Request(url, {
    headers: { Cookie: attempt.cookie.split(';')[0] },
  });
}

test('Stripe setup fails closed without configuration and only exposes a safe owned snapshot', async (t) => {
  const { calls } = await setup(t);
  state.env = {};
  assert.equal(
    (await asOwner(() => store.readOrganizerPayments(groupId))).configured,
    false,
  );
  assert.equal(
    (await asOwner(() => route.POST(req('connect'), context))).status,
    503,
  );
  assert.equal(
    (await route.GET(new Request('https://studio.example'), context)).status,
    401,
  );
  assert.equal(
    (
      await runAsUser(foreign, () =>
        route.GET(new Request('https://studio.example'), context),
      )
    ).status,
    404,
  );
  for (const bad of [
    { ...config, STRIPE_MODE: 'live' },
    { ...config, STRIPE_PUBLIC_BASE_URL: 'http://studio.example' },
    { ...config, STRIPE_PUBLIC_BASE_URL: 'https://studio.example/path' },
    {
      ...config,
      STRIPE_PUBLIC_BASE_URL: 'https://user:password@studio.example',
    },
  ]) {
    state.env = bad;
    assert.equal(stripe.stripeConfiguration().configured, false);
  }
  assert.equal(calls.length, 0);
  const cancelled = await asOwner(() =>
    callback.GET(
      new Request(
        'https://studio.example/api/payments/stripe/callback?state=untrusted&code=private-code',
      ),
    ),
  );
  assert.equal(cancelled.status, 303);
  assert.equal(
    cancelled.headers.get('Location'),
    '/payments/return?connection=retry',
  );
  assert.ok(!cancelled.headers.get('Location').includes('private-code'));
});

test('OAuth binds the organizer, verified identity and browser, consumes state once, and never stores access tokens', async (t) => {
  const { pg, calls } = await setup(t);
  const attempt = await start(),
    url = new URL(attempt.url);
  assert.equal(url.origin, 'https://connect.stripe.com');
  assert.equal(url.searchParams.get('scope'), 'read_write');
  assert.equal(
    url.searchParams.get('redirect_uri'),
    'https://studio.example/api/payments/stripe/callback',
  );
  assert.match(attempt.cookie, /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
  const request = returnRequest(attempt);
  await assert.rejects(
    asOwner(() => store.finishOrganizerConnect(new Request(request.url))),
    /not completed/,
  );
  await assert.rejects(
    runAsUser(foreign, () => store.finishOrganizerConnect(request)),
    /expired or was already/,
  );
  await assert.rejects(
    runAsUser({ ...owner, email: 'changed@example.test' }, () =>
      store.finishOrganizerConnect(request),
    ),
    /expired or was already/,
  );
  assert.equal(calls.length, 0);
  const result = await asOwner(() => callback.GET(request));
  assert.equal(result.status, 303);
  assert.equal(
    result.headers.get('Location'),
    'https://studio.example/payments/return',
  );
  assert.match(result.headers.get('Set-Cookie'), /Max-Age=0/);
  const saved = await asOwner(() => store.readOrganizerPayments(groupId));
  assert.equal(saved.accountId, 'acct_organizer');
  assert.equal(saved.label, 'Northstar Events');
  assert.equal(saved.chargesEnabled, true);
  assert.equal(saved.payoutsEnabled, false);
  assert.equal(saved.revision, 1);
  await assert.rejects(
    asOwner(() => store.finishOrganizerConnect(request)),
    /expired or was already/,
  );
  assert.equal(calls.length, 2);
  const serialized =
    JSON.stringify(
      (
        await pg.query(
          'SELECT row_to_json(a) FROM organizer_payment_accounts a',
        )
      ).rows,
    ) +
    JSON.stringify(
      (await pg.query('SELECT row_to_json(a) FROM organizer_payment_oauth a'))
        .rows,
    );
  assert.ok(!serialized.includes('must_not_be_stored'));
  assert.ok(!serialized.includes(url.searchParams.get('state')));
  assert.ok(!serialized.includes('ac_fixture'));
});

test('OAuth rejects expired, cancelled, archived and disabled-owner attempts before any Stripe call', async (t) => {
  const { pg, calls } = await setup(t);
  const attempt = await start();
  await assert.rejects(
    asOwner(() =>
      store.finishOrganizerConnect(
        returnRequest(attempt, { error: 'access_denied' }),
      ),
    ),
    /not completed/,
  );
  await pg.query(
    "UPDATE organizer_payment_oauth SET expires_at=now()-interval '1 second'",
  );
  await assert.rejects(
    asOwner(() => store.finishOrganizerConnect(returnRequest(attempt))),
    /expired/,
  );
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    groupId,
  ]);
  await assert.rejects(start(), /Restore/);
  await pg.query('UPDATE campaign_groups SET archived=0 WHERE id=$1', [
    groupId,
  ]);
  await pg.query("UPDATE studio_users SET enabled=0 WHERE id='owner'");
  await assert.rejects(start());
  assert.equal(calls.length, 0);
});

test('Payment refresh uses provider capabilities, retains known status on outages, and disables a revoked connection', async (t) => {
  await setup(t);
  const attempt = await start();
  await asOwner(() => store.finishOrganizerConnect(returnRequest(attempt)));
  globalThis.fetch = async () =>
    Response.json(account({ charges_enabled: false, payouts_enabled: true }));
  const current = await asOwner(() => store.refreshOrganizerPayments(groupId));
  assert.equal(current.chargesEnabled, false);
  assert.equal(current.payoutsEnabled, true);
  assert.equal(current.revision, 2);
  globalThis.fetch = async () => new Response('', { status: 500 });
  await assert.rejects(
    asOwner(() => store.refreshOrganizerPayments(groupId)),
    /temporarily unavailable/,
  );
  assert.equal(
    (await asOwner(() => store.readOrganizerPayments(groupId))).revision,
    2,
  );
  globalThis.fetch = async () => new Response('', { status: 403 });
  await assert.rejects(
    asOwner(() => store.refreshOrganizerPayments(groupId)),
    /Reconnect/,
  );
  const revoked = await asOwner(() => store.readOrganizerPayments(groupId));
  assert.equal(revoked.state, 'unavailable');
  assert.equal(revoked.chargesEnabled, false);
  assert.equal(revoked.payoutsEnabled, false);
});

test('OAuth rejects account substitution, wrong mode, concurrent results and non-organizer accounts', async (t) => {
  const { pg } = await setup(t);
  const first = await start(),
    other = await start();
  await asOwner(() => store.finishOrganizerConnect(returnRequest(first)));
  await assert.rejects(
    asOwner(() => store.finishOrganizerConnect(returnRequest(other))),
    /connection changed/,
  );
  const replace = await start();
  globalThis.fetch = async (url) =>
    (typeof url === 'string'
      ? url
      : url instanceof URL
        ? url.href
        : url.url
    ).includes('/oauth/token')
      ? Response.json({
          stripe_user_id: 'acct_different',
          livemode: false,
          scope: 'read_write',
        })
      : Response.json(account({ id: 'acct_different' }));
  await assert.rejects(
    asOwner(() => store.finishOrganizerConnect(returnRequest(replace))),
    /different Stripe account/,
  );
  assert.equal(
    (await asOwner(() => store.readOrganizerPayments(groupId))).accountId,
    'acct_organizer',
  );
  const wrongMode = await start();
  globalThis.fetch = async () =>
    Response.json({
      stripe_user_id: 'acct_organizer',
      livemode: true,
      scope: 'read_write',
    });
  await assert.rejects(
    asOwner(() => store.finishOrganizerConnect(returnRequest(wrongMode))),
    /different payment mode/,
  );
  globalThis.fetch = async () => Response.json(account({ type: 'express' }));
  await assert.rejects(
    stripe.stripeAccount('acct_organizer'),
    /own Stripe account/,
  );
  await pg.query("UPDATE organizer_payment_accounts SET mode='live'");
  assert.equal(
    (await asOwner(() => store.readOrganizerPayments(groupId))).chargesEnabled,
    false,
  );
  await assert.rejects(start(), /another payment mode/);
});

test('Payment connection mutations reject cross-origin requests and preserve ownership at the database boundary', async (t) => {
  const { pg, calls } = await setup(t);
  assert.equal(
    (
      await asOwner(() =>
        route.POST(req('connect', 'https://foreign.example'), context),
      )
    ).status,
    403,
  );
  assert.equal(calls.length, 0);
  await assert.rejects(
    pg.query(
      "INSERT INTO organizer_payment_accounts(organization_id,owner_id,mode) VALUES($1,'team','test')",
      [groupId],
    ),
  );
  await start();
  await pg.query('DELETE FROM campaign_groups WHERE id=$1', [groupId]);
  assert.equal(
    (await pg.query('SELECT count(*)::int n FROM organizer_payment_accounts'))
      .rows[0].n,
    0,
  );
  assert.equal(
    (await pg.query('SELECT count(*)::int n FROM organizer_payment_oauth'))
      .rows[0].n,
    0,
  );
});
