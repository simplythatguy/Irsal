import { test, expect } from '@playwright/test';
import { installStudio, screen, eventId } from './fixture.mjs';

test('manual Undo keeps the visible composer and sends that exact text', async ({
  page,
}, testInfo) => {
  await installStudio(page);
  await screen(page, '#design/' + eventId);
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await composer.fill('Old draft');
  await page.locator('.event-poster-title .editable-title').dblclick();
  const title = page.getByRole('textbox', { name: 'Rename poster' });
  await title.fill('Renamed poster');
  await title.press('Enter');
  await composer.fill('New visible draft');
  await page
    .getByRole('button', { name: 'Poster options', exact: true })
    .click();
  await page.getByRole('menuitem', { name: 'Undo', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.event-poster-title .editable-title')).toHaveText(
    'Dinner announcement',
  );
  await expect(composer).toHaveValue('New visible draft');
  await page.screenshot({
    path: testInfo.outputPath('undo-before-send.png'),
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(composer).toHaveValue('');
  await expect(
    page.getByRole('button', { name: 'Stop assistant', exact: true }),
  ).toHaveCount(0);
  const sent = await page.evaluate(
    (id) =>
      window.__eventQA.events
        .get(id)
        .messages.filter((message) => message.role === 'user')
        .at(-1).text,
    eventId,
  );
  expect(sent).toBe('New visible draft');
  await screen(page, '#chat/' + eventId);
  await expect(
    page
      .getByRole('region', { name: 'Event conversation' })
      .getByText('New visible draft', { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('undo-sent-current-draft.png'),
    fullPage: true,
  });
});

test('Retry activity recovers the receiving event without sending a foreign cursor', async ({
  page,
}, testInfo) => {
  await installStudio(page);
  const secondId = '10000000-0000-4000-8000-000000000011';
  await page.evaluate(
    ({ eventId, secondId }) => {
      const previous = window.fetch.bind(window);
      window.__historyRecoveryReads = [];
      const cursor = btoa(JSON.stringify([1, eventId, '123']));
      let failed = false;
      window.fetch = async (input, init = {}) => {
        const url = new URL(
          typeof input === 'string' ? input : input.url,
          location.href,
        );
        if (
          url.pathname === '/api/studio-agent/runs' &&
          (init.method ?? 'GET') === 'GET'
        ) {
          const id = url.searchParams.get('eventId'),
            before = url.searchParams.get('before');
          window.__historyRecoveryReads.push({ eventId: id, before });
          if (id === eventId)
            return Response.json({
              eventId: id,
              entries: [],
              nextCursor: cursor,
            });
          if (id === secondId) {
            if (before)
              return Response.json(
                { error: 'Invalid assistant history cursor.' },
                { status: 400 },
              );
            if (!failed) {
              failed = true;
              return Response.json(
                { error: 'Temporary outage.' },
                { status: 503 },
              );
            }
            return Response.json({
              eventId: id,
              entries: [],
              nextCursor: null,
            });
          }
        }
        return previous(input, init);
      };
    },
    { eventId, secondId },
  );
  await screen(page, '#chat/' + eventId);
  await expect(
    page.getByRole('button', { name: 'Load earlier activity', exact: true }),
  ).toBeVisible();
  await screen(page, '#chat/' + secondId);
  const retry = page.getByRole('button', {
    name: 'Retry activity',
    exact: true,
  });
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(
    await page.evaluate(
      (id) =>
        window.__historyRecoveryReads.filter((read) => read.eventId === id),
      secondId,
    ),
  ).toEqual([
    { eventId: secondId, before: null },
    { eventId: secondId, before: null },
  ]);
  await page.screenshot({
    path: testInfo.outputPath('activity-retry-recovered.png'),
    fullPage: true,
  });
});
