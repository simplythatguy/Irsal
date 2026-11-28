import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import {
  accountDb as db,
  accountEnv,
} from './fixtures/account-access-transport.mjs';
import { providerState } from './fixtures/account-session-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@workos-inc/node')
      return {
        url: new URL(
          './fixtures/account-session-transport.mjs',
          import.meta.url,
        ).href,
        shortCircuit: true,
      };
    const local =
      specifier.startsWith('.') && context.parentURL?.startsWith('file:')
        ? new URL(specifier, context.parentURL)
        : null;
    if (local) {
      local.pathname += extname(local.pathname) ? '' : '.ts';
      if (local.pathname.endsWith('/lib/server.ts'))
        return {
          url: new URL(
            './fixtures/account-access-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(local)))
        return { url: local.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { isApprovedEmail, resolveUser, withAuth, sessionCookie } =
  await import('../lib/auth.ts');
const { transferVerifiedEmail } = await import('../lib/account-access.ts');
const { setAuthState, AUTH_STATES } = await import('../lib/auth-state.ts');
const { requireAccountVerification } =
  await import('../lib/account-security.ts');
const { runAsUser } = await import('../lib/request-user.ts');
for (const migration of [
  '0000_silly_phantom_reporter',
  '0001_violet_piledriver',
  '0002_lowly_brother_voodoo',
])
  db.exec(
    readFileSync(
      new URL('../drizzle/' + migration + '.sql', import.meta.url),
      'utf8',
    ),
  );
// Migrations grant no access; approved accounts are rows an operator adds.
db.prepare('INSERT INTO studio_users(id,email) VALUES(?,?),(?,?)').run(
  'irsal-owner',
  'owner@example.test',
  'irsal-team',
  'team@irsal.ai',
);

test('only exact approved addresses can sign in, and verified email transfer retains the same owner', async () => {
  for (const email of [' Owner@Example.test ', ' TEAM@IRSAL.AI '])
    assert.equal(await isApprovedEmail(email), true);
  for (const email of [
    'someone@example.com',
    'owner+test@example.test',
    'team@irsal.ai.attacker.example',
    'team@irsаl.ai',
    '',
  ])
    assert.equal(await isApprovedEmail(email), false);
  const identity = {
    id: 'workos-owner',
    email: 'owner@example.test',
    emailVerified: true,
  };
  const user = await resolveUser(identity);
  db.prepare(
    'INSERT INTO campaigns(id,name,payload,updated_at,owner_id) VALUES(?,?,?,?,?)',
  ).run('design', 'Private design', '{}', '2026-09-12', user.id);
  await assert.rejects(() =>
    transferVerifiedEmail(
      user,
      { ...identity, email: 'new@example.test', emailVerified: false },
      'new@example.test',
    ),
  );
  await assert.rejects(() =>
    transferVerifiedEmail(
      user,
      { ...identity, id: 'wrong-user', email: 'new@example.test' },
      'new@example.test',
    ),
  );
  await assert.rejects(
    () =>
      transferVerifiedEmail(
        user,
        { ...identity, email: 'team@irsal.ai' },
        'team@irsal.ai',
      ),
    { status: 409 },
  );
  assert.equal(await isApprovedEmail(identity.email), true);
  const changed = { ...identity, email: 'new@example.test' };
  await transferVerifiedEmail(user, changed, changed.email);
  assert.equal(await isApprovedEmail(identity.email), false);
  assert.equal(await isApprovedEmail(changed.email), true);
  assert.equal((await resolveUser(changed)).id, user.id);
  assert.equal(
    db.prepare('SELECT owner_id FROM campaigns WHERE id=?').get('design')
      .owner_id,
    user.id,
  );
  assert.equal(
    db.prepare('SELECT count(*) AS count FROM studio_users').get().count,
    2,
  );
  await assert.rejects(() => resolveUser(identity), { status: 403 });
  await assert.rejects(() => resolveUser({ ...changed, id: 'attacker' }), {
    status: 403,
  });
  db.prepare('UPDATE studio_users SET enabled=0 WHERE id=?').run(user.id);
  assert.equal(await isApprovedEmail(changed.email), false);
  await assert.rejects(() => resolveUser(changed), { status: 403 });
});

test('sign-in fails closed without an approved account row and never registers one', async () => {
  const count = () =>
    db.prepare('SELECT count(*) AS count FROM studio_users').get().count;
  const before = count();
  for (const identity of [
    {
      id: 'workos-stranger',
      email: 'stranger@example.test',
      emailVerified: true,
    },
    { id: 'workos-unverified', email: 'team@irsal.ai', emailVerified: false },
  ])
    await assert.rejects(() => resolveUser(identity), { status: 403 });
  assert.equal(count(), before);
  db.prepare("UPDATE studio_users SET enabled=0 WHERE id='irsal-team'").run();
  try {
    await assert.rejects(
      () =>
        resolveUser({
          id: 'workos-team',
          email: 'team@irsal.ai',
          emailVerified: true,
        }),
      { status: 403 },
    );
    assert.equal(await isApprovedEmail('team@irsal.ai'), false);
  } finally {
    db.prepare("UPDATE studio_users SET enabled=1 WHERE id='irsal-team'").run();
  }
  assert.equal(count(), before);
});

test('session refresh preserves explicit sign-out and identity-verification cookies', async () => {
  Object.assign(accountEnv, {
    WORKOS_API_KEY: 'test-only-key',
    WORKOS_CLIENT_ID: 'test-only-client',
    WORKOS_COOKIE_PASSWORD: 'test-only-password-at-least-32-characters',
  });
  providerState.user = {
    id: 'workos-team',
    email: 'team@irsal.ai',
    emailVerified: true,
  };
  const request = new Request('https://irsal.test/api/auth/profile', {
    headers: { Cookie: 'irsal-session=expired-session' },
  });
  const regular = await withAuth(async () => Response.json({ ok: true }))(
    request,
  );
  assert.equal(regular.status, 200);
  assert.match(
    regular.headers.get('set-cookie'),
    /irsal-session=automatic-renewal;/,
  );
  for (const replacement of ['', 'reauthenticated-session']) {
    const response = await withAuth(async () =>
      Response.json(
        { ok: true },
        {
          headers: { 'Set-Cookie': sessionCookie(replacement, request) },
        },
      ),
    )(request);
    assert.equal(response.status, 200);
    assert.deepEqual(response.headers.getSetCookie(), [
      sessionCookie(replacement, request),
    ]);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  }
});

test('recent identity proof is invalid after an email, account, or authenticator change', async () => {
  const user = {
    id: 'irsal-team',
    workosId: 'workos-team',
    email: 'team@irsal.ai',
  };
  const original = new Request('https://irsal.test/api/auth/profile');
  const response = new Response();
  await setAuthState(response, original, AUTH_STATES.verified, {
    userId: user.id,
    workosId: user.workosId,
    email: user.email,
    factorIds: [],
  });
  const cookie = response.headers.getSetCookie()[0].split(';')[0];
  const request = new Request(original.url, { headers: { Cookie: cookie } });
  await runAsUser(user, () => requireAccountVerification(request));
  for (const change of [
    { email: 'changed@example.test' },
    { id: 'irsal-owner' },
    { workosId: 'another-identity' },
  ])
    await assert.rejects(
      () =>
        runAsUser({ ...user, ...change }, () =>
          requireAccountVerification(request),
        ),
      { status: 401 },
    );
  providerState.factors = [{ id: 'new-authenticator' }];
  await assert.rejects(
    () => runAsUser(user, () => requireAccountVerification(request)),
    { status: 401 },
  );
  providerState.factors = [];
});
