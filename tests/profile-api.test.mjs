import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { WorkOS } from '@workos-inc/node';
import jpeg from 'jpeg-js';
import { testCookie, teamCookie, ownerEmail } from './fixtures/api-session.mjs';
const origin = process.env.IRSAL_TEST_ORIGIN ?? 'http://localhost:3000';
function session(initial = '') {
  const jar = new Map(
    initial
      .split(';')
      .filter(Boolean)
      .map((item) => {
        const i = item.indexOf('=');
        return [item.slice(0, i).trim(), item.slice(i + 1)];
      }),
  );
  return {
    cookie: () => [...jar].map(([k, v]) => k + '=' + v).join('; '),
    async call(path, body, method = 'POST') {
      const response = await fetch(origin + '/api/' + path, {
        method: body === undefined ? 'GET' : method,
        headers: {
          Cookie: this.cookie(),
          Origin: origin,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      for (const item of response.headers.getSetCookie()) {
        const pair = item.split(';')[0],
          i = pair.indexOf('=');
        if (pair.slice(i + 1)) jar.set(pair.slice(0, i), pair.slice(i + 1));
        else jar.delete(pair.slice(0, i));
      }
      return {
        status: response.status,
        body: await response.json(),
        headers: response.headers,
      };
    },
  };
}
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(
    (bits.match(/.{8}/g) || []).map((x) => parseInt(x, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  return ((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1000000)
    .toString()
    .padStart(6, '0');
}

test('account deletion requires recent verification and rejects forged or cross-origin requests', async () => {
  const cookie = readFileSync(
    process.env.IRSAL_TEST_COOKIE_FILE,
    'utf8',
  ).trim();
  const owner = session(cookie);
  const before = await owner.call('auth/profile');
  assert.equal(before.status, 200);
  const result = await owner.call(
    'auth/profile/delete',
    {
      confirmation: 'DELETE',
      reasons: ['other'],
      other: 'Verification fixture',
    },
    'DELETE',
  );
  assert.equal(result.status, 401);
  const invalid = await session(cookie).call(
    'auth/profile/delete',
    { confirmation: 'DELETE', reasons: ['invented'] },
    'DELETE',
  );
  assert.equal(invalid.status, 400);
  const foreign = await fetch(origin + '/api/auth/profile/delete', {
    method: 'DELETE',
    headers: {
      Cookie: cookie,
      Origin: 'https://untrusted.example',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ confirmation: 'DELETE', reasons: [] }),
  });
  assert.equal(foreign.status, 403);
  const after = await session(cookie).call('auth/profile');
  assert.equal(after.status, 200);
  assert.equal(after.body.email, before.body.email);
});

function photoFixture(width = 512, height = 512, color = [255, 69, 0]) {
  const data = Buffer.alloc(width * height * 4);
  for (let pixel = 0; pixel < data.length; pixel += 4)
    data.set([...color, 255], pixel);
  return jpeg.encode(
    {
      width,
      height,
      data,
      comments: ['Private source metadata must not be stored.'],
      exifBuffer: Buffer.from('Private EXIF test data'),
    },
    90,
  ).data;
}

test('profile photos validate and normalize uploads, persist privately, and can be replaced or removed', async (t) => {
  assert.ok(
    /^http:\/\/(localhost|127\.0\.0\.1):/.test(origin),
    'Run photo fixtures only against an isolated local server.',
  );
  const owner = session(testCookie),
    team = session(teamCookie);
  const before = await owner.call('auth/profile');
  assert.equal(before.status, 200);
  if (before.body.avatarUrl?.startsWith('/api/')) {
    t.skip('Preserve the existing uploaded profile photo.');
    return;
  }
  const teamBefore = await team.call('auth/profile');
  const path = '/api/auth/profile/avatar';
  const photo = photoFixture();
  const call = (method, body, headers = {}) =>
    fetch(origin + path, {
      method,
      headers: {
        Cookie: owner.cookie(),
        Origin: origin,
        'Content-Type': 'image/jpeg',
        ...headers,
      },
      ...(body === undefined ? {} : { body }),
    });
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await call(method, method === 'PUT' ? photo : undefined, {
      Cookie: '',
    });
    assert.equal(response.status, 401);
    assert.match(response.headers.get('cache-control'), /no-store/);
  }
  assert.equal(
    (await call('PUT', photo, { Origin: 'https://untrusted.example' })).status,
    403,
  );
  assert.equal(
    (await call('DELETE', undefined, { Origin: 'https://untrusted.example' }))
      .status,
    403,
  );
  assert.equal(
    (await call('PUT', photo, { 'Content-Type': 'image/png' })).status,
    400,
  );
  assert.equal((await call('PUT', Buffer.from('not a JPEG'))).status, 400);
  assert.equal((await call('PUT', Buffer.alloc(1000001))).status, 413);
  for (const [width, height] of [
    [32, 32],
    [512, 256],
    [800, 800],
  ])
    assert.equal((await call('PUT', photoFixture(width, height))).status, 400);
  assert.equal(
    (
      await owner.call(
        'auth/profile',
        {
          firstName: before.body.firstName,
          avatarUrl: 'https://untrusted.example/tracker.jpg',
        },
        'PUT',
      )
    ).status,
    400,
  );
  try {
    const saved = await call('PUT', photo);
    assert.equal(saved.status, 200, await saved.clone().text());
    const { avatarUrl } = await saved.json();
    assert.match(
      avatarUrl,
      /^\/api\/auth\/profile\/avatar\?v=[a-f0-9-]+\.jpg$/,
    );
    assert.equal((await owner.call('auth/profile')).body.avatarUrl, avatarUrl);
    const fetched = await fetch(origin + avatarUrl, {
      headers: { Cookie: owner.cookie() },
    });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get('content-type'), 'image/jpeg');
    assert.equal(fetched.headers.get('x-content-type-options'), 'nosniff');
    assert.match(fetched.headers.get('cache-control'), /private, no-store/);
    assert.match(fetched.headers.get('vary'), /Cookie/);
    const normalized = Buffer.from(await fetched.arrayBuffer());
    const decoded = jpeg.decode(normalized);
    assert.equal(decoded.width, 512);
    assert.equal(decoded.height, 512);
    assert.equal(decoded.comments, undefined);
    assert.equal(decoded.exifBuffer, undefined);
    const crossAccount = await fetch(origin + avatarUrl, {
      headers: { Cookie: team.cookie() },
    });
    assert.ok([200, 404].includes(crossAccount.status));
    assert.notDeepEqual(
      Buffer.from(await crossAccount.arrayBuffer()),
      normalized,
    );
    assert.deepEqual((await team.call('auth/profile')).body, teamBefore.body);
    const replacement = await call(
      'PUT',
      photoFixture(512, 512, [10, 100, 200]),
    );
    assert.equal(replacement.status, 200);
    const next = await replacement.json();
    assert.notEqual(next.avatarUrl, avatarUrl);
    const refreshed = await call('GET');
    assert.equal(refreshed.status, 200);
    assert.notDeepEqual(Buffer.from(await refreshed.arrayBuffer()), normalized);
  } finally {
    assert.equal((await call('DELETE')).status, 200);
  }
  assert.equal((await call('GET')).status, 404);
  assert.equal((await owner.call('auth/profile')).body.avatarUrl, null);
  assert.deepEqual((await team.call('auth/profile')).body, teamBefore.body);
});
async function freshTotp(secret, previous) {
  if (totp(secret) === previous)
    await new Promise((resolve) =>
      setTimeout(resolve, 30100 - (Date.now() % 30000)),
    );
  return totp(secret);
}
test('profile edits are scoped to the signed-in account; sensitive operations require identity verification', async () => {
  const owner = session(testCookie),
    team = session(teamCookie);
  const before = await owner.call('auth/profile');
  assert.equal(before.status, 200);
  assert.ok(ownerEmail, 'Set IRSAL_TEST_OWNER_EMAIL for this isolated server.');
  assert.equal(before.body.email, ownerEmail);
  const teamBefore = await team.call('auth/profile');
  try {
    assert.equal(
      (await owner.call('auth/profile', { firstName: 'Irsal QA' }, 'PUT'))
        .status,
      200,
    );
    assert.equal((await owner.call('auth/profile')).body.firstName, 'Irsal QA');
    assert.deepEqual((await team.call('auth/profile')).body, teamBefore.body);
    assert.equal(
      (
        await owner.call(
          'auth/profile',
          { firstName: 'bad', email: 'team@irsal.ai' },
          'PUT',
        )
      ).status,
      400,
    );
    assert.equal(
      (await owner.call('auth/profile/mfa', { action: 'start' })).status,
      401,
    );
    assert.equal(
      (
        await owner.call('auth/profile/email', {
          action: 'start',
          email: 'new@example.test',
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await session('irsal-mfa-sign-in=tampered').call('auth/mfa', {
          code: '123456',
        })
      ).status,
      401,
    );
  } finally {
    assert.equal(
      (
        await owner.call(
          'auth/profile',
          { firstName: before.body.firstName },
          'PUT',
        )
      ).status,
      200,
    );
  }
});

test(
  'verified optional 2FA blocks sign-in until TOTP succeeds and invalidates older account proofs',
  { skip: !process.env.IRSAL_TEST_WORKOS_ENV_FILE },
  async (t) => {
    assert.ok(
      /^http:\/\/(localhost|127\.0\.0\.1):/.test(origin),
      'Run MFA fixtures only against an isolated local server.',
    );
    const env = JSON.parse(
      readFileSync(process.env.IRSAL_TEST_WORKOS_ENV_FILE, 'utf8'),
    );
    const workos = new WorkOS(env.WORKOS_API_KEY, {
      clientId: env.WORKOS_CLIENT_ID,
    });
    const team = session(teamCookie);
    const identity = (await team.call('auth/session')).body.user;
    const existing = await workos.multiFactorAuth.listUserAuthFactors({
      userId: identity.workosId,
    });
    if (existing.data.length) {
      t.skip('Preserve the existing authenticator enrollment.');
      return;
    }
    let createdFactor;
    try {
      const magic = await workos.userManagement.createMagicAuth({
        email: identity.email,
      });
      assert.equal(
        (
          await team.call('auth/profile/verify', {
            action: 'email',
            code: magic.code,
          })
        ).body.verified,
        true,
      );
      const oldProof = team.cookie();
      assert.equal(
        (
          await team.call('auth/profile/email', {
            action: 'start',
            email: ownerEmail,
          })
        ).status,
        409,
      );
      const enrollment = await team.call('auth/profile/mfa', {
        action: 'start',
      });
      assert.equal(enrollment.status, 200, JSON.stringify(enrollment.body));
      assert.match(enrollment.body.qrCode, /^data:image\//);
      assert.equal((await team.call('auth/profile')).body.mfaEnabled, false);
      const secret = enrollment.body.secret;
      const wrongCode = ((Number(totp(secret)) + 123) % 1000000)
        .toString()
        .padStart(6, '0');
      assert.equal(
        (
          await team.call('auth/profile/mfa', {
            action: 'confirm',
            code: wrongCode,
          })
        ).status,
        400,
      );
      const enrollmentCode = totp(secret);
      assert.equal(
        (
          await team.call('auth/profile/mfa', {
            action: 'confirm',
            code: enrollmentCode,
          })
        ).body.mfaEnabled,
        true,
      );
      createdFactor = (
        await workos.multiFactorAuth.listUserAuthFactors({
          userId: identity.workosId,
        })
      ).data[0]?.id;
      assert.ok(createdFactor);
      assert.equal(
        (
          await session(oldProof).call('auth/profile/mfa', {
            action: 'disable',
          })
        ).status,
        401,
      );
      const pending = session();
      const signInCode = await workos.userManagement.createMagicAuth({
        email: identity.email,
      });
      const signIn = await pending.call('auth/verify', {
        email: identity.email,
        code: signInCode.code,
      });
      assert.equal(signIn.body.mfaRequired, true, JSON.stringify(signIn.body));
      assert.equal((await pending.call('workspace')).status, 401);
      assert.equal((await pending.call('auth/session')).body.mfaRequired, true);
      assert.equal(
        (await pending.call('auth/mfa', { code: wrongCode })).status,
        400,
      );
      const signInTotp = await freshTotp(secret, enrollmentCode);
      const signedIn = await pending.call('auth/mfa', { code: signInTotp });
      assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
      assert.equal(
        signedIn.body.user.id,
        identity.id,
        JSON.stringify(signedIn.body),
      );
      assert.equal((await pending.call('workspace')).status, 200);
      const proofCode = await workos.userManagement.createMagicAuth({
        email: identity.email,
      });
      assert.equal(
        (
          await team.call('auth/profile/verify', {
            action: 'email',
            code: proofCode.code,
          })
        ).body.mfaRequired,
        true,
      );
      assert.equal(
        (
          await team.call('auth/profile/verify', {
            action: 'mfa',
            code: await freshTotp(secret, signInTotp),
          })
        ).body.verified,
        true,
      );
      assert.equal(
        (await team.call('auth/profile/mfa', { action: 'disable' })).body
          .mfaEnabled,
        false,
      );
      createdFactor = undefined;
      assert.equal((await team.call('auth/profile')).body.mfaEnabled, false);
    } finally {
      if (createdFactor)
        await workos.multiFactorAuth.deleteFactor(createdFactor);
      // Only this test's pending enrollment may be cancelled; active factors need verification.
      await team.call('auth/profile/mfa', { action: 'cancel' });
    }
  },
);
