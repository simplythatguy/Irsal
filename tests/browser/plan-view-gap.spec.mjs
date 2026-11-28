import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// Every Plan view starts its first box 32px under the tabs (docs/DESIGN-SYSTEM.md), so switching
// views never moves the content.
for (const width of [1440, 390])
  test(`every Plan view starts 32px under the tabs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installStudio(page);
    await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
    await screen(page, `#event/${eventId}`);
    for (const view of ['checklist', 'run-of-show', 'budget', 'notes']) {
      await page.evaluate((value) => {
        location.hash = value;
      }, `#event/${eventId}/plan?view=${view}`);
      const panel = page.locator('#event-plan-panel > section').first();
      await expect(panel).toBeVisible();
      await page.waitForTimeout(150);
      const gap = await panel.evaluate((section) => {
        const tabs = document.querySelector('.event-plan-page .event-product-tabs').getBoundingClientRect().bottom;
        const first = [...section.children].find((child) => !child.matches('.sr-only') && child.getBoundingClientRect().height > 0);
        return Math.round(first.getBoundingClientRect().top - tabs);
      });
      expect(gap, view).toBe(32);
    }
  });
