import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// The page frame and the panel move together; both transitions have ended once neither has one running.
const settled = (page) =>
  page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll('main.studio-workspace, .studio-chat-sheet')].flatMap((element) =>
        element.getAnimations().map((animation) => animation.finished),
      ),
    ),
  );
const top = async (locator) => (await locator.boundingBox()).y;

for (const [width, height] of [[1440, 900], [1280, 800]])
  test(`the Chat panel docks beside the event page at ${width}px without moving its title or poster`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installStudio(page);
    await screen(page, '#event/' + eventId);
    const title = page.locator('.ep-title');
    const poster = page.locator('.ep-poster').first();
    const before = { title: await top(title), poster: await top(poster) };
    await page.getByRole('button', { name: /^Conversation/ }).first().click();
    const panel = page.getByRole('complementary', { name: 'Conversation' });
    await expect(panel).toBeVisible();
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '\\?chat=open$'));
    await settled(page);
    expect(Math.abs((await top(title)) - before.title), 'the title keeps its top').toBeLessThanOrEqual(1);
    expect(Math.abs((await top(poster)) - before.poster), 'the poster keeps its top').toBeLessThanOrEqual(1);

    // Two frames on the chrome: the page narrows by the panel and an 8px strip; nothing is covered or dimmed.
    const frame = await page.locator('main.studio-workspace').boundingBox();
    const box = await panel.boundingBox();
    expect(Math.round(box.x + box.width), 'the panel meets the window edge').toBe(width);
    expect(Math.round(box.x - (frame.x + frame.width)), 'an 8px strip of chrome between the frames').toBe(8);
    expect(Math.round(box.y), 'the panel starts where the content frame does').toBe(Math.round(frame.y));
    expect(
      await panel.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.borderTopLeftRadius, style.borderTopRightRadius, style.boxShadow];
      }),
      'the content frame’s 20px top corners and no dim',
    ).toEqual(['20px', '20px', 'none']);
    const titleBox = await title.boundingBox();
    expect(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x, y)?.closest('.ep-title'),
        [titleBox.x + 4, titleBox.y + titleBox.height / 2],
      ),
      'the page stays uncovered',
    ).toBe(true);

    // The header: the title inset 24px from the panel's top and left, × at the right.
    const heading = panel.getByRole('heading', { name: 'Conversation' });
    const close = panel.getByRole('button', { name: 'Close conversation' });
    expect(Math.round((await heading.boundingBox()).x - box.x)).toBe(24);
    expect(Math.round((await heading.boundingBox()).y - box.y), 'no empty band above the title').toBe(24);
    expect((await close.boundingBox()).x).toBeGreaterThan(box.x + box.width / 2);
    const target = await close.boundingBox();
    expect(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x, y)?.closest('.studio-chat-sheet'),
        [target.x + target.width / 2, target.y + target.height / 2],
      ),
      'nothing covers the panel heading',
    ).toBe(true);

    // Every screen keeps the same title inset.
    for (const tool of ['plan', 'guests', 'poster']) {
      await screen(page, '#event/' + eventId + '/' + tool + '?chat=open');
      await expect(panel).toBeVisible();
      await settled(page);
      expect(Math.round((await heading.boundingBox()).y - (await panel.boundingBox()).y), tool + ' keeps the title inset').toBe(24);
    }

    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/chat=open/);
    await expect(panel).toBeHidden();
    await settled(page);
    expect(Math.round((await page.locator('main.studio-workspace').boundingBox()).width), 'the page takes the width back').toBe(width);
  });

test('below 1120px the event page goes to one column beside the Chat panel', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await installStudio(page);
  await screen(page, '#event/' + eventId + '?chat=open');
  await expect(page.getByRole('complementary', { name: 'Conversation' })).toBeVisible();
  await settled(page);
  const poster = await page.locator('.ep-poster').first().boundingBox();
  const body = await page.locator('.ep-body').boundingBox();
  expect(body.y, 'the body sits under the poster').toBeGreaterThan(poster.y + poster.height);
  expect(Math.round(body.x), 'one left edge').toBe(Math.round(poster.x));
  expect(poster.width).toBeLessThanOrEqual(280);
});

test('the Chat panel opens and closes at once with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installStudio(page);
  await screen(page, '#event/' + eventId);
  await page.getByRole('button', { name: /^Conversation/ }).first().click();
  const panel = page.getByRole('complementary', { name: 'Conversation' });
  await expect(panel).toBeVisible();
  const frame = page.locator('main.studio-workspace');
  expect(
    await frame.evaluate((element) => getComputedStyle(element).transitionDuration),
    'no width transition',
  ).toBe('0s');
  expect(Math.round((await frame.boundingBox()).width)).toBe(1440 - 420 - 8);
  await panel.getByRole('button', { name: 'Close conversation' }).click();
  await expect(panel).toHaveCount(0);
  expect(Math.round((await frame.boundingBox()).width)).toBe(1440);
});

test('the phone Chat sheet rises in the same frame and closes back to the event page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await screen(page, '#event/' + eventId);
  await page.getByRole('button', { name: /^Conversation/ }).first().click();
  const sheet = page.getByRole('complementary', { name: 'Conversation' });
  await expect(sheet).toBeVisible();
  await settled(page);
  const box = await sheet.boundingBox();
  expect([Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.y + box.height)]).toEqual([0, 12, 390, 844]);
  expect(await sheet.evaluate((element) => getComputedStyle(element).borderTopLeftRadius)).toBe('20px');
  const heading = sheet.getByRole('heading', { name: 'Conversation' });
  expect(Math.round((await heading.boundingBox()).x)).toBe(20);
  await sheet.getByRole('button', { name: 'Close conversation' }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '$'));
});
