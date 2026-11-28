import { test, expect } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { installStudio, screen, eventId } from './fixture.mjs';

for (const width of [390, 1440]) test(`Event readiness shows actionable and unverified states at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => {
    const fallback = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = new URL(typeof input === 'string' ? input : input.url, location.origin).pathname;
      if (path.endsWith('/readiness')) return Response.json({
        eventId: '10000000-0000-4000-8000-000000000010', revisions: { event: 1, registration: 1, ticketing: 1, plan: 1 }, publicSlug: null,
        checks: [
          { id: 'details', label: 'Event details', status: 'ready', detail: 'Required event facts are saved.', destination: 'details' },
          { id: 'page', label: 'Public page', status: 'attention', detail: 'Private details differ from the published page.', destination: 'form' },
          { id: 'email', label: 'Ticket email and recovery', status: 'unverified', detail: 'Email delivery is not configured.', destination: 'communications' },
        ],
      });
      return fallback(input, init);
    };
  });
  await screen(page, '#guests/' + eventId);
  // Phones show one More: the Guests actions join the header's menu.
  await page.getByRole('button', { name: width > 640 ? 'More guest actions' : 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Check-in setup', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Event readiness' });
  await expect(dialog.getByText('Needs attention', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Not verified', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Open guest page' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await mkdir('work/feature-program/evidence', { recursive: true });
  await page.screenshot({ path: `work/feature-program/evidence/readiness-${width}.png`, fullPage: true });
  await dialog.getByRole('button', { name: 'Review page', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Event page', level: 1 })).toBeVisible();
});
