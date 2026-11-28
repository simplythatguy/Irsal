import { test, expect } from '@playwright/test';

const user = {
  id: 'startup-fixture-only',
  email: 'startup@example.test',
  workosId: 'startup-fixture-only',
};
const shellMarker = 'app-shell zen-shell event-shell';
const overviewMarker = 'studio-home-heading';

function observedAssets(page) {
  const assets = [];
  const pending = [];
  const scriptsInFlight = new Set();
  page.on('request', (request) => {
    // Vite development imports CSS as scripts; the stylesheet gate holds those.
    if (
      request.resourceType() === 'script' &&
      !new URL(request.url()).pathname.endsWith('.css')
    ) scriptsInFlight.add(request);
  });
  const finished = (request) => scriptsInFlight.delete(request);
  page.on('requestfinished', finished);
  page.on('requestfailed', finished);
  page.on('response', (response) => {
    const type = response.request().resourceType();
    if (!['script', 'stylesheet'].includes(type)) return;
    pending.push(
      response.text().then((body) => {
        assets.push({ type, path: new URL(response.url()).pathname, body });
      }).catch(() => {}),
    );
  });
  return {
    assets,
    scriptsInFlight,
    finish: () => Promise.all(pending),
  };
}

function privateResponses() {
  return {
    '/api/voice/session': { available: false },
    '/api/auth/profile': { firstName: 'Fixture', email: user.email, mfaEnabled: false, avatarUrl: null },
    '/api/workspace': { campaigns: [], designs: [], teams: [] },
    '/api/status': {
      ai: false, copywriting: false, social: true, publishing: false,
      socialProvider: 'zernio', socialSandbox: true, workspace: user.id,
    },
    '/api/accounts': { provider: 'zernio', configured: true, publishing: false, sandbox: true, accounts: [] },
    '/api/generate': { jobs: [] },
    '/api/publish': { deliveries: [], nextCursor: null },
    '/api/social/analytics': { posts: [], accounts: [], nextCursor: null, refreshing: false, sandbox: true },
    '/api/social/inbox': { accounts: [], conversations: [], warnings: [], nextCursor: null },
  };
}

test('public landing shares only voice artwork without Studio screens, CSS or private reads', async ({ page }) => {
  const observed = observedAssets(page);
  const apiRequests = [];
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (url.pathname.startsWith('/api/')) {
      apiRequests.push(url.pathname);
      return route.fulfill({ status: 503, json: { error: 'Public startup must not call a Studio API.' } });
    }
    return route.continue();
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('main#top')).toBeVisible();
  await observed.finish();
  expect(apiRequests).toEqual([]);
  expect(errors).toEqual([]);
  expect(observed.assets.length).toBeGreaterThan(0);
  expect(observed.assets.filter(({ body }) =>
    body.includes(shellMarker) || body.includes(overviewMarker) || body.includes('.event-shell'),
  ).map(({ path }) => path)).toEqual([]);
  const sharedArtwork = new Set([
    '/components/studio/voice-orb-artwork.tsx',
    '/components/studio/voice-orb-renderer.ts',
  ]);
  expect(observed.assets.filter(({ path }) => !sharedArtwork.has(path) && (
    /\/(?:components\/studio\/|components\/auth\/studio-access|app\/studio-theme)/.test(path) ||
    /\/(?:studio-access|studio-theme|studio-overview)-[^/]+\.(?:js|css)$/.test(path)
  ),
  ).map(({ path }) => path)).toEqual([]);
});

