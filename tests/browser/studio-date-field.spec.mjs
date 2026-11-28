import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen, fillDateField, expectInViewport } from './fixture.mjs';
import { prepareShareMedia } from './studio-share-fixture.mjs';

async function install(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
}

test('typed dates remain drafts until Save, reject impossible days and clear optional values', async ({ page }) => {
  await install(page);
  await screen(page, `#plan/${eventId}?view=checklist`);
  await page.getByRole('button', { name: 'Edit Book venue', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Due date', exact: true }).click();
  const popup = page.locator('.studio-date-popup');
  const input = popup.getByRole('textbox');
  await input.fill('February 30, 2026');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(popup).toBeVisible();
  await input.fill('October 24, 2026');
  await input.press('Enter');
  await expect(popup).toHaveCount(0);
  await expect(dialog).toBeVisible();
  expect(await page.evaluate((id) => window.__operationsQA.plans.get(id).plan.tasks[0].due, eventId)).toBe('2026-10-11');
  await expect(dialog.getByRole('button', { name: 'Due date', exact: true })).toHaveText('Sat, Oct 24, 2026');
  await dialog.getByRole('button', { name: 'Due date', exact: true }).click();
  await page.locator('.studio-date-popup').getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Due date', exact: true })).toHaveText('Choose date');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate((id) => window.__operationsQA.plans.get(id).plan.tasks[0].due, eventId)).toBe(null);
});

test('exact off-grid times survive saving and the time list supports arrow keys', async ({ page }) => {
  await install(page);
  await screen(page, `#plan/${eventId}?view=run-of-show`);
  await page.getByRole('button', { name: /^Evening session Ends/ }).click();
  const dialog = page.getByRole('dialog');
  await fillDateField(dialog.getByRole('button', { name: 'Start time', exact: true }), '6:07 PM');
  await dialog.getByRole('button', { name: 'Start time', exact: true }).click();
  const selected = page.locator('.studio-time-list button[aria-pressed="true"]');
  await expect(selected).toHaveText('6:07 PM');
  await selected.focus();
  await selected.press('ArrowDown');
  await expect(page.locator('.studio-time-list button:focus')).toHaveText('6:15 PM');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Start time', exact: true })).toHaveText('6:15 PM');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  expect(await page.evaluate((id) => window.__operationsQA.plans.get(id).plan.agenda[0].time, eventId)).toBe('18:15');
});

test('ticket date fields stack on a narrow phone and show their complete value', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await install(page);
  await screen(page, `#guests/${eventId}?view=tickets`);
  await page.getByRole('button', { name: 'Add ticket', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const opens = dialog.getByRole('button', { name: 'Registration opens', exact: true });
  const closes = dialog.getByRole('button', { name: 'Registration closes', exact: true });
  const a = await opens.boundingBox();
  const b = await closes.boundingBox();
  expect(b.y).toBeGreaterThan(a.y + a.height);
  await fillDateField(opens, 'Oct 24, 2036 6:30 PM');
  await expect(opens).toContainText('6:30 PM');
  expect(await opens.locator('span').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

for (const theme of ['light', 'dark']) {
  test(`Share schedule shows the complete datetime at 320px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date('2036-10-17T18:00:00Z'));
    await install(page);
    await prepareShareMedia(page);
    await screen(page, `#publish/${eventId}`);
    await page.getByRole('button', { name: 'Select Instagram account Northstar · Edmonton', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Schedule this post', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Schedule this post', exact: true });
    const publishAt = dialog.getByRole('button', { name: 'Publish at', exact: true });
    for (const period of ['AM', 'PM']) {
      await fillDateField(publishAt, `Oct 18, 2036 12:55 ${period}`);
      await expect(publishAt).toContainText(`Oct 18, 2036 · 12:55 ${period}`);
      await expectInViewport(dialog);
      const geometry = await publishAt.evaluate((button) => {
        const label = button.querySelector('span');
        const bounds = label.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(label);
        return {
          height: target.height,
          iconWidth: button.querySelector('svg').getBoundingClientRect().width,
          textFits: [...range.getClientRects()].every((line) =>
            line.left >= bounds.left - 0.5 && line.right <= bounds.right + 0.5 &&
            line.top >= target.top && line.bottom <= target.bottom),
        };
      });
      expect(geometry.textFits, `The complete ${period} datetime must be visible before scheduling.`).toBe(true);
      expect(geometry.height).toBeGreaterThanOrEqual(44);
      expect(geometry.iconWidth).toBeGreaterThanOrEqual(15);
    }
  });
}

for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) {
  test(`calendar and time popup fits at ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await install(page);
    await screen(page, `#plan/${eventId}?view=overview&panel=event-details&section=details`);
    const dialog = page.getByRole('region', { name: 'Details', exact: true });
    const start = dialog.getByRole('button', { name: 'Start date and time', exact: true });
    await start.click();
    const popup = page.locator('.studio-date-popup');
    await expectInViewport(popup);
    expect(await popup.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    for (const day of await popup.locator('[data-day]').all()) await expectInViewport(day);
    await expect(popup.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
    await expect(popup.getByRole('textbox')).toBeFocused();
    await popup.getByRole('textbox').fill('Oct 25, 2036 6:30 PM');
    await popup.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(popup).toHaveCount(0);
    await expect(start).toContainText('Sat 25 Oct 2036');
    await expect(start).toContainText('6:30 PM');
    await expect(dialog).toBeVisible();
    await start.click();
    await page.keyboard.press('Escape');
    await expect(start).toBeFocused();
    await expect(dialog).toBeVisible();
  });
}
