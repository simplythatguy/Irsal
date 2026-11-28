import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import {
  publicDirectoryPage,
  publicEventId,
} from '../fixtures/public-attendee-browser.mjs';
import {
  installPublic,
  expectNoOverflow,
  savedKey,
} from './public-fixture.mjs';

const dinner = (page) =>
  page.getByRole('link', { name: 'Dinner with neighbours', exact: true });
const music = (page) =>
  page.getByRole('link', { name: 'Music in the garden', exact: true });
const filters = (page) => page.getByRole('button', { name: /^Filters(?:,|$)/ });
const panel = (page) =>
  page.getByRole('dialog', { name: 'Filters', exact: true });
const location = (page) =>
  panel(page).getByRole('textbox', { name: 'Location', exact: true });
const apply = (page) =>
  panel(page).getByRole('button', { name: 'Apply filters', exact: true });

test('Discovery exposes only search and Filters, and dismisses draft changes with correct focus', async ({
  page,
}) => {
  const observed = await installPublic(page);
  await page.goto('/events?location=Edmonton');
  await expect(dinner(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Explore events',
  );
  await expect(page.locator('.public-event-brand a')).toHaveCount(1);
  await expect(
    page.getByRole('textbox', { name: 'Location', exact: true }),
  ).toHaveCount(0);
  const before = observed.discovery.length;
  await filters(page).press('Enter');
  await expect(panel(page)).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'Close filters' }),
  ).toBeFocused();
  await expect(location(page)).toHaveValue('Edmonton');
  await expect(
    panel(page).getByRole('radiogroup', { name: 'Category', exact: true }),
  ).toBeVisible();
  await expect(panel(page).locator('select, input[type="date"]')).toHaveCount(
    0,
  );
  await page.keyboard.press('Shift+Tab');
  await expect(apply(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    panel(page).getByRole('button', { name: 'Close filters' }),
  ).toBeFocused();
  await location(page).fill('Toronto');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(filters(page)).toBeFocused();
  expect(new URL(page.url()).searchParams.get('location')).toBe('Edmonton');
  expect(observed.discovery).toHaveLength(before);
  await filters(page).click();
  await expect(location(page)).toHaveValue('Edmonton');
  await page
    .locator('.discovery-filter-overlay')
    .click({ position: { x: 8, y: 8 } });
  await expect(panel(page)).toHaveCount(0);
  await expect(filters(page)).toBeFocused();
  expect(observed.blocked).toEqual([]);
});

test('Custom categories, keyboard price choices and calendar dates apply the exact URL and reset the page', async ({
  page,
}) => {
  const observed = await installPublic(page);
  await page.goto(
    '/events?q=dinner&location=Edmonton&category=Community&price=free&from=2036-10-24&to=2036-10-31&page=2',
  );
  await expect(music(page)).toBeVisible();
  await filters(page).click();
  await location(page).fill(' Calgary ');
  await panel(page).getByRole('radio', { name: 'Music', exact: true }).click();
  const free = panel(page).getByRole('radio', {
    name: 'Free tickets',
    exact: true,
  });
  await free.focus();
  await free.press('ArrowRight');
  await expect(
    panel(page).getByRole('radio', { name: 'Paid tickets', exact: true }),
  ).toBeChecked();
  await panel(page)
    .getByRole('button', { name: /^From / })
    .click();
  await panel(page)
    .getByRole('button', { name: /October 26.*2036/ })
    .click();
  await expect(
    panel(page).getByRole('button', { name: /^Through / }),
  ).toBeFocused();
  await expect(
    panel(page).getByRole('button', { name: /October 25.*2036/ }),
  ).toBeDisabled();
  await panel(page)
    .getByRole('button', { name: /next month/i })
    .click();
  await panel(page)
    .getByRole('button', { name: /November 2nd, 2036/ })
    .click();
  await expect(panel(page).locator('[data-slot="calendar"]')).toHaveCount(0);
  await apply(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(dinner(page)).toBeVisible();
  await expect(filters(page)).toHaveAccessibleName('Filters, 4 applied');
  const expected = {
    q: 'dinner',
    location: 'Calgary',
    category: 'Music',
    price: 'paid',
    from: '2036-10-26',
    to: '2036-11-02',
  };
  const url = new URL(page.url());
  for (const [key, value] of Object.entries(expected))
    expect(url.searchParams.get(key)).toBe(value);
  expect(url.searchParams.has('page')).toBe(false);
  const request = new URLSearchParams(
    observed.discovery.find(
      (query) => new URLSearchParams(query).get('location') === 'Calgary',
    ),
  );
  for (const [key, value] of Object.entries(expected))
    expect(request.get(key)).toBe(value);
  expect(request.get('page')).toBe('1');
  await expect(page.locator('.discovery-applied')).toContainText(
    'Calgary · Music · Paid tickets · Oct 26, 2036 – Nov 2, 2036',
  );
  expect(observed.blocked).toEqual([]);
});

test('Reset stays a draft until Apply, and Clear filters preserves search and device bookmarks', async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, id }) => localStorage.setItem(key, JSON.stringify([id])),
    { key: savedKey, id: publicEventId },
  );
  const observed = await installPublic(page);
  await page.goto(
    '/events?q=dinner&location=Edmonton&price=free&from=2036-10-24&view=saved',
  );
  await expect(dinner(page)).toBeVisible();
  await filters(page).click();
  await panel(page)
    .getByRole('button', { name: 'Reset filters', exact: true })
    .click();
  await expect(location(page)).toHaveValue('');
  await expect(
    panel(page).getByRole('radio', { name: 'All categories', exact: true }),
  ).toBeChecked();
  await expect(
    panel(page).getByRole('radio', { name: 'Any price', exact: true }),
  ).toBeChecked();
  await expect(panel(page).getByRole('button', { name: /^From / })).toHaveText(
    'FromAny date',
  );
  await page.keyboard.press('Escape');
  expect(new URL(page.url()).searchParams.get('location')).toBe('Edmonton');
  await filters(page).click();
  await expect(location(page)).toHaveValue('Edmonton');
  await panel(page)
    .getByRole('button', { name: 'Reset filters', exact: true })
    .click();
  await apply(page).click();
  await expect(filters(page)).toHaveAccessibleName('Filters');
  expect(new URL(page.url()).search).toBe('?q=dinner&view=saved');
  await filters(page).click();
  await location(page).fill('Calgary');
  await apply(page).click();
  await expect(filters(page)).toHaveAccessibleName('Filters, 1 applied');
  await page
    .getByRole('button', { name: 'Clear filters', exact: true })
    .click();
  await expect(filters(page)).toHaveAccessibleName('Filters');
  await expect(
    page.getByRole('heading', { name: 'Your saved events', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Unsave Dinner with neighbours',
      exact: true,
    }),
  ).toBeVisible();
  const last = new URLSearchParams(observed.discovery.at(-1));
  expect(last.get('saved')).toBe(publicEventId);
  expect(last.get('q')).toBe('dinner');
  expect(last.has('location')).toBe(false);
  expect(new URL(page.url()).search).toBe('?q=dinner&view=saved');
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)),
      savedKey,
    ),
  ).toEqual([publicEventId]);
});

