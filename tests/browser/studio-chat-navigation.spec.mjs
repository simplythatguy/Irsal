import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

async function install(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/studio-agent-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => {
    window.__agentFixtureCall = ({ input, event }) => input.kind === 'start'
      ? {
          status: 'command',
          command: {
            tool: 'navigate_studio', args: { destination: 'plan.budget' },
            eventId: event.id, revision: event.revision,
            userMessageId: input.userMessageId, operationId: crypto.randomUUID(), requiresConfirmation: false,
          },
          continuation: 'fixture-navigation',
        }
      : { status: 'completed', text: input.result.summary, canvasIds: [], backgroundWork: false };
  });
  await screen(page, '#chat/' + eventId);
}

test('an explicit typed request opens the exact subview through the native navigation tool', async ({ page }) => {
  await install(page);
  await page.getByRole('textbox', { name: 'Message Irsal', exact: true }).fill('Open the budget.');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#event/${eventId}/plan\\?view=budget&chat=open$`));
  await expect(page.getByRole('tab', { name: 'Budget', exact: true })).toHaveAttribute('aria-selected', 'true');
  const requests = await page.evaluate(() => window.__agentQA.requests);
  expect(requests.find((request) => request.kind === 'start').capabilities).toContain('navigate_studio');
  await expect.poll(() => page.evaluate(() => window.__agentQA.requests.find((request) => request.kind === 'resume')?.result.status)).toBe('completed');
});

test('a model-created navigation request cannot move the organizer during ordinary work', async ({ page }) => {
  await install(page);
  await page.getByRole('textbox', { name: 'Message Irsal', exact: true }).fill('Summarize my event budget.');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__agentQA.requests.find((request) => request.kind === 'resume')?.result.status)).toBe('unavailable');
  await expect(page).toHaveURL(new RegExp(`#event/${eventId}\\?chat=open$`));
});
