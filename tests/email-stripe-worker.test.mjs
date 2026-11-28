import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { Miniflare } from 'miniflare';

const emailId = 'a0000000-0000-4000-8000-000000000004';
const domainId = 'a0000000-0000-4000-8000-000000000003';
const email = {
  from: 'events@example.test',
  to: ['guest@example.test'],
  subject: 'Your reservation',
  text: 'Keep this confirmation.',
};
const account = {
  id: 'acct_organizer',
  type: 'standard',
  charges_enabled: true,
  payouts_enabled: true,
  details_submitted: true,
};
const cases = [
  {
    operation: 'email-sender',
    url: 'https://api.resend.com/domains/' + domainId,
    result: { verified: true },
    provider: {
      id: domainId,
      name: 'example.test',
      status: 'verified',
      click_tracking: false,
      open_tracking: false,
      capabilities: { sending: 'enabled' },
    },
  },
  {
    operation: 'email-send',
    url: 'https://api.resend.com/emails',
    body: JSON.stringify(email),
    key: 'irsal:email:worker-fixture',
    result: { kind: 'accepted', id: emailId },
    provider: { id: emailId },
  },
  {
    operation: 'email-read',
    url: 'https://api.resend.com/emails/' + emailId,
    result: {
      receipt: {
        id: emailId,
        from: email.from,
        to: email.to,
        subject: email.subject,
        last_event: 'delivered',
      },
    },
    provider: { id: emailId, ...email, last_event: 'delivered' },
  },
  {
    operation: 'stripe-account',
    url: 'https://api.stripe.com/v1/accounts/acct_organizer',
    result: account,
    provider: account,
  },
  {
    operation: 'stripe-connect',
    url: 'https://connect.stripe.com/oauth/token',
    body: 'grant_type=authorization_code&code=ac_worker_fixture',
    result: { accountId: 'acct_organizer' },
    provider: {
      stripe_user_id: 'acct_organizer',
      livemode: false,
      scope: 'read_write',
      access_token: 'fixture-token-must-not-escape',
      refresh_token: 'fixture-refresh-must-not-escape',
    },
  },
  {
    operation: 'stripe-checkout',
    url: 'https://api.stripe.com/v1/checkout/sessions',
    body: 'mode=payment&client_reference_id=fixture',
    key: 'irsal:checkout:worker-fixture',
    connectedAccount: true,
    result: { id: 'cs_test_fixture' },
    provider: { id: 'cs_test_fixture' },
  },
  {
    operation: 'stripe-read',
    url: 'https://api.stripe.com/v1/checkout/sessions/cs_test_fixture',
    connectedAccount: true,
    result: { id: 'cs_test_fixture' },
    provider: { id: 'cs_test_fixture' },
  },
  {
    operation: 'stripe-refund',
    url: 'https://api.stripe.com/v1/refunds',
    body: 'payment_intent=pi_fixture&amount=100',
    key: 'irsal:refund:worker-fixture',
    connectedAccount: true,
    result: { id: 're_fixture' },
    provider: { id: 're_fixture' },
  },
];