test('loaded shell and Overview code make no private reads before native sign-in succeeds', async ({ page }) => {
  const observed = observedAssets(page);
  const initialSession = Promise.withResolvers();
  const verification = Promise.withResolvers();
  const requests = [];
  const unexpected = [];
  const errors = [];
  let authenticated = false;
  const fixtures = privateResponses();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    requests.push({ path: url.pathname, method: request.method(), authenticated });
    if (url.pathname === '/api/auth/session') {
      await initialSession.promise;
      return route.fulfill({ json: { user: null } });
    }
    if (url.pathname === '/api/auth/sign-in' && request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ email: user.email });
      return route.fulfill({ json: {} });
    }
    if (url.pathname === '/api/auth/verify' && request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ email: user.email, code: '123456' });
      await verification.promise;
      authenticated = true;
      return route.fulfill({ json: { user } });
    }
    if (!authenticated || request.method() !== 'GET' || !(url.pathname in fixtures)) {
      unexpected.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 503, json: { error: 'Unauthorized or unmocked startup request blocked.' } });
    }
    return route.fulfill({ json: fixtures[url.pathname] });
  });
  try {
    await page.goto('/#studio', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => requests.some(({ path }) => path === '/api/auth/session')).toBe(true);
    await expect.poll(() => observed.assets.some(({ body }) => body.includes(shellMarker))).toBe(true);
    await expect.poll(() => observed.assets.some(({ body }) => body.includes(overviewMarker))).toBe(true);
    await expect(page.locator('.studio-boot')).toBeVisible();
    await expect(page.locator('.event-shell')).toHaveCount(0);
    expect(requests.map(({ path }) => path)).toEqual(['/api/auth/session']);

    initialSession.resolve();
    await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
    expect(unexpected).toEqual([]);
    expect(requests.map(({ path }) => path)).toEqual(['/api/auth/session']);
    await page.getByPlaceholder('Email', { exact: true }).fill(user.email);
    await page.getByRole('button', { name: 'Continue with email', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible();
    expect(unexpected).toEqual([]);
    await expect(page.locator('.event-shell')).toHaveCount(0);
    await page.getByLabel('Six-digit verification code', { exact: true }).fill('123456');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect.poll(() => requests.some(({ path }) => path === '/api/auth/verify')).toBe(true);
    expect(unexpected).toEqual([]);
    await expect(page.locator('.event-shell')).toHaveCount(0);

    verification.resolve();
    await expect(page.locator('.event-shell')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
    await expect.poll(() =>
      ['/api/workspace', '/api/accounts', '/api/status', '/api/generate'].every((path) =>
        requests.some((request) => request.path === path && request.authenticated),
      ),
    ).toBe(true);
    expect(unexpected).toEqual([]);
    expect(errors).toEqual([]);
    for (const path of ['/api/workspace', '/api/accounts', '/api/status', '/api/generate'])
      expect(requests.some((request) => request.path === path && request.authenticated)).toBe(true);
    expect(requests.filter(({ path, authenticated: accepted }) =>
      !accepted && !['/api/auth/session', '/api/auth/sign-in', '/api/auth/verify'].includes(path),
    )).toEqual([]);
  } finally {
    initialSession.resolve();
    verification.resolve();
  }
});

test('aborted shell imports have an observable recovery action', async ({ page }) => {
  const fixtures = privateResponses();
  const unexpected = [];
  let blockShell = true;
  let aborted = 0;
  await page.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (blockShell && (
      url.pathname.endsWith('/components/studio/main.tsx') ||
      /\/main-[^/]+\.js$/.test(url.pathname)
    )) {
      aborted += 1;
      return route.abort();
    }
    if (url.pathname === '/api/auth/session') return route.fulfill({ json: { user } });
    if (url.pathname.startsWith('/api/')) {
      if (request.method() !== 'GET' || !(url.pathname in fixtures)) {
        unexpected.push(`${request.method()} ${url.pathname}`);
        return route.fulfill({ status: 503, json: { error: 'Unmocked startup request blocked.' } });
      }
      return route.fulfill({ json: fixtures[url.pathname] });
    }
    return route.continue();
  });
  await page.goto('/#studio', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Studio could not load', exact: true })).toBeVisible();
  expect(aborted).toBeGreaterThan(0);
  await expect(page.locator('.event-shell')).toHaveCount(0);
  blockShell = false;
  await page.getByRole('button', { name: 'Reload Studio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible({ timeout: 3000 });
  expect(unexpected).toEqual([]);
});

test('the authenticated shell waits for its first stylesheet preload', async ({ page }) => {
  const stylesheet = Promise.withResolvers();
  const authentication = Promise.withResolvers();
  const observed = observedAssets(page);
  const fixtures = privateResponses();
  const requests = [];
  let held = false;
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (
      url.pathname.endsWith('/app/studio-theme.css') ||
      /\/(?:main|studio-theme)[.-][^/]+\.css$/.test(url.pathname)
    ) {
      held = true;
      await stylesheet.promise;
      return route.continue();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    requests.push(url.pathname);
    if (url.pathname === '/api/auth/session') {
      await authentication.promise;
      return route.fulfill({ json: { user } });
    }
    if (request.method() === 'GET' && url.pathname in fixtures)
      return route.fulfill({ json: fixtures[url.pathname] });
    return route.fulfill({ status: 503, json: { error: 'Unmocked startup request blocked.' } });
  });
  try {
    await page.goto('/#studio', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => held).toBe(true);
    await expect.poll(() => requests.includes('/api/auth/session')).toBe(true);
    await expect.poll(() =>
      observed.scriptsInFlight.size === 0 &&
      observed.assets.some(({ body }) => body.includes(shellMarker)) &&
      observed.assets.some(({ body }) => body.includes(overviewMarker)),
    ).toBe(true);
    const sessionResponse = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/auth/session',
    );
    authentication.resolve();
    await sessionResponse;
    await page.evaluate(() => new Promise((complete) => requestAnimationFrame(() => requestAnimationFrame(complete))));
    await expect(page.locator('.event-shell')).toHaveCount(0);
    expect(requests).toEqual(['/api/auth/session']);
    stylesheet.resolve();
    await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  } finally {
    authentication.resolve();
    stylesheet.resolve();
  }
});
