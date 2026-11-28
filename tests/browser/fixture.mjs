import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';

export const eventId = '10000000-0000-4000-8000-000000000010';
export async function installStudio(page) {
  // Only this isolated browser sees the synthetic session. Every real API and
  // external request is blocked; fixture handlers keep all mutations in memory.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      return route.abort();
    if (url.pathname === '/api/auth/session')
      return route.fulfill({
        json: {
          user: {
            id: 'fixture-only',
            email: 'fixture@example.test',
            workosId: 'fixture-only',
          },
        },
      });
    if (
      url.pathname === '/api/auth/profile' &&
      route.request().method() === 'GET'
    )
      return route.fulfill({
        json: {
          firstName: 'Taylor',
          email: 'fixture@example.test',
          mfaEnabled: false,
          avatarUrl: null,
        },
      });
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({
        status: 503,
        json: { error: 'Unmocked API blocked by the UI fixture.' },
      });
    return route.continue();
  });
  await page.goto('/');
  for (const file of [
    'studio-ui-browser.js',
    'studio-redesign-browser.js',
    'event-operations-browser.js',
  ])
    await page.evaluate(
      await readFile(new URL('../fixtures/' + file, import.meta.url), 'utf8'),
    );
}
export async function screen(page, hash) {
  await page.evaluate((value) => {
    location.hash = value;
  }, hash);
  await expect(page.locator('.event-shell')).toBeVisible();
}
export async function fillDateField(locator, value) {
  await locator.click();
  const popup = locator.page().locator('.studio-date-popup');
  const input = popup.getByRole('textbox');
  await input.fill(value);
  await input.press('Enter');
  await expect(popup).toHaveCount(0);
}
// Sheets and dialogs slide in (300 ms, docs/DESIGN-SYSTEM.md → Motion), so the box is measured
// once it has come to rest rather than in the frame it first appears.
export async function expectInViewport(locator) {
  await expect(locator).toBeVisible();
  const viewport = locator.page().viewportSize();
  await expect(async () => {
    const bounds = await locator.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
  }).toPass({ timeout: 2000 });
}
