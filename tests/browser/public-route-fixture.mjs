import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export async function installPublicRoutes(page, options = {}) {
  const child = fork(
    fileURLToPath(new URL('../fixtures/public-event-api.mjs', import.meta.url)),
    [],
    {
      execArgv: ['--experimental-strip-types'],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    },
  );
  const pending = new Map();
  let serial = 0,
    diagnostic = '',
    closed = false;
  child.stderr.on('data', (chunk) => {
    diagnostic += chunk;
  });
  const ready = new Promise((resolve, reject) => {
    child.on('message', (message) => {
      if (message.ready) return resolve();
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(Error(message.error));
      else request.resolve(message.result);
    });
    child.on('exit', (code) => {
      const error = Error(
        'Isolated public API exited ' + code + ': ' + diagnostic,
      );
      reject(error);
      for (const request of pending.values()) request.reject(error);
    });
  });
  const api = (value) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(Error('Public fixture is closed.'));
      const id = ++serial;
      pending.set(id, { resolve, reject });
      child.send({ id, ...value }, (error) => {
        if (error) {
          pending.delete(id);
          reject(error);
        }
      });
    });
  await ready;
  let event;
  try {
    event = await api({ operation: 'seed', options });
  } catch (error) {
    closed = true;
    child.disconnect();
    throw error;
  }
  const calls = [],
    blocked = [];
  let loseReservation = !!options.loseFirstReservation;
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      return route.abort();
    if (url.pathname.startsWith('/api/events/public/')) {
      const call = {
        origin: url.origin,
        path: url.pathname + url.search,
        method: request.method(),
        body: request.postData(),
      };
      calls.push(call);
      const response = await api(call);
      if (
        loseReservation &&
        call.method === 'POST' &&
        !url.search &&
        url.pathname.endsWith('/orders') &&
        response.status === 201
      ) {
        loseReservation = false;
        return route.abort('failed');
      }
      return route.fulfill(response);
    }
    // A pinned public location asks for the Maps browser key; without one the drawn map stays.
    if (url.pathname === '/api/maps/public-config' && request.method() === 'GET')
      return route.fulfill({ json: { available: false } });
    if (url.pathname.startsWith('/api/')) {
      blocked.push({ path: url.pathname, method: request.method() });
      return route.fulfill({
        status: 503,
        json: { error: 'Unrelated API blocked by public route fixture.' },
      });
    }
    return route.continue();
  });
  return {
    event,
    api,
    calls,
    blocked,
    async close() {
      try {
        if (!page.isClosed()) await page.unrouteAll({ behavior: 'wait' });
      } finally {
        closed = true;
        if (child.connected) child.disconnect();
      }
    },
  };
}
