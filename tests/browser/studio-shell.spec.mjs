import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen, expectInViewport } from './fixture.mjs';

const evidence = 'work/redesign-shots/a/shell';
const eventHash = '#event/' + eventId;

async function expectTargets(locator, minimum) {
  for (const control of await locator.all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(minimum);
    expect(box.height).toBeGreaterThanOrEqual(minimum);
  }
}

for (const width of [768, 1440])
  for (const colorScheme of ['light', 'dark'])
    test(`desktop top bar holds Home, the event title, New event, Inbox and Settings at ${width}px ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await installStudio(page);
      await screen(page, eventHash);
      const header = page.locator('.studio-header');
      const bounds = await header.boundingBox();
      expect(bounds.y).toBe(0);
      expect(bounds.height).toBe(56);
      expect(bounds.width).toBe(width);
      await expect(page.getByRole('navigation', { name: 'Studio screens' })).toHaveCount(0);
      await expect(page.locator('.event-outer-rail, [data-slot="sidebar"]')).toHaveCount(0);
      await expect(header.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
      await expect(header.locator('.event-current-title')).toHaveText('The Long Table');
      const create = header.getByRole('button', { name: 'New event', exact: true });
      const inbox = header.getByRole('link', { name: /^Inbox/ });
      const profile = header.getByRole('button', { name: /^Open settings for/ });
      for (const control of [create, inbox, profile]) await expect(control).toBeVisible();
      const [createBox, inboxBox, profileBox] = await Promise.all([create, inbox, profile].map((control) => control.boundingBox()));
      expect(createBox.x).toBeLessThan(inboxBox.x);
      expect(inboxBox.x).toBeLessThan(profileBox.x);
      expect(profileBox.x + profileBox.width).toBeGreaterThan(width - 64);
      await inbox.hover();
      await expect(page.getByRole('tooltip', { name: 'Inbox' })).toBeVisible();
      await expect(page.locator('.studio-composer-row')).toBeVisible();
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/event-${width}-${colorScheme}.png` });
      await profile.click();
      await expect(page).toHaveURL(/#settings$/);
      await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
      await header.getByRole('link', { name: 'Home', exact: true }).click();
      await expect(page).toHaveURL(/#events$/);
      await expect(page.locator('.studio-composer-row')).toHaveCount(0);
    });

for (const width of [320, 390])
  for (const colorScheme of ['light', 'dark'])
    test(`phone headers keep 44px targets and no bottom bar at ${width}px ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await installStudio(page);
      await screen(page, '#events');
      const header = page.locator('.studio-header');
      const profile = header.getByRole('button', { name: /^Open settings for/ });
      const inbox = header.getByRole('link', { name: /^Inbox/ });
      const create = header.getByRole('button', { name: 'New event', exact: true });
      const [profileBox, inboxBox, createBox] = await Promise.all([profile, inbox, create].map((control) => control.boundingBox()));
      expect(profileBox.x).toBeLessThan(inboxBox.x);
      expect(inboxBox.x).toBeLessThan(createBox.x);
      await expectTargets(header.locator('a, button'), 44);
      await expect(page.getByRole('navigation', { name: 'Studio screens' })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/home-${width}-${colorScheme}.png` });

      await screen(page, eventHash + '/manage');
      const back = header.getByRole('link', { name: 'Back', exact: true });
      await expect(back).toBeVisible();
      const headerMore = header.getByRole('button', { name: 'More', exact: true });
      await expect(headerMore).toBeVisible();
      await expectTargets(header.locator('a, button'), 44);
      await headerMore.click();
      const eventMenu = ['Share', 'Invite', 'Message', 'View as guest', 'Event details', 'Version history'];
      await expect(page.getByRole('menuitem')).toHaveText(eventMenu);
      await page.keyboard.press('Escape');
      const composer = page.locator('.studio-composer-row');
      await expectInViewport(composer);
      await page.locator('#direction-prompt').fill('Keep this unsent draft');
      await page.screenshot({ path: `${evidence}/manage-${width}-${colorScheme}.png` });
      await back.click();
      await expect(page).toHaveURL(new RegExp(eventHash + '$'));
      await expect(page.locator('#direction-prompt')).toHaveValue('Keep this unsent draft');
      // One More on the event page too: the header's, with the page's own ··· hidden on phones.
      await expect(page.getByRole('button', { name: 'More', exact: true })).toHaveCount(1);
      await expect(header.getByRole('button', { name: 'More', exact: true })).toHaveCount(1);
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await expect(page.getByRole('menuitem')).toContainText(['View as guest', 'Event details', 'Version history']);
      await page.keyboard.press('Escape');
      await header.getByRole('link', { name: 'Back', exact: true }).click();
      await expect(page).toHaveURL(/#events$/);
    });

