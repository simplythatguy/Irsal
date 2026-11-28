import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// Running work that leaves Chat's view appears in the top-right Running
// panel, row by row, and leaves it when back on screen or finished.
const evidence = 'work/running-activity/evidence';
for (const width of [1440, 390])
  test(`running subagents follow the organizer off screen at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mkdir(evidence, { recursive: true });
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
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open subagent Plan review' }),
    ).toBeVisible();
    const panel = page.getByRole('complementary', {
      name: 'Running in the background',
    });
    // Both subagents are on screen in Chat: nothing to show.
    await expect(panel).toHaveCount(0);
    await screen(page, '#event/' + eventId + '/plan');
    // Phones start with a compact pill; expand it.
    const header = panel.getByRole('button', { name: /^Running/ });
    await expect(header).toBeVisible();
    if ((await header.getAttribute('aria-expanded')) === 'false') {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${evidence}/plan-collapsed-${width}.png` });
      await header.click();
    }
    await expect(panel.getByRole('button', { name: 'Show Plan review in Chat' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Show Guest review in Chat' })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${evidence}/plan-${width}.png` });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${evidence}/plan-dark-${width}.png` });
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    // Opening a row returns to Chat with that row in view, and it leaves.
    await panel.getByRole('button', { name: 'Show Plan review in Chat' }).click();
    await expect(
      page.getByRole('button', { name: 'Open subagent Plan review' }),
    ).toBeInViewport();
    await expect(panel.getByRole('button', { name: 'Show Plan review in Chat' })).toHaveCount(0);
    // While the Chat panel is open, off-screen work lists under its header, never over the screen.
    await expect(page.locator('main.studio-workspace > .running-activity')).toHaveCount(0);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${evidence}/chat-subagents-${width}.png` });
    await page.evaluate(() => window.__agentQA.release());
    await expect(panel).toHaveCount(0);
  });
