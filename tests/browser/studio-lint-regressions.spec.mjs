import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';
import { prepareShareMedia } from './studio-share-fixture.mjs';

for (const theme of ['light', 'dark']) {
  test(`navigation tooltips and their arrows follow the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/plan');
    const header = page.locator('.studio-header');
    for (const [name, trigger] of [
      ['New event', header.getByRole('button', { name: 'New event', exact: true })],
      ['Inbox', header.getByRole('link', { name: /^Inbox/ })],
      ['Settings', header.getByRole('button', { name: /^Open settings for/ })],
    ]) {
      await trigger.hover();
      const tooltip = page.getByRole('tooltip', { name, exact: true });
      await expect(tooltip).toBeVisible();
      const colors = await tooltip.evaluate(element => ({
        surface: getComputedStyle(element).backgroundColor,
        ink: getComputedStyle(element).color,
        arrow: getComputedStyle(element.querySelector('[data-side]')).backgroundColor,
      }));
      expect(colors.arrow).toBe(colors.surface);
      expect(colors.ink).not.toBe(colors.surface);
    }
    await header.getByRole('button', { name: 'New event', exact: true }).focus();
    await expect(page.getByRole('tooltip', { name: 'New event', exact: true })).toBeVisible();
  });
}

test.describe('Studio date picker accessibility', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('invalid local time retains its description after the calendar closes', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2027-03-14T05:30:00Z') });
    await installStudio(page);
    await prepareShareMedia(page);
    await screen(page, '#publish/' + eventId);
    await page
      .getByRole('button', {
        name: 'Select Instagram account Northstar · Edmonton',
        exact: true,
      })
      .click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page
      .getByRole('button', { name: 'Schedule this post', exact: true })
      .click();
    const trigger = page.getByRole('button', {
      name: 'Publish at',
      exact: true,
    });
    await trigger.click();
    const calendar = page.getByRole('dialog', {
      name: 'Publish at',
      exact: true,
    });
    await expect(calendar).toBeVisible();
    await calendar.getByRole('button', { name: '2:00 AM', exact: true }).click();
    await expect(calendar).toBeHidden();
    await expect(trigger).toHaveAttribute('data-invalid', 'true');
    await expect(trigger).toHaveAccessibleDescription(/This local time is unavailable\. Choose another time\./);
    await trigger.click();
    await expect(calendar.getByRole('alert')).toContainText(
      'This local time is unavailable.',
    );
    await expect(trigger).toHaveAttribute('data-invalid', 'true');
    await page.keyboard.press('Escape');
    await expect(calendar).toBeHidden();
    await expect(trigger).toHaveAccessibleDescription(/This local time is unavailable\. Choose another time\./);
    await expect(
      page.getByRole('button', { name: 'Schedule post', exact: true }),
    ).toBeDisabled();
    expect(
      await page.evaluate(() =>
        window.__eventQA.writes.filter(
          (entry) => entry.path === '/api/publish',
        ),
      ),
    ).toEqual([]);
  });
});

test('Inbox attention retains its description with the tooltip open or closed', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#inbox?view=activity');
  const attention = page.locator('.overview-attention-row').first();
  await expect(attention).toBeVisible();
  await expect(attention).toHaveAccessibleDescription(/Needs attention/);
  await attention.focus();
  await expect(page.getByRole('tooltip').first()).toBeVisible();
  const description = await attention.getAttribute('aria-describedby');
  expect(description).toBeTruthy();
  await expect(
    page.locator('[id=' + JSON.stringify(description) + ']'),
  ).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(attention).toHaveAccessibleDescription(/Needs attention/);
});