test('a phone screen with its own search field has no Search in its header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/event-outreach-browser.js', import.meta.url), 'utf8'));
  const header = page.locator('.studio-header');
  const headerSearch = header.getByRole('button', { name: 'Search', exact: true });
  const ownSearch = page.locator('main .ds-search, .studio-workspace .ds-search');
  const screens = [
    ['#inbox?view=messages', true],
    ['#inbox?view=contacts', true],
    ['#inbox?view=activity', false],
    ['#inbox?view=activity&layout=calendar', false],
    [eventHash + '/invite', true],
  ];
  for (const [hash, field] of screens) {
    await screen(page, hash);
    await expect(header.getByRole('link', { name: 'Back', exact: true })).toBeVisible();
    if (field) await expect(ownSearch.first(), hash + ' has its own search field').toBeVisible();
    await expect(headerSearch, hash + ' offers search once').toHaveCount(0);
  }
  for (const hash of ['#events', eventHash, eventHash + '/manage', '#settings']) {
    await screen(page, hash);
    await expect(ownSearch, hash + ' has no search field of its own').toHaveCount(0);
    await expect(headerSearch, hash + ' keeps the header Search').toBeVisible();
  }
});

test('a long event title ellipsizes before the phone header actions at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await installStudio(page);
  await screen(page, eventHash + '/plan');
  const header = page.locator('.studio-header[data-phone]');
  const title = header.locator('.studio-header-title > .event-current-title');
  await title.evaluate((element) => {
    element.textContent = 'Championship Watch Party at The Rooftop';
  });
  const [titleBox, actionsBox] = await Promise.all([title.boundingBox(), header.locator('.studio-header-actions').boundingBox()]);
  expect(titleBox.x + titleBox.width, 'the title stops before Search').toBeLessThanOrEqual(actionsBox.x);
  expect(await title.evaluate((element) => element.scrollWidth > element.clientWidth && getComputedStyle(element).textOverflow)).toBe('ellipsis');
});

test('the Chat panel opens beside the current screen and closes back to it', async ({ page }) => {
  await installStudio(page);
  await screen(page, eventHash + '/plan?view=budget');
  await page.getByRole('button', { name: /^Conversation/ }).click();
  await expect(page).toHaveURL(new RegExp(eventHash + '/plan\\?view=budget&chat=open$'));
  const sheet = page.getByRole('complementary', { name: 'Conversation' });
  await expect(sheet).toBeVisible();
  // The fixture's 1440px window docks a 420px panel (clamp(360px, 30vw, 420px)).
  expect((await sheet.boundingBox()).width).toBeCloseTo(420, 0);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(eventHash + '/plan\\?view=budget$'));
  await screen(page, eventHash + '/guests?chat=open');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Close conversation' }).click();
  await expect(page).toHaveURL(new RegExp(eventHash + '/guests$'));
});

test('the phone Chat sheet rises to 12px under the top edge', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await screen(page, eventHash + '?chat=open');
  const sheet = page.getByRole('complementary', { name: 'Conversation' });
  await sheet.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  const box = await sheet.boundingBox();
  expect(box.width).toBe(390);
  expect(box.y).toBe(12);
  expect(box.y + box.height).toBe(844);
});

test('phone keyboard viewport keeps the composer reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await screen(page, eventHash);
  const input = page.locator('#direction-prompt');
  await input.focus();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 480 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.event-shell')).toHaveAttribute('data-keyboard-open', '');
  const bounds = await page.locator('.studio-composer-row').boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(480);
  await input.fill('Keyboard draft');
  await page.evaluate(() => {
    document.activeElement.blur();
    delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(input).toHaveValue('Keyboard draft');
});

test('horizontal swipes do not navigate between screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await screen(page, eventHash);
  const before = page.url();
  await page.locator('.studio-workspace').evaluate((element) => {
    const touch = (type, x) =>
      element.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          touches: type === 'touchend' ? [] : [new Touch({ identifier: 1, target: element, clientX: x, clientY: 400 })],
          changedTouches: [new Touch({ identifier: 1, target: element, clientX: x, clientY: 400 })],
        }),
      );
    touch('touchstart', 360);
    touch('touchmove', 200);
    touch('touchmove', 40);
    touch('touchend', 40);
  });
  await page.waitForTimeout(400);
  expect(page.url()).toBe(before);
});

test('Poster fits its poster on a phone after visiting Settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await screen(page, eventHash + '/poster');
  const poster = page.locator('.event-poster-image');
  await expectInViewport(poster);
  await screen(page, '#settings');
  await expect(page.locator('.studio-settings-list')).toBeVisible();
  await page.goBack();
  await expectInViewport(poster);
});
