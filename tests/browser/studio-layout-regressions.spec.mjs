import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

for (const hasTouch of [false, true]) {
  test.describe(hasTouch ? 'Touch top bar' : 'Pointer top bar', () => {
    test.use({ hasTouch });
    for (const width of [660, 800, 1100, 1440]) {
      test(`top bar actions stay in place across screens at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await installStudio(page);
        await screen(page, '#event/' + eventId + '/plan');
        const header = page.locator('.studio-header');
        const create = header.getByRole('button', { name: 'New event', exact: true });
        const inbox = header.getByRole('link', { name: /^Inbox/ });
        await expect(create).toBeVisible();
        const before = await create.boundingBox();
        const inboxBefore = await inbox.boundingBox();
        for (const hash of ['#inbox?view=activity', '#settings', '#event/' + eventId + '/poster', '#events']) {
          await screen(page, hash);
          await expect.poll(async () => (await inbox.boundingBox()).x).toBe(inboxBefore.x);
          if (hash === '#events') {
            await expect(create).toHaveCount(0);
            await expect(page.locator('.studio-home').getByRole('button', { name: 'New event', exact: true })).toBeVisible();
            continue;
          }
          await expect.poll(async () => (await create.boundingBox()).x).toBe(before.x);
          const bounds = await create.boundingBox();
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        }
      });
    }
  });
}

for (const width of [320, 390, 600]) {
  test(`budget costs show planned, actual and status without horizontal scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installStudio(page);
    await screen(page, '#plan/' + eventId + '?view=budget');
    const row = page.getByRole('button', { name: /Garden Hall.*Planned.*Actual.*Paid/ });
    await expect(row).toBeVisible();
    const cells = await row.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [...element.children].map((child) => {
        const cell = child.getBoundingClientRect();
        return { inside: cell.left >= bounds.left && cell.right <= bounds.right, visible: child.checkVisibility() };
      });
    });
    expect(cells.every((cell) => cell.inside && cell.visible)).toBe(true);
    await row.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByLabel('Cost', { exact: true })).toHaveValue('Garden Hall');
  });
}
