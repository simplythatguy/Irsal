import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const evidence = 'work/redesign-shots/a/home-past';

for (const width of [320, 390, 768, 1440]) {
  for (const theme of ['light', 'dark']) {
    test(`Home lists events by day with Past collapsed at ${width}px ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 960 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await installStudio(page);
      await screen(page, '#events');
      const home = page.getByRole('region', { name: 'Events', exact: true });
      await expect(home.getByRole('heading', { name: 'Events', level: 1 })).toBeVisible();
      const past = home.getByRole('region', { name: 'Past events' });
      const toggle = past.getByRole('button', { name: /^Past \(\d+\)$/ });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      const settled = past.getByRole('link', { name: /September Volunteer Welcome/ });
      await expect(settled).toBeHidden();
      await expect(home.getByRole('button', { name: /^Reopen/ })).toHaveCount(0);
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(settled).toBeVisible();
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/home-${width}-${theme}.png` });
      const box = await settled.boundingBox();
      if (width <= 640) expect(box.height).toBeGreaterThanOrEqual(44);
      await settled.click();
      await expect(page).toHaveURL(/#event\/[^/?]+$/);
    });
  }
}

test('a past event reopens from its event page More menu', async ({ page }) => {
  await installStudio(page);
  await screen(page, '#events');
  const past = page.getByRole('region', { name: 'Past events' });
  await past.getByRole('button', { name: /^Past/ }).click();
  await past.getByRole('link', { name: /September Volunteer Welcome/ }).click();
  await expect(page).toHaveURL(/#event\//);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Reopen' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const event = [...window.__eventQA.events.values()].find((item) => item.name === 'September Volunteer Welcome');
        return event.lifecycle.settlement;
      }),
    )
    .toBe('active');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('region', { name: 'Past events' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /September Volunteer Welcome/ })).toBeVisible();
});

test('Mod+K opens the Studio palette in place; Home keeps its own list filter', async ({ page }) => {
  await installStudio(page);
  await screen(page, '#event/' + eventId + '/manage');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/manage$'));
  const palette = page.getByRole('combobox', { name: 'Search events, guests, tools and settings' });
  await expect(palette).toBeFocused();
  await palette.fill('zzzz-no-match');
  await expect(page.getByRole('status').filter({ hasText: 'No results' })).toBeVisible();
  await page.keyboard.press('Escape');
  await screen(page, '#events');
  await page.getByRole('button', { name: 'Filter events, All organizations' }).click();
  await page.getByRole('menuitem', { name: 'Filter by name' }).click();
  await page.getByRole('textbox', { name: 'Filter events' }).fill('zzzz-no-match');
  await expect(page.getByText('No matching events')).toBeVisible();
});

test("Home's organization and name filters are one control", async ({ page }) => {
  await installStudio(page);
  await screen(page, '#events');
  const tools = page.locator('.studio-home-tools');
  await expect(tools.getByRole('button')).toHaveCount(2);
  await tools.getByRole('button', { name: 'Filter events, All organizations' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['All organizations', 'Northstar', 'Community Arts & Culture Association', 'Filter by name']);
  await page.getByRole('menuitem', { name: 'Filter by name' }).click();
  const field = page.getByRole('textbox', { name: 'Filter events' });
  await expect(field).toBeFocused();
  await field.fill('zzzz-no-match');
  await expect(page.getByText('No matching events')).toBeVisible();
  await page.getByRole('button', { name: 'Close filter' }).click();
  await expect(field).toHaveCount(0);
  await expect(page.getByText('No matching events')).toHaveCount(0);
});
