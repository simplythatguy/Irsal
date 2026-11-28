import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkOrigin,
  readRequestBytes,
  readRequestJson,
  contentSecurityPolicy,
  secureResponse,
} from '../lib/http-security.ts';

const request = (headers = {}, body = '{}') =>
  new Request('https://irsal.test/api/designs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });

test('mutations reject hostile origins, null origins and sibling subdomains', () => {
  for (const headers of [
    { Origin: 'https://attacker.test' },
    { Origin: 'null' },
    { Origin: 'https://irsal.test.attacker.test' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
  ])
    assert.throws(() => checkOrigin(request(headers)), { status: 403 });
  checkOrigin(
    request({ Origin: 'https://irsal.test', 'Sec-Fetch-Site': 'same-origin' }),
  );
  checkOrigin(request()); // Non-browser clients still require authentication.
});

test('JSON requires a non-simple content type and rejects malformed input', async () => {
  for (const type of [
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data',
  ])
    await assert.rejects(
      () => readRequestJson(request({ 'content-type': type })),
      { status: 415 },
    );
  assert.deepEqual(
    await readRequestJson(
      request({ 'content-type': 'application/json; charset=utf-8' }),
    ),
    {},
  );
  await assert.rejects(() => readRequestJson(request({}, '{')), {
    status: 400,
  });
});

test('body limits count bytes, not characters, and cannot be bypassed with Content-Length', async () => {
  for (const headers of [{}, { 'content-length': '2' }]) {
    await assert.rejects(() => readRequestBytes(request(headers, '12345'), 4), {
      status: 413,
    });
    assert.equal(
      (await readRequestBytes(request(headers, '1234'), 4)).length,
      4,
    );
  }
  await assert.rejects(
    () => readRequestJson(request({}, JSON.stringify('أ'.repeat(400000)))),
    { status: 413 },
  );
  await assert.rejects(
    () => readRequestBytes(request({ 'content-length': '100' }), 10),
    { status: 413 },
  );
});

test('oversized streaming bodies are cancelled before the rest is buffered', async () => {
  let pulls = 0,
    cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(new Uint8Array(8));
    },
    cancel() {
      cancelled = true;
    },
  });
  const streamed = new Request('https://irsal.test/api/assets', {
    method: 'POST',
    body,
    duplex: 'half',
  });
  await assert.rejects(() => readRequestBytes(streamed, 10), { status: 413 });
  assert.equal(cancelled, true);
  assert.ok(pulls <= 3);
});

test('security headers protect errors and redirects without losing cookies or response bodies', async () => {
  const req = request();
  const original = Response.json({ error: 'denied' }, { status: 401 });
  original.headers.append('Set-Cookie', 'first=1; HttpOnly');
  original.headers.append('Set-Cookie', 'second=2; HttpOnly');
  original.headers.set('X-Powered-By', 'private-framework');
  const policy = contentSecurityPolicy('unique-test-nonce');
  const response = secureResponse(req, original, policy);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'denied' });
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('X-Powered-By'), null);
  assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(
    response.headers.get('Strict-Transport-Security'),
    'max-age=31536000',
  );
  assert.equal(response.headers.get('Content-Security-Policy'), policy);
  const redirect = secureResponse(
    req,
    Response.redirect('https://irsal.test/', 303),
    policy,
  );
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get('Location'), 'https://irsal.test/');
});

test('production CSP blocks inline handlers, eval, framing and unrelated API connections', () => {
  const policy = contentSecurityPolicy('fresh-nonce');
  assert.match(
    policy,
    /script-src 'self' 'nonce-fresh-nonce' 'strict-dynamic' 'wasm-unsafe-eval';/,
  );
  assert.match(policy, /script-src-attr 'none'/);
  assert.match(
    policy,
    /connect-src 'self' data: blob: https:\/\/api.openai.com https:\/\/\*\.googleapis.com https:\/\/\*\.gstatic.com https:\/\/maps.google.com https:\/\/www.google.com;/,
  );
  assert.doesNotMatch(policy, /connect-src[^;]*(?:https:;|\s\*;|wss:)/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.doesNotMatch(policy, /'unsafe-eval'|script-src[^;]*'unsafe-inline'/);
  assert.match(contentSecurityPolicy('local', true), /ws: wss:/);
  const html = secureResponse(
    new Request('https://irsal.test/'),
    new Response('html', {
      headers: {
        'Content-Type': 'text/html',
        'Cache-Control': 'public, max-age=3600',
      },
    }),
    policy,
  );
  assert.equal(html.headers.get('Cache-Control'), 'private, no-store');
  assert.match(html.headers.get('Permissions-Policy'), /microphone=\(self\)/);
  assert.match(html.headers.get('Permissions-Policy'), /camera=\(self\)/);
  assert.match(
    secureResponse(request(), Response.json({}), 'test').headers.get(
      'Permissions-Policy',
    ),
    /camera=\(\)/,
  );
  assert.match(
    secureResponse(request(), Response.json({ ok: true }), policy).headers.get(
      'Permissions-Policy',
    ),
    /microphone=\(\)/,
  );
});
