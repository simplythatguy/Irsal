import { expect, test } from '@playwright/test';
import { publicAttendeeEvent } from '../fixtures/public-attendee-browser.mjs';
import { installPublic } from './public-fixture.mjs';

// 8:00 PM daylight time in Edmonton, which the simulated server reads with standard-time rules.
const event = { ...structuredClone(publicAttendeeEvent), startsAt: '2027-07-10T02:00:00Z', endsAt: null };

test.use({ timezoneId: 'Asia/Tokyo' });

test('the public event page hydrates markup a server rendered under other zone rules', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await installPublic(page, { event });
  // A fresh dev server optimizes react-dom/server on first import; reload onto one React copy.
  await page.goto('/contact');
  await page.evaluate(() => import('/tests/browser/public-hydration-harness.mjs')).catch(() => {});
  // Let the optimizer's own reload finish before requesting another navigation.
  await page.waitForLoadState('networkidle');
  await page.reload();
  await page.waitForLoadState('networkidle');
  const result = await page.evaluate(
    async (event) => (await import('/tests/browser/public-hydration-harness.mjs')).hydratePublicPage(event, { 'America/Edmonton': 'Etc/GMT+7' }),
    event,
  );
  // Date lines break before " · ", never after it (wrapBeforeSeparators), so a no-break space follows it.
  const line = 'Friday 9 July 2027 ·\u00a07:00 PM';
  expect(result.server).toEqual([line, 'Dinner with neighbours\n' + line]);
  expect(result.errors).toEqual([]);
  expect(errors.filter((text) => /hydrat/i.test(text))).toEqual([]);
  // After hydration the browser's own rules apply and the zone is named for a Tokyo viewer.
  await expect(page.locator('#hydration-harness .ep-date')).toHaveText('Friday 9 July 2027 · 8:00 PM MDT');
});
