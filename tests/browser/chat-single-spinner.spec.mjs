import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    test(`a running poster tool shares one Chat spinner at ${width}px ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme });
      await installStudio(page);
      await page.evaluate(() => {
        const qa = window.__eventQA;
        qa.generationDelay = 100;
        qa.nextAgent = {
          tool: 'generate_poster',
          args: {
            mode: 'new_idea',
            instruction: 'Try a fresh poster design.',
            sourceCanvasId: null,
            format: null,
          },
        };
        const fixtureFetch = window.fetch.bind(window);
        window.fetch = async (input, init = {}) => {
          const url = new URL(
            typeof input === 'string' ? input : input.url,
            location.href,
          );
          if (url.pathname === '/api/generate' && init.method === 'POST')
            await new Promise((resolve) => {
              window.__releasePosterSubmission = resolve;
            });
          return fixtureFetch(input, init);
        };
      });
      await screen(page, '#chat/' + eventId);
      await page
        .getByRole('textbox', { name: 'Message Irsal' })
        .fill('Try a fresh poster design.');
      await page
        .getByRole('button', { name: 'Send message', exact: true })
        .click();
      const conversation = page.getByRole('region', {
        name: 'Event conversation',
      });
      const tool = conversation.locator('.agent-tool[data-status="running"]');
      await expect(tool).toBeVisible();
      await expect(tool).toContainText('Preparing your poster');
      await expect
        .poll(() =>
          page.evaluate(() => typeof window.__releasePosterSubmission),
        )
        .toBe('function');
      await expect(conversation.locator('.animate-spin')).toHaveCount(1);
      await tool.locator('summary').click();
      await expect(tool).toContainText('Waiting for the native action');
      await expect(conversation.locator('.animate-spin')).toHaveCount(1);
      await page.evaluate(() => window.__releasePosterSubmission());
      await expect(
        conversation.getByText('Your new poster is ready.', { exact: true }),
      ).toBeVisible();
      await expect(conversation.locator('.animate-spin')).toHaveCount(0);
    });
  }
}

for (const width of [1440, 390])
  test(`a working subagent shows one spinner at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await installStudio(page);
    await page.evaluate(
      await readFile(
        new URL('../fixtures/studio-agent-browser.js', import.meta.url),
        'utf8',
      ),
    );
    await screen(page, '#chat/' + eventId);
    await page
      .getByRole('textbox', { name: 'Message Irsal' })
      .fill('Review the plan and guests using subagents.');
    await page
      .getByRole('button', { name: 'Send message', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Open subagent Plan review', exact: true })
      .click();
    const conversation = page.getByRole('region', {
      name: 'Subagent conversation: Plan review',
    });
    await expect(
      conversation.getByRole('button', { name: 'Stop subagent', exact: true }),
    ).toBeVisible();
    await expect(conversation.locator('.animate-spin')).toHaveCount(1);
    await expect(conversation.getByRole('status')).toHaveText(
      /^(Thinking|Working)$/,
    );
    await page.evaluate(() => window.__agentQA.release());
    await expect(conversation.locator('.animate-spin')).toHaveCount(0);
    await expect(conversation.getByRole('status')).toHaveText('Completed');
  });
