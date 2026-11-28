import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

test('late comment acceptance updates a reopened editor before a fresh reply', async ({
  page,
}, testInfo) => {
  await installStudio(page);
  await page.evaluate(() => {
    const prior = window.fetch.bind(window);
    const state = (window.__socialRecovery = {
      writes: [],
      receiptReads: [],
      acceptOriginal: null,
    });
    window.fetch = async (input, init) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        location.href,
      );
      const method =
        init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (url.pathname.startsWith('/api/social/operations/')) {
        state.receiptReads.push(url.pathname);
        return Response.json(
          { error: 'Unexpected receipt check.' },
          { status: 503 },
        );
      }
      if (/^\/api\/publish\/[^/]+\/comments$/.test(url.pathname)) {
        if (method === 'POST') {
          const payload = JSON.parse(init.body);
          state.writes.push(payload);
          const accepted = () =>
            Response.json({
              requestId: payload.requestId,
              status: 'accepted',
              error: null,
            });
          if (state.writes.length === 1)
            return new Promise((resolve) => {
              state.acceptOriginal = () => resolve(accepted());
            });
          return accepted();
        }
        return Response.json({
          comments: [
            {
              id: 'recovery-comment',
              author: 'Simulated guest',
              body: 'Will there be a vegetarian option?',
              postedAt: new Date().toISOString(),
              likes: 0,
              hidden: false,
              attachments: [],
              replies: [],
              actions: {
                token: 'fixture-only-comment-grant',
                reply: true,
                like: false,
                hide: false,
                remove: false,
              },
            },
          ],
          nextPage: null,
          nextCursor: null,
          unavailable: null,
        });
      }
      return prior(input, init);
    };
  });
  await screen(
    page,
    '#analytics/posts?event=' +
      eventId +
      '&post=00000000-0000-4000-8000-000000000003',
  );
  const dialog = page.getByRole('dialog');
  const reply = dialog.getByRole('button', { name: 'Reply', exact: true });
  const input = dialog.getByLabel('Public reply');
  const check = dialog.getByRole('button', {
    name: 'Check action',
    exact: true,
  });
  await dialog.getByRole('button', { name: 'Comments', exact: true }).click();
  await reply.click();
  await input.fill('The original reply');
  await dialog.getByRole('button', { name: 'Send reply', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__socialRecovery.writes.length))
    .toBe(1);
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await dialog.getByRole('button', { name: 'Comments', exact: true }).click();
  await expect(check).toBeVisible();
  await expect(input).toHaveValue('The original reply');
  await expect(input).toBeDisabled();
  expect(await page.evaluate(() => window.__socialRecovery.writes.length)).toBe(
    1,
  );
  await page.screenshot({ path: testInfo.outputPath('pending-restored.png') });

  await page.evaluate(() => window.__socialRecovery.acceptOriginal());
  await expect(reply).toBeVisible();
  await expect(check).toHaveCount(0);
  await expect(input).toHaveCount(0);
  await expect(
    dialog.getByText(/This action has not been confirmed/),
  ).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('late-acceptance-cleared.png'),
  });

  await reply.click();
  await input.fill('A new reply after acceptance');
  await dialog.getByRole('button', { name: 'Send reply', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__socialRecovery.writes.length))
    .toBe(2);
  await expect(reply).toBeVisible();
  const trace = await page.evaluate(() => ({
    writes: window.__socialRecovery.writes,
    receiptReads: window.__socialRecovery.receiptReads,
    unexpectedWrites: window.__eventQA.writes,
  }));
  expect(trace.writes[1].requestId).not.toBe(trace.writes[0].requestId);
  expect(trace.writes.map((write) => write.message)).toEqual([
    'The original reply',
    'A new reply after acceptance',
  ]);
  expect(trace.receiptReads).toEqual([]);
  expect(trace.unexpectedWrites).toEqual([]);
  await testInfo.attach('request-trace', {
    body: JSON.stringify(trace, null, 2),
    contentType: 'application/json',
  });
});