test('Open-ended dates, Back/Forward and event return retain exact discovery state', async ({
  page,
}) => {
  await installPublic(page);
  await page.goto('/events?q=dinner&location=Edmonton&to=2036-10-31');
  await expect(dinner(page)).toBeVisible();
  await filters(page).click();
  await expect(panel(page).getByRole('button', { name: /^From / })).toHaveText(
    'FromAny date',
  );
  await expect(
    panel(page).getByRole('button', { name: /^Through / }),
  ).toContainText('Oct 31, 2036');
  await location(page).fill('Calgary');
  await apply(page).click();
  await expect(music(page)).toBeVisible();
  expect(new URL(page.url()).searchParams.get('location')).toBe('Calgary');
  await page.goBack();
  await expect(dinner(page)).toBeVisible();
  await filters(page).click();
  await expect(location(page)).toHaveValue('Edmonton');
  await expect(
    panel(page).getByRole('button', { name: /^Through / }),
  ).toContainText('Oct 31, 2036');
  await page.keyboard.press('Escape');
  await page.goForward();
  await expect(music(page)).toBeVisible();
  await page.reload();
  await expect(music(page)).toBeVisible();
  expect(new URL(page.url()).searchParams.get('to')).toBe('2036-10-31');
  await page.locator('.discovery-results').scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  await music(page).click();
  await expect(page).toHaveURL(/\/e\//);
  await expect(
    page.getByRole('heading', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('.public-event-brand')
      .getByRole('link', { name: 'Explore events' }),
  ).toBeVisible();
  await page.goBack();
  await expect(music(page)).toBeVisible();
  expect(new URL(page.url()).searchParams.get('location')).toBe('Calgary');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
});

test('Known results stay during refresh, failed public revalidation clears them, and stale searches cannot win', async ({
  page,
}) => {
  let release;
  const slow = new Promise((resolve) => {
    release = resolve;
  });
  const observed = await installPublic(page, {
    directory: async (url, route) => {
      const q = url.searchParams.get('q');
      if (q === 'slow') await slow;
      if (q === 'failure') {
        await route.fulfill({
          status: 503,
          json: { error: 'Fixture search unavailable.' },
        });
        return null;
      }
      return publicDirectoryPage(q === 'current' ? 2 : 1);
    },
  });
  await page.goto('/events');
  await expect(dinner(page)).toBeVisible();
  const heading = await page.getByRole('heading', { level: 1 }).elementHandle();
  const input = page.getByRole('textbox', {
    name: 'What are you looking for?',
  });
  await input.fill('slow');
  await input.press('Enter');
  await expect
    .poll(() =>
      observed.discovery.some(
        (query) => new URLSearchParams(query).get('q') === 'slow',
      ),
    )
    .toBe(true);
  await expect(dinner(page)).toBeVisible();
  await expect(page.locator('.discovery-refresh')).toHaveText(
    'Updating events…',
  );
  expect(
    await heading.evaluate(
      (element) => element === document.querySelector('.discovery-intro h1'),
    ),
  ).toBe(true);
  await input.fill('current');
  await input.press('Enter');
  await expect(music(page)).toBeVisible();
  release();
  await page.waitForTimeout(150);
  await expect(dinner(page)).toHaveCount(0);
  await input.fill('failure');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText(
    'Fixture search unavailable.',
  );
  await expect(music(page)).toHaveCount(0);
  expect(
    await heading.evaluate(
      (element) => element === document.querySelector('.discovery-intro h1'),
    ),
  ).toBe(true);
});

for (const [width, theme] of [
  [1440, 'light'],
  [390, 'dark'],
  [320, 'light'],
]) {
  test(`Filter panel remains accessible, contained and warm at ${width}px in ${theme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await installPublic(page);
    await page.goto('/events?from=2036-10-24');
    await expect(dinner(page)).toBeVisible();
    const expectedColor = 'rgb(247, 247, 244)';
    await expect(page.locator('.event-directory')).toHaveCSS(
      'background-color',
      expectedColor,
    );
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      expectedColor,
    );
    await expectNoOverflow(page);
    const resting = await new AxeBuilder({ page })
      .include('.event-directory')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(resting.violations).toEqual([]);
    await filters(page).click();
    await expect(panel(page)).toHaveCSS('background-color', expectedColor);
    const bounds = await panel(page).boundingBox();
    expect(bounds.x).toBe(width <= 640 ? 0 : width - 480);
    expect(bounds.width).toBe(width <= 640 ? width : 480);
    await expect(
      panel(page).getByRole('button', { name: 'Apply filters', exact: true }),
    ).toBeInViewport();
    await panel(page)
      .getByRole('button', { name: /^From / })
      .click();
    await expect(panel(page).locator('[data-slot="calendar"]')).toBeVisible();
    await expect(
      panel(page).getByRole('button', { name: /October 24.*2036/ }),
    ).toBeInViewport();
    const evidenceDirectory = 'work/event-discovery-filters-20261025';
    await mkdir(evidenceDirectory, { recursive: true });
    await page.screenshot({
      path: `${evidenceDirectory}/filters-${width}-${theme}.png`,
    });
    await expect(panel(page).locator('select, input[type="date"]')).toHaveCount(
      0,
    );
    await expect(page.locator('.discovery-filter-body')).toHaveCSS(
      'overscroll-behavior-y',
      'contain',
    );
    await expectNoOverflow(page);
    const opened = await new AxeBuilder({ page })
      .include('.discovery-filter-panel')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    await testInfo.attach('axe-results', {
      body: JSON.stringify(
        { resting: resting.violations, opened: opened.violations },
        null,
        2,
      ),
      contentType: 'application/json',
    });
    expect(opened.violations).toEqual([]);
    const report = await checkPage(page, {
      fonts: ['Inter', 'Inter Variable', 'sans-serif'],
      fontSizes: [11, 12, 14, 16, 18, 24, 28],
      minControlSize: 24,
      typeRules: [
        { selector: '.discovery-intro h1', sizes: [width <= 640 ? 24 : 28] },
        { selector: '.discovery-filter-header h2', sizes: [24] },
      ],
      controlSizeRules: [
        {
          selector:
            '.discovery-filter-trigger, .discovery-icon-button, .discovery-choice, .discovery-reset, .discovery-apply',
          minSize: 44,
        },
      ],
      exceptions: [
        {
          selector: '.sr-only',
          rules: ['content-clipping', 'font-size'],
          reason:
            'Visually hidden accessible labels remain checked through their controls.',
        },
        {
          selector: 'input[aria-hidden="true"][tabindex="-1"]',
          rules: ['form-label'],
          reason:
            'Base UI proxy inputs are hidden. The visible radio controls retain their names and keyboard behavior.',
        },
        {
          selector: '[data-slot="calendar"] td',
          rules: ['numeric-alignment'],
          reason: 'Calendar dates form a centered spatial grid.',
        },
      ],
    });
    await testInfo.attach('rendered-ui-policy', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });
    expect(
      report.findings.filter(
        (finding) =>
          [
            'horizontal-overflow',
            'accessible-name',
            'form-label',
            'aria-reference',
            'text-contrast',
            'control-size',
          ].includes(finding.rule) && finding.status !== 'unresolved',
      ),
    ).toEqual([]);
    const scroll = await page.evaluate(() => scrollY);
    await page.locator('.discovery-filter-body').evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await page.mouse.move(width - 60, 300);
    await page.mouse.wheel(0, 1000);
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => scrollY)).toBe(scroll);
    await expect(apply(page)).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(filters(page)).toBeFocused();
  });
}
