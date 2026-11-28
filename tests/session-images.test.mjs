import assert from 'node:assert/strict';
import test from 'node:test';
import { SessionImages, isPrivateImage } from '../lib/session-images.ts';

const source = (index) =>
  '/api/assets/' +
  index.toString().padStart(8, '0') +
  '-1111-4111-a111-111111111111';
const response = () => new Response(new Blob(['image'], { type: 'image/png' }));

test('visible posters and prefetch share one authenticated fetch and reuse its bytes', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return response();
  });
  const images = new SessionImages();
  const first = images.prefetch(source(1));
  const release = images.retain(source(1));
  await first;
  const url = images.peek(source(1));
  assert.match(url, /^blob:/);
  release();
  const releaseAgain = images.retain(source(1));
  assert.equal(images.peek(source(1)), url);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, 'GET');
  assert.equal(requests[0].options.credentials, 'same-origin');
  assert.equal(requests[0].options.cache, 'no-store');
  releaseAgain();
  images.clear();
});

test('leaving a session aborts pending reads and prevents late private bytes returning', async (t) => {
  let finish;
  let signal;
  t.mock.method(globalThis, 'fetch', (_url, options) => {
    signal = options.signal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const images = new SessionImages();
  const pending = images.prefetch(source(1));
  await Promise.resolve();
  images.clear();
  assert.equal(signal.aborted, true);
  finish(response());
  await pending;
  assert.equal(images.peek(source(1)), undefined);
});

test('image retention is bounded without revoking a currently displayed image', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => response());
  const images = new SessionImages(2, 10);
  const release = images.retain(source(1));
  await images.prefetch(source(1));
  const displayed = images.peek(source(1));
  await images.prefetch(source(2));
  await images.prefetch(source(3));
  assert.equal(images.peek(source(1)), displayed);
  assert.equal(images.peek(source(2)), undefined);
  assert.match(images.peek(source(3)), /^blob:/);
  release();
  images.clear();
});

test('byte budget evicts inactive large images and account instances never share entries', async (t) => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response();
  });
  const first = new SessionImages(24, 7);
  const second = new SessionImages();
  await first.prefetch(source(1));
  assert.equal(second.peek(source(1)), undefined);
  await second.prefetch(source(1));
  assert.notEqual(second.peek(source(1)), first.peek(source(1)));
  await first.prefetch(source(2));
  assert.equal(first.peek(source(1)), undefined);
  assert.equal(requests, 3);
  first.clear();
  second.clear();
});

test('failed authentication exposes an error without a private URL fallback; only explicit GET retry recovers', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'same-origin');
    return ++calls === 1 ? new Response('Denied', { status: 401 }) : response();
  });
  const images = new SessionImages();
  await images.prefetch(source(1));
  assert.equal(images.peek(source(1)), undefined);
  assert.deepEqual(images.snapshot(source(1)), { status: 'error' });
  const release = images.retain(source(1));
  await images.prefetch(source(1));
  assert.equal(calls, 1, 'mounting/hovering again must not retry implicitly');
  const retry = images.retry(source(1));
  assert.deepEqual(images.snapshot(source(1)), {
    status: 'loading',
    retrying: true,
  });
  await retry;
  assert.match(images.peek(source(1)), /^blob:/);
  assert.equal(images.snapshot(source(1)).status, 'ready');
  assert.equal(calls, 2);
  release();
  images.clear();
});

test('speculative image requests only accept canonical private asset paths', async (t) => {
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Must not fetch.');
  });
  const images = new SessionImages();
  for (const path of [
    'https://example.com/image.png',
    '/api/auth/profile/avatar',
    source(1) + '?owner=other',
    'data:image/png,',
  ]) {
    assert.equal(isPrivateImage(path), false);
    await images.prefetch(path);
    const release = images.retain(path);
    await images.retry(path);
    release();
  }
});

test('private images are not exposed until their complete frame has decoded', async (t) => {
  let finishDecode;
  let decoding;
  const started = new Promise((resolve) => {
    decoding = resolve;
  });
  const originalImage = globalThis.Image;
  globalThis.Image = class {
    decode() {
      decoding();
      return new Promise((resolve) => {
        finishDecode = resolve;
      });
    }
  };
  t.after(() => {
    if (originalImage) globalThis.Image = originalImage;
    else delete globalThis.Image;
  });
  t.mock.method(globalThis, 'fetch', async () => response());
  const images = new SessionImages();
  const pending = images.prefetch(source(1));
  await started;
  assert.equal(images.peek(source(1)), undefined);
  finishDecode();
  await pending;
  assert.match(images.peek(source(1)), /^blob:/);
  images.clear();
});

test('leaving during image decoding revokes the unpublished blob', async (t) => {
  let finishDecode;
  let decoding;
  const started = new Promise((resolve) => {
    decoding = resolve;
  });
  const originalImage = globalThis.Image;
  globalThis.Image = class {
    decode() {
      decoding();
      return new Promise((resolve) => {
        finishDecode = resolve;
      });
    }
  };
  t.after(() => {
    if (originalImage) globalThis.Image = originalImage;
    else delete globalThis.Image;
  });
  t.mock.method(globalThis, 'fetch', async () => response());
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const images = new SessionImages();
  const pending = images.prefetch(source(1));
  await started;
  images.clear();
  assert.equal(
    revoke.mock.calls.length,
    1,
    'revoke immediately on session exit',
  );
  finishDecode();
  await pending;
  assert.equal(images.peek(source(1)), undefined);
  assert.equal(revoke.mock.calls.length, 1);
});

