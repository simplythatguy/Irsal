import { test, expect } from '@playwright/test';
import { installPublic } from './public-fixture.mjs';
import { publicDirectoryFeed } from '../fixtures/public-attendee-browser.mjs';

const cards = (page) => page.locator('.discovery-event');
const titles = (page) =>
  page
    .locator('.discovery-event h2')
    .evaluateAll((nodes) => nodes.map((node) => node.textContent));
const end = (page) =>
  page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

async function feed(page, { fail = () => false } = {}) {
  return installPublic(page, {
    directory: async (url, route) => {
      if (fail(url)) {
        await route.fulfill({
          status: 503,
          json: { error: 'Fixture page unavailable.' },
        });
        return null;
      }
      return publicDirectoryFeed(url);
    },
  });
}

test('Scrolling appends cursor pages without duplicates or a pager, announces them and keeps focus', async ({
  page,
}) => {
  const observed = await feed(page);
  await page.goto('/events?page=3');
  await expect(cards(page)).toHaveCount(24);
  expect(new URL(page.url()).searchParams.has('page')).toBe(false);
  for (const name of ['Previous', 'Next'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(
      0,
    );
  await expect(page.getByText(/^Page \d+$/)).toHaveCount(0);
  const lastLink = page.getByRole('link', {
    name: 'View Pixel Jam',
    exact: true,
  });
  // Keyboard focus reaching the last row is enough to load the next page.
  await lastLink.focus();
  await expect(cards(page)).toHaveCount(48);
  await expect(lastLink).toBeFocused();
  await expect(page.locator('.discovery-results output.sr-only')).toHaveText(
    '24 more events',
  );
  await end(page);
  await expect(cards(page)).toHaveCount(66);
  await expect(page.locator('.discovery-results output.sr-only')).toHaveText(
    '18 more events',
  );
  const names = await titles(page);
  expect(new Set(names).size).toBe(66);
  await end(page);
  await page.waitForTimeout(300);
  await expect(cards(page)).toHaveCount(66);
  await expect(page.locator('.discovery-more')).toHaveCount(0);
  const requests = observed.discovery.map(
    (query) => new URLSearchParams(query),
  );
  expect(requests.map((query) => query.get('page'))).toEqual(['1', '2', '3']);
  expect(requests.map((query) => query.get('after'))).toEqual([
    null,
    'seek-24',
    'seek-48',
  ]);
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Save Pixel Jam', exact: true }),
  ).toBeFocused();
  expect(observed.blocked).toEqual([]);
});

test('A new search or filter starts again from the first page and ignores the earlier list', async ({
  page,
}) => {
  const observed = await feed(page);
  await page.goto('/events');
  await expect(cards(page)).toHaveCount(24);
  await end(page);
  await expect(cards(page)).toHaveCount(48);
  await page.getByRole('button', { name: /^Filters(?:,|$)/ }).click();
  const panel = page.getByRole('dialog', { name: 'Filters', exact: true });
  await panel.getByRole('radio', { name: 'Free tickets', exact: true }).click();
  await panel.getByRole('button', { name: 'Apply filters' }).click();
  await expect(cards(page)).toHaveCount(24);
  const last = new URLSearchParams(observed.discovery.at(-1));
  expect(last.get('price')).toBe('free');
  expect(last.get('page')).toBe('1');
  expect(last.get('after')).toBe(null);
  expect(new URL(page.url()).search).toBe('?price=free');
});

test('Back from an event returns to the same position with every loaded page and no refetch', async ({
  page,
}) => {
  const observed = await feed(page);
  await page.goto('/events');
  await expect(cards(page)).toHaveCount(24);
  await end(page);
  await expect(cards(page)).toHaveCount(48);
  const target = page.getByRole('link', {
    name: 'Hackathon Sunday 2',
    exact: true,
  });
  await target.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  const reads = observed.discovery.length;
  await target.click();
  await expect(page).toHaveURL(/\/e\/feed-/);
  await page.goBack();
  await expect(cards(page)).toHaveCount(48);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
  await expect(target).toBeInViewport();
  await page.waitForTimeout(300);
  expect(observed.discovery.length).toBe(reads);

  await page.reload();
  await expect.poll(() => observed.discovery.length).toBeGreaterThan(reads);
  const revalidated = new URLSearchParams(observed.discovery[reads]);
  expect(revalidated.get('page'), 'a reload revalidates from page one').toBe(
    '1',
  );
  expect(revalidated.get('after')).toBe(null);
});

test('A failed next page keeps the loaded events and shows a quiet Try again that resumes', async ({
  page,
}) => {
  let failing = true;
  await feed(page, {
    fail: (url) => failing && url.searchParams.get('page') === '2',
  });
  await page.goto('/events');
  await expect(cards(page)).toHaveCount(24);
  await end(page);
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(cards(page)).toHaveCount(24);
  await expect(page.locator('.discovery-results output.sr-only')).toHaveText(
    'More events could not load.',
  );
  await retry.press('Enter');
  await expect(retry).toBeFocused();
  failing = false;
  await retry.press('Enter');
  await expect(cards(page)).toHaveCount(48);
  await expect(retry).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Jazz in the Courtyard', exact: true }),
  ).toBeFocused();
});
