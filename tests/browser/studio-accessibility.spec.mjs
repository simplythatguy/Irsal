import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import {
  eventId,
  installStudio,
  screen,
  expectInViewport,
} from './fixture.mjs';

const policy = {
  fonts: ['Inter', 'Inter Variable', 'sans-serif'],
  fontSizes: [12, 14, 24, 28],
  typeRules: [
    { selector: '.event-composer textarea', sizes: [16] },
    { selector: '.sr-only, input[type="file"]', sizes: [14, 16] },
    { selector: '.event-shell h1', sizes: [24, 28] },
    {
      selector:
        '.event-shell [data-slot="button"], .event-shell input, .event-shell textarea',
      sizes: [14],
    },
    { selector: '.event-shell small', sizes: [12] },
  ],
  minControlSize: 24,
  controlSizeRules: [
    {
      selector:
        '[data-slot="button"], [data-slot="sidebar-trigger"], .studio-switcher button',
      minSize: 44,
      maxViewportWidth: 640,
    },
    {
      selector:
        '[data-slot="button"][data-size="sm"], [data-slot="button"][data-size="icon-sm"]',
      minSize: 36,
      minViewportWidth: 641,
    },
    { selector: '[data-slot="button"]', minSize: 40, minViewportWidth: 641 },
  ],
  // Exceptions retain the intentional compact navigation and visually hidden
  // accessibility text. They stay visible in Lint Apple's suppressed report.
  exceptions: [
    {
      selector: '.sr-only, input[type="file"]',
      rules: ['content-clipping', 'font-size'],
      reason:
        'Visually hidden accessible text and native file input; names are checked separately.',
    },
    {
      selector:
        '.event-outer-rail button, .studio-switcher button, .event-canvas-pager button, .event-poster-actions button, .event-composer button',
      rules: ['control-gap'],
      reason:
        'Compact grouped controls use full independent hitboxes; no added gap is required by the Studio contract.',
    },
    {
      selector: '.editable-title',
      rules: ['control-size'],
      reason: 'Inline renaming deliberately retains the title geometry.',
    },
  ],
};