test('email and Stripe transports work in native Workers and keep credentials at the original endpoint', async (t) => {
  const bundled = await build({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL('./fixtures/email-stripe-worker.ts', import.meta.url),
        ),
        formats: ['es'],
      },
      rolldownOptions: { external: [/^cloudflare:/, /^node:/] },
    },
  });
  const output = (Array.isArray(bundled) ? bundled : [bundled])
    .flatMap((result) => result.output)
    .find((file) => file.type === 'chunk');
  assert.ok(output);
  const calls = [];
  let providerStatus = 200;
  let active;
  let providerBody;
  const worker = new Miniflare({
    modules: true,
    script: output.code,
    compatibilityDate: '2026-05-15',
    compatibilityFlags: ['nodejs_compat'],
    bindings: {
      EMAIL_PROVIDER: 'resend',
      EMAIL_SENDING_ENABLED: 'true',
      RESEND_API_KEY: 're_worker_fixture_never_real',
      RESEND_DOMAIN_ID: domainId,
      EMAIL_FROM: email.from,
      EMAIL_PUBLIC_BASE_URL: 'https://studio.example',
      EMAIL_CAPABILITY_KEY: Buffer.alloc(32, 17).toString('base64'),
      STRIPE_SECRET_KEY: 'sk_test_worker_fixture_never_real',
      STRIPE_CONNECT_CLIENT_ID: 'ca_fixture',
      STRIPE_PUBLIC_BASE_URL: 'https://studio.example',
      STRIPE_MODE: 'test',
    },
    outboundService: async (request) => {
      calls.push({
        url: request.url,
        method: request.method,
        authorization: request.headers.get('authorization'),
        account: request.headers.get('stripe-account'),
        version: request.headers.get('stripe-version'),
        key: request.headers.get('idempotency-key'),
        body: await request.text(),
      });
      assert.equal(request.url, active.url, 'Never follow provider redirects.');
      return Response.json(providerBody ?? active.provider, {
        status: providerStatus,
        ...(providerStatus >= 300 && providerStatus < 400
          ? { headers: { location: 'https://foreign.invalid/collect' } }
          : {}),
      });
    },
  });
  t.after(() => worker.dispose());

  async function invoke(item, status = 200, body) {
    active = item;
    providerStatus = status;
    providerBody = body;
    calls.length = 0;
    const response = await worker.dispatchFetch(
      'https://worker.test/' + item.operation,
    );
    return { status: response.status, result: await response.json() };
  }
  function assertOriginalRequest(item) {
    assert.equal(calls.length, 1, JSON.stringify(calls));
    assert.deepEqual(calls[0], {
      url: item.url,
      method: item.body === undefined ? 'GET' : 'POST',
      authorization:
        'Bearer ' +
        (item.operation.startsWith('email-')
          ? 're_worker_fixture_never_real'
          : 'sk_test_worker_fixture_never_real'),
      account: item.connectedAccount ? 'acct_organizer' : null,
      version: item.url.startsWith('https://api.stripe.com/')
        ? '2026-09-30.endive'
        : null,
      key: item.key ?? null,
      body: item.body ?? '',
    });
  }

  for (const item of cases)
    await t.test(
      item.operation + ' completes through native fetch',
      async () => {
        const response = await invoke(item);
        assert.deepEqual(response, { status: 200, result: item.result });
        assertOriginalRequest(item);
      },
    );

  for (const status of [301, 302, 303, 307, 308])
    await t.test(
      status + ' cannot forward credentials or confirm a write',
      async () => {
        for (const item of cases) {
          const response = await invoke(item, status);
          assertOriginalRequest(item);
          if (item.operation === 'email-sender')
            assert.deepEqual(response.result, { verified: false });
          else if (item.operation === 'email-read')
            assert.deepEqual(response.result, { receipt: null });
          else if (item.operation === 'email-send')
            assert.equal(response.result.kind, 'unknown');
          else {
            assert.equal(
              response.status,
              item.operation === 'stripe-connect' ? 409 : 502,
            );
            if (item.connectedAccount)
              assert.equal(response.result.definitive, false);
          }
          assert.doesNotMatch(
            JSON.stringify(response),
            /fixture_never_real|foreign\.invalid|fixture-token|fixture-refresh/,
          );
        }
      },
    );

  await t.test(
    'ambiguous and rejected writes retain their classifications and exact retry identity',
    async () => {
      for (const item of cases.filter((item) => item.key)) {
        for (const status of [400, 401, 409, 422, 429, 500]) {
          const first = await invoke(item, status, {
            error: { type: 'invalid_request_error' },
          });
          assertOriginalRequest(item);
          if (item.operation === 'email-send')
            assert.equal(
              first.result.kind,
              [400, 401, 422].includes(status) ? 'rejected' : 'unknown',
            );
          else {
            assert.equal(first.status, 502);
            assert.equal(first.result.definitive, status === 400);
          }
        }
        await invoke(item, 307);
        assertOriginalRequest(item);
        const original = { ...calls[0] };
        const retried = await invoke(item);
        assert.deepEqual(retried, { status: 200, result: item.result });
        assert.deepEqual(calls, [original]);
      }
    },
  );
});