test('503 retry clears the error immediately, notifies readers, and coalesces all retained/prefetched requests', async (t) => {
  const requests = [];
  let finish;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    requests.push({ url, options });
    return requests.length === 1
      ? Promise.resolve(new Response('Unavailable', { status: 503 }))
      : new Promise((resolve) => {
          finish = resolve;
        });
  });
  const images = new SessionImages();
  const states = [];
  const unsubscribe = images.subscribe(() =>
    states.push(images.snapshot(source(1))),
  );
  const release = images.retain(source(1));
  await images.prefetch(source(1));
  const failure = images.snapshot(source(1));
  assert.equal(failure.status, 'error');
  assert.equal(
    images.snapshot(source(1)),
    failure,
    'external-store snapshots are stable',
  );
  const retry = images.retry(source(1));
  const releaseSecond = images.retain(source(1));
  assert.equal(images.retry(source(1)), retry);
  assert.equal(images.prefetch(source(1)), retry);
  assert.equal(images.peek(source(1)), undefined);
  assert.equal(images.snapshot(source(1)).status, 'loading');
  await Promise.resolve();
  finish(response());
  await retry;
  assert.equal(requests.length, 2);
  assert.ok(requests.every(({ options }) => options.method === 'GET'));
  assert.deepEqual(
    states.map(({ status }) => status),
    ['loading', 'error', 'loading', 'ready'],
  );
  const known = images.peek(source(1));
  await images.retry(source(1));
  assert.equal(
    images.peek(source(1)),
    known,
    'retry/refresh cannot strip known pixels',
  );
  assert.equal(requests.length, 2);
  release();
  releaseSecond();
  unsubscribe();
  images.clear();
});

test('released retry callbacks do not start GETs or resurrect cleared entries', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response('Unavailable', { status: 503 });
  });
  const images = new SessionImages();
  const release = images.retain(source(1));
  await images.prefetch(source(1));
  release();
  release();
  await images.retry(source(1));
  assert.equal(calls, 1);
  const releaseAgain = images.retain(source(1));
  await images.retry(source(1));
  assert.equal(calls, 2, 'idempotent release did not remove a later consumer');
  images.clear();
  await images.retry(source(1));
  assert.equal(calls, 2);
  assert.equal(images.snapshot(source(1)).status, 'idle');
  releaseAgain();
});

test('evicted late reads cannot overwrite a new entry for the same image', async (t) => {
  const requests = [];
  t.mock.method(
    globalThis,
    'fetch',
    (url, options) =>
      new Promise((resolve) => {
        requests.push({ url, signal: options.signal, resolve });
      }),
  );
  const images = new SessionImages(1);
  const old = images.prefetch(source(1));
  await Promise.resolve();
  const other = images.prefetch(source(2));
  await Promise.resolve();
  assert.equal(requests[0].signal.aborted, true);
  const current = images.prefetch(source(1));
  await Promise.resolve();
  requests[2].resolve(response());
  await current;
  const known = images.peek(source(1));
  requests[0].resolve(new Response('Late denial', { status: 401 }));
  requests[1].resolve(response());
  await Promise.all([old, other]);
  assert.equal(images.peek(source(1)), known);
  assert.equal(images.snapshot(source(1)).status, 'ready');
  images.clear();
});

test('account clear during retry aborts GET and late success cannot enter either account cache', async (t) => {
  let calls = 0;
  let finish;
  let signal;
  t.mock.method(globalThis, 'fetch', (_url, options) => {
    signal = options.signal;
    return ++calls === 1
      ? Promise.resolve(new Response('Unavailable', { status: 503 }))
      : new Promise((resolve) => {
          finish = resolve;
        });
  });
  const images = new SessionImages();
  const nextAccount = new SessionImages();
  const release = images.retain(source(1));
  await images.prefetch(source(1));
  const retry = images.retry(source(1));
  await Promise.resolve();
  images.clear();
  assert.equal(signal.aborted, true);
  finish(response());
  await retry;
  assert.equal(images.peek(source(1)), undefined);
  assert.equal(images.snapshot(source(1)).status, 'idle');
  assert.equal(nextAccount.peek(source(1)), undefined);
  release();
});

test('decode failures revoke unpublished bytes, never expose a direct URL, and are retryable', async (t) => {
  let decodes = 0;
  const originalImage = globalThis.Image;
  globalThis.Image = class {
    async decode() {
      if (++decodes === 1) throw new Error('Invalid image bytes');
    }
  };
  t.after(() => {
    if (originalImage) globalThis.Image = originalImage;
    else delete globalThis.Image;
  });
  t.mock.method(globalThis, 'fetch', async () => response());
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const images = new SessionImages();
  const release = images.retain(source(1));
  await images.prefetch(source(1));
  assert.equal(images.peek(source(1)), undefined);
  assert.equal(images.snapshot(source(1)).status, 'error');
  assert.equal(revoke.mock.calls.length, 1);
  await images.retry(source(1));
  assert.equal(images.snapshot(source(1)).status, 'ready');
  images.clear();
  assert.equal(revoke.mock.calls.length, 2);
  release();
});

test('an aborted response body cannot leave the current poster indefinitely loading', async (t) => {
  let abort;
  let finishBody;
  t.mock.method(globalThis, 'setTimeout', (callback) => {
    abort = callback;
    return 1;
  });
  t.mock.method(globalThis, 'clearTimeout', () => {});
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    blob: () =>
      new Promise((resolve) => {
        finishBody = resolve;
      }),
  }));
  const images = new SessionImages();
  const pending = images.prefetch(source(1));
  // Allow the mocked response to enter its body read.
  await new Promise((resolve) => setImmediate(resolve));
  abort();
  finishBody(new Blob(['image'], { type: 'image/png' }));
  await pending;
  assert.equal(images.snapshot(source(1)).status, 'error');
  assert.equal(images.peek(source(1)), undefined);
  images.clear();
});
