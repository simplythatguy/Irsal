import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const [baseline, candidate, output = 'work/studio-startup-results.json'] =
  process.argv.slice(2);
for (const value of [baseline, candidate]) {
  const url = new URL(value);
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/'
  )
    throw Error('Pass two local built Worker origins, without a path.');
}
if (!resolve(output).startsWith(resolve('work') + '/'))
  throw Error('Keep browser evidence under ignored work/.');
await mkdir(resolve(output, '..'), { recursive: true });
const browser = await chromium.launch({ headless: true });
const result = {
  method:
    'Five alternating fresh Chromium contexts per build/profile. Built local Workers; same synthetic empty workspace/session and zero-latency API fixtures. No provider or database calls. Studio ready is the visible Events heading after hash navigation, measured through the next paint. Browser transfer is recorded separately from gzip graph budgets.',
  samples: [],
};
try {
  for (const profile of [
    { name: 'desktop', width: 1440, height: 900, cpu: 1 },
    { name: 'phone-lab', width: 390, height: 844, cpu: 4 },
  ]) {
    for (let round = 0; round < 5; round++) {
      const builds = [
        { label: 'baseline', origin: baseline },
        { label: 'candidate', origin: candidate },
      ];
      if (round % 2) builds.reverse();
      for (const build of builds) {
        const context = await browser.newContext({ viewport: profile });
        const page = await context.newPage();
        const errors = [],
          apiReads = [],
          blocked = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', async (route) => {
          const request = route.request(),
            url = new URL(request.url());
          if (url.origin !== new URL(build.origin).origin) return route.abort();
          if (!url.pathname.startsWith('/api/')) return route.continue();
          if (request.method() !== 'GET') {
            blocked.push(`${request.method()} ${url.pathname}`);
            return route.fulfill({
              status: 409,
              json: { error: 'Benchmark writes are blocked.' },
            });
          }
          apiReads.push(url.pathname);
          const fixtures = {
            '/api/voice/session': { available: false },
            '/api/auth/profile': {
              firstName: 'Fixture',
              email: 'fixture@example.test',
              mfaEnabled: false,
              avatarUrl: null,
            },
            '/api/auth/session': {
              user: {
                id: 'fixture-only',
                email: 'fixture@example.test',
                workosId: 'fixture-only',
              },
            },
            '/api/workspace': { campaigns: [], designs: [], teams: [] },
            '/api/status': {
              ai: false,
              copywriting: false,
              social: true,
              publishing: false,
              socialProvider: 'zernio',
              socialSandbox: true,
              workspace: 'fixture-only',
            },
            '/api/accounts': {
              provider: 'zernio',
              configured: true,
              publishing: false,
              sandbox: true,
              accounts: [],
            },
            '/api/generate': { jobs: [] },
            '/api/publish': { deliveries: [], nextCursor: null },
            '/api/social/analytics': {
              posts: [],
              accounts: [],
              nextCursor: null,
              refreshing: false,
              sandbox: true,
            },
            '/api/social/inbox': {
              accounts: [],
              conversations: [],
              warnings: [],
              nextCursor: null,
            },
          };
          if (!(url.pathname in fixtures)) blocked.push(`GET ${url.pathname}`);
          return route.fulfill({
            status: url.pathname in fixtures ? 200 : 503,
            json: fixtures[url.pathname] ?? { error: 'Unmocked API blocked.' },
          });
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
        await page.goto(build.origin, { waitUntil: 'networkidle' });
        const timing = await page.evaluate(
          () =>
            new Promise((complete, reject) => {
              performance.clearResourceTimings();
              const start = performance.now();
              let frame;
              const timeout = setTimeout(() => {
                cancelAnimationFrame(frame);
                reject(Error('Studio did not render the fixture Overview.'));
              }, 30000);
              const ready = () => {
                const heading = document.querySelector(
                  '.event-shell .event-home h1',
                );
                if (
                  heading?.textContent !== 'Events' ||
                  !heading.getClientRects().length
                ) {
                  frame = requestAnimationFrame(ready);
                  return;
                }
                requestAnimationFrame(() => {
                  clearTimeout(timeout);
                  const js = performance
                    .getEntriesByType('resource')
                    .filter((entry) =>
                      new URL(entry.name).pathname.endsWith('.js'),
                    );
                  complete({
                    readyMs: performance.now() - start,
                    scriptRequests: js.length,
                    scriptTransferBytes: js.reduce(
                      (sum, entry) => sum + entry.transferSize,
                      0,
                    ),
                    scriptDecodedBytes: js.reduce(
                      (sum, entry) => sum + entry.decodedBodySize,
                      0,
                    ),
                    scripts: js.map((entry) => new URL(entry.name).pathname),
                  });
                });
              };
              location.hash = 'studio';
              frame = requestAnimationFrame(ready);
            }),
        );
        const sample = {
          profile: profile.name,
          cpu: profile.cpu,
          round,
          build: build.label,
          ...timing,
          errors,
          apiReads,
          blocked,
        };
        result.samples.push(sample);
        await writeFile(output, JSON.stringify(result, null, 2) + '\n');
        console.log(
          JSON.stringify({
            ...sample,
            scripts: undefined,
            apiReads: undefined,
          }),
        );
        await context.close();
        if (errors.length || blocked.length)
          throw Error(
            'Invalid benchmark sample: inspect errors/blocked requests.',
          );
      }
    }
  }
} finally {
  await browser.close();
}