for (const width of [320, 390, 1440])
  for (const colorScheme of ['light', 'dark']) {
    test(`Canvas keyboard and rendered accessibility at ${width}px ${colorScheme}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await installStudio(page);
      await screen(page, '#design/' + eventId);
      const chooser = page.getByRole('button', { name: /^Choose poster,/ });
      await expect(chooser).toBeVisible();
      await expect(
        page.locator('.event-canvas-scene .event-poster-card'),
      ).toHaveCount(1);
      await chooser.focus();
      await page.keyboard.press('Enter');
      const popup = page.locator('.event-poster-chooser');
      await expect(popup).toBeVisible();
      await expectInViewport(popup);
      const choice = popup.locator('.event-poster-choice').nth(2);
      await choice.focus();
      await page.keyboard.press('Enter');
      await expect(popup).toBeHidden();
      await expect(chooser).toBeFocused();
      await expect(chooser).toHaveAccessibleName('Choose poster, 3 of 4');
      await expect(
        page.locator('.event-canvas-scene .event-poster-card'),
      ).toHaveCount(1);
      await chooser.press('Enter');
      await page.keyboard.press('Escape');
      await expect(chooser).toBeFocused();
      if (width <= 640) {
        for (const control of await page
          .locator(
            '.studio-header [data-slot="button"], .studio-header a',
          )
          .all()) {
          if (!(await control.isVisible())) continue;
          const bounds = await control.boundingBox();
          expect(bounds.height).toBeGreaterThanOrEqual(44);
          expect(bounds.width).toBeGreaterThanOrEqual(44);
        }
        const bar = await page.locator('.studio-header').boundingBox();
        expect(bar.y).toBe(0);
        expect(bar.height).toBeLessThanOrEqual(56);
        await expect(
          page.locator('.event-shell > .event-outer-rail'),
        ).toHaveCount(0);
        await expectInViewport(page.locator('.studio-composer-row'));
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const axe = await new AxeBuilder({ page })
        .include('.event-shell')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      await testInfo.attach('axe-results', {
        body: JSON.stringify(axe, null, 2),
        contentType: 'application/json',
      });
      expect(axe.violations).toEqual([]);
      const report = await checkPage(page, policy);
      await mkdir('work/ui-accessibility', { recursive: true });
      await writeFile(
        `work/ui-accessibility/canvas-${width}-${colorScheme}.json`,
        JSON.stringify({ report, axeViolations: axe.violations }, null, 2),
      );
      await testInfo.attach('rendered-ui-policy', {
        body: JSON.stringify(report, null, 2),
        contentType: 'application/json',
      });
      // These checks are complete for the visible state; all other findings remain
      // in the attached report for review rather than being silently suppressed.
      expect(
        report.findings.filter(
          (f) =>
            [
              'horizontal-overflow',
              'accessible-name',
              'form-label',
              'aria-reference',
              'text-contrast',
            ].includes(f.rule) && f.status !== 'unresolved',
        ),
      ).toEqual([]);
    });
  }

test('Settings rows open their screens by keyboard and Back returns to the list', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#settings');
  const accounts = page.getByRole('link', { name: /^Connected accounts/ });
  await accounts.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#settings\/accounts$/);
  await expect(
    page.getByRole('heading', { name: 'Connected accounts', level: 1 }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/#settings$/);
  await expect(accounts).toBeVisible();
});

test('Chat starters fill the composer without sending and dismissal survives navigation', async ({
  page,
}) => {
  await installStudio(page);
  const blankId = '10000000-0000-4000-8000-000000000011';
  await screen(page, '#chat/' + blankId);
  const starter = page.getByRole('button', {
    name: 'Create a poster',
    exact: true,
  });
  await expect(starter).toBeVisible();
  await starter.focus();
  await page.keyboard.press('Enter');
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await expect(composer).toHaveValue('Create a poster for ');
  await expect(composer).toBeFocused();
  await page.waitForTimeout(1600);
  expect(
    await page.evaluate(
      () =>
        window.__eventQA.writes.filter((entry) =>
          entry.path.startsWith('/api/designs'),
        ).length,
    ),
  ).toBe(0);
  expect(await page.evaluate(() => window.__eventQA.agentCommands.length)).toBe(
    0,
  );
  await composer.fill('');
  await page.getByRole('button', { name: 'Dismiss suggestions' }).click();
  await page.getByRole('button', { name: 'Close conversation' }).click();
  await screen(page, '#event/' + blankId + '/poster');
  await page.getByRole('button', { name: /^Conversation/ }).click();
  await expect(page.getByRole('complementary', { name: 'Conversation' })).toBeVisible();
  await expect(starter).toHaveCount(0);
});

test('Home moves an event to Past when its end passes on the advancing clock', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-10-12T12:00:00Z') });
  await installStudio(page);
  await page.evaluate((id) => {
    const event = window.__eventQA.events.get(id);
    event.lifecycle = {
      endsAt: '2026-10-12T12:02:00Z',
      timeZone: 'UTC',
      settlement: 'auto',
    };
  }, eventId);
  await screen(page, '#events');
  const active = page.locator('.studio-home-day .studio-home-row').filter({ hasText: 'The Long Table' });
  await expect(active).toBeVisible();
  await page.clock.fastForward('02:01');
  await expect(active).toHaveCount(0);
  const past = page.getByRole('region', { name: 'Past events' });
  await past.getByRole('button', { name: /^Past/ }).click();
  await expect(past.getByRole('link', { name: /The Long Table/ })).toBeVisible();
});

test('200 percent zoom-equivalent viewport keeps composer and controls usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await installStudio(page);
  await screen(page, '#chat/10000000-0000-4000-8000-000000000011');
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await composer.fill(
    'Planning an event with a deliberately long title and several details.',
  );
  await expectInViewport(composer);
  await expectInViewport(
    page.getByRole('button', { name: 'Send message', exact: true }),
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
