import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';
import { install as installChat, reply, send, distance } from './chat-motion-fixture.mjs';
import { prepareShareMedia } from './studio-share-fixture.mjs';

// The motion tokens (app/tokens.css): sheets and dialogs enter in 300 ms and leave in 210 ms;
// menus and tooltips enter in 200 ms and leave in 140 ms.
const SHEET_IN = 300;
const SHEET_OUT = 210;
const ANCHORS = { header: 'header.studio-header', composer: '.event-composer-container' };

/** Samples every frame: anchor rects, layout shifts, long tasks and every running animation. */
async function startProbe(page, anchors = ANCHORS, text = null) {
  await page.evaluate(([anchors, text]) => {
    const probe = { frames: [], shifts: 0, longTasks: [], animations: new Map(), texts: new Set(), stop: false };
    window.__probe = probe;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) probe.shifts += entry.value;
    }).observe({ type: 'layout-shift' });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) probe.longTasks.push(Math.round(entry.duration));
    }).observe({ type: 'longtask' });
    const tick = () => {
      if (probe.stop) return;
      const frame = {};
      for (const [name, selector] of Object.entries(anchors)) {
        const node = document.querySelector(selector);
        frame[name] = node ? Object.values(node.getBoundingClientRect().toJSON()).slice(0, 4) : null;
      }
      probe.frames.push(frame);
      if (text) {
        const node = document.querySelector(text);
        if (node) probe.texts.add(node.textContent.trim());
      }
      for (const animation of document.getAnimations()) {
        const timing = animation.effect?.getComputedTiming();
        const target = animation.effect?.target;
        if (!timing || timing.iterations === Infinity || target?.closest?.("[class*='spin']")) continue;
        probe.animations.set(animation, {
          name: animation.transitionProperty ?? animation.animationName,
          slot: target?.getAttribute?.('data-slot') ?? target?.className?.toString?.().slice(0, 40),
          duration: timing.duration,
        });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [anchors, text]);
}
async function stopProbe(page) {
  return page.evaluate(() => {
    const probe = window.__probe;
    probe.stop = true;
    const moved = {};
    for (const name of Object.keys(probe.frames[0] ?? {})) {
      const rects = probe.frames.map((frame) => frame[name]).filter(Boolean);
      moved[name] = rects.length
        ? Math.max(...rects.flatMap((rect) => rect.map((value, i) => Math.abs(value - rects[0][i]))))
        : 0;
    }
    return { moved, shifts: probe.shifts, longTasks: probe.longTasks, animations: [...probe.animations.values()], texts: [...probe.texts] };
  });
}
/** The dialog popup's own transition durations at this moment (ms). */
const popupTransitions = (page, slot = 'dialog-content') =>
  page.evaluate(
    (slot) =>
      document
        .querySelector(`[data-slot='${slot}']`)
        ?.getAnimations()
        .filter((animation) => ['opacity', 'transform'].includes(animation.transitionProperty))
        .map((animation) => animation.effect.getComputedTiming().duration) ?? [],
    slot,
  );

test.describe('Studio motion', () => {
  for (const width of [1440, 390])
    test(`sending a message keeps the composer and top bar still, rows ease in and stay pinned at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
      await installChat(page);
      const conversation = page.getByRole('region', { name: 'Event conversation' });
      await send(page, 'Warm up');
      await expect(conversation.getByText(reply(1).trim())).toBeVisible();
      await startProbe(page);
      await send(page, 'Second question');
      await expect(conversation.getByText(reply(2).trim())).toBeVisible();
      await expect.poll(() => distance(page)).toBeLessThanOrEqual(2);
      const probe = await stopProbe(page);
      expect(probe.moved.header, 'the top bar never moves').toBeLessThanOrEqual(0.5);
      expect(probe.moved.composer, 'the composer never moves').toBeLessThanOrEqual(0.5);
      expect(probe.shifts, 'no layout shift').toBeLessThan(0.001);
      const rows = probe.animations.filter((a) => /event-chat-turn/.test(a.slot) && a.name === 'opacity');
      expect(rows.length, 'the new rows ease in').toBeGreaterThan(0);
      for (const row of rows) expect(row.duration).toBeLessThanOrEqual(SHEET_IN + 20);
      expect(probe.longTasks.filter((d) => d > 50), 'no long task over 50 ms').toEqual([]);
    });

  for (const width of [1440, 390])
    test(`the search palette animates in and out on the sheet tokens without moving the shell at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
      await installStudio(page);
      await screen(page, '#event/' + eventId);
      const search = page.locator('header.studio-header').getByRole('button', { name: 'Search' });
      // Load the palette once, so the measured opening is the interaction, not a first download.
      await search.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      await startProbe(page);
      await search.click();
      await expect.poll(() => popupTransitions(page)).toEqual([SHEET_IN, SHEET_IN]);
      await page.waitForTimeout(SHEET_IN + 100);
      await page.keyboard.press('Escape');
      await expect.poll(() => popupTransitions(page)).toEqual([SHEET_OUT, SHEET_OUT]);
      await expect(page.locator("[data-slot='dialog-content']")).toHaveCount(0, { timeout: SHEET_OUT + 400 });
      const probe = await stopProbe(page);
      expect(probe.moved.header).toBeLessThanOrEqual(0.5);
      expect(probe.moved.composer).toBeLessThanOrEqual(0.5);
      expect(probe.shifts).toBeLessThan(0.001);
      expect(probe.longTasks.filter((d) => d > 50), 'no long task over 50 ms').toEqual([]);
    });

  test('a phone sheet slides from the bottom edge, slides back out and keeps its content while it goes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/plan?view=checklist');
    const sheet = page.locator("[data-slot='dialog-content']");
    await startProbe(page, { ...ANCHORS, sheet: "[data-slot='dialog-content']" }, "[data-slot='dialog-content'] h2");
    await page.getByRole('button', { name: /^Edit / }).first().click();
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(SHEET_IN + 100);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0, { timeout: SHEET_OUT + 400 });
    const probe = await stopProbe(page);
    const transforms = probe.animations.filter((a) => a.slot === 'dialog-content' && a.name === 'transform').map((a) => a.duration);
    expect(transforms, 'it slides in and out on the sheet tokens').toEqual([SHEET_IN, SHEET_OUT]);
    expect(probe.texts.length, 'the closing sheet keeps one title').toBe(1);
    expect(probe.moved.header).toBeLessThanOrEqual(0.5);
  });

  test('a dialog that replaces another swaps in place without lifting the scrim', async ({ page }) => {
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/guests');
    await page.getByRole('list').getByRole('button').first().click();
    const edit = page.locator("[data-slot='dialog-content']").getByRole('button', { name: /^Edit/ });
    await expect(edit).toBeVisible();
    await page.waitForTimeout(SHEET_IN + 100);
    await page.evaluate(() => {
      window.__scrim = [];
      const tick = () => {
        const overlays = [...document.querySelectorAll("[data-slot='dialog-overlay']")];
        window.__scrim.push(Math.max(0, ...overlays.map((node) => Number(getComputedStyle(node).opacity))));
        if (window.__scrim.length < 40) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await edit.click();
    await expect(page.locator("[data-slot='dialog-content']").getByRole('heading', { name: 'Guest details' })).toBeVisible();
    await page.waitForTimeout(SHEET_IN + 400);
    const scrim = await page.evaluate(() => window.__scrim);
    expect(Math.min(...scrim), 'the scrim stays down through the swap').toBeGreaterThan(0.95);
  });

  test('the guest editor keeps its title while it closes', async ({ page }) => {
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/guests');
    await page.getByRole('button', { name: 'Add guest' }).click();
    const sheet = page.locator("[data-slot='dialog-content']");
    await expect(sheet.getByRole('heading', { name: 'Add guest' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => popupTransitions(page)).toContain(SHEET_OUT);
    await expect(sheet.getByRole('heading', { name: 'Add guest' })).toBeVisible();
    await expect(sheet).toHaveCount(0, { timeout: SHEET_OUT + 400 });
  });

  test('a task moved from its menu glides to its new column instead of jumping', async ({ page }) => {
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/plan?view=checklist');
    const card = page.locator('[data-task-id]').first();
    const id = await card.getAttribute('data-task-id');
    const from = await card.boundingBox();
    await card.getByRole('button', { name: /^Options for / }).click();
    await startProbe(page, { ...ANCHORS, card: `[data-task-id="${id}"]` });
    await page.getByRole('menuitem', { name: /In progress/ }).first().click();
    await expect(page.getByRole('list', { name: 'In progress tasks' }).locator(`[data-task-id="${id}"]`)).toBeVisible();
    await page.waitForTimeout(SHEET_IN + 100);
    const frames = await page.evaluate(() => window.__probe.frames.map((frame) => frame.card?.[0]));
    const probe = await stopProbe(page);
    const to = frames.at(-1);
    expect(Math.abs(to - from.x), 'the card changed column').toBeGreaterThan(50);
    const between = frames.filter((x) => x > Math.min(from.x, to) + 8 && x < Math.max(from.x, to) - 8);
    expect(between.length, 'the card is drawn on its way across').toBeGreaterThanOrEqual(3);
    expect(probe.moved.header).toBeLessThanOrEqual(0.5);
    expect(probe.shifts).toBeLessThan(0.001);
  });

  test('on a phone the board follows a moved card to the column it lands in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/plan?view=checklist');
    const card = page.locator('[data-task-id]').first();
    const id = await card.getAttribute('data-task-id');
    await card.getByRole('button', { name: /^Options for / }).click();
    await page.getByRole('menuitem', { name: /In progress/ }).first().click();
    const landed = page.getByRole('list', { name: 'In progress tasks' }).locator(`[data-task-id="${id}"]`);
    await expect(landed).toBeAttached();
    await expect
      .poll(() => landed.evaluate((node) => {
        const r = node.closest('.event-task-column').getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth;
      }), { message: 'the destination column is on screen' })
      .toBe(true);
  });

  test('a new screen takes focus at its title when the link that led there is gone', async ({ page }) => {
    await installStudio(page);
    await screen(page, '#event/' + eventId + '/manage');
    await page.getByRole('link', { name: /^Details/ }).click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.matches('main h1'))).toBe(true);
  });

  for (const width of [1440, 390])
    test(`the Conversation panel slides out on the exit tokens with the page composer already at rest at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
      await installStudio(page);
      await screen(page, '#event/' + eventId);
      await page.getByRole('button', { name: 'Conversation', exact: true }).click();
      const panel = page.locator('.studio-chat-sheet');
      await expect(panel).toBeVisible();
      await page.waitForTimeout(SHEET_IN + 100);
      await page.getByRole('button', { name: 'Close conversation' }).click();
      const leaving = await page.evaluate(() => ({
        panel: document
          .querySelector('.studio-chat-sheet')
          ?.getAnimations()
          .filter((animation) => animation.transitionProperty === 'translate')
          .map((animation) => [animation.effect.getComputedTiming().duration, animation.effect.getComputedTiming().easing]),
        composer: document.querySelector('.event-text-composer')?.getAnimations().length,
      }));
      expect(leaving.panel, 'the panel slides out in 210 ms on the exit curve').toEqual([[SHEET_OUT, 'cubic-bezier(0.4, 0, 1, 1)']]);
      expect(leaving.composer, 'the page composer is back at rest, not fading in').toBe(0);
      await expect(panel).toHaveCount(0, { timeout: SHEET_OUT + 400 });
      await expect.poll(() => page.evaluate(() => document.activeElement?.matches('.studio-conversation-button'))).toBe(true);
    });

  test('sending from the page opens the panel on its transcript and eases in the new message', async ({ page }) => {
    await installChat(page);
    await send(page, 'Warm up');
    await expect(page.getByText(reply(1).trim())).toBeVisible();
    await page.getByRole('button', { name: 'Close conversation' }).click();
    await expect(page.locator('.studio-chat-sheet')).toHaveCount(0);
    await page.evaluate(() => (window.__chatMotionHold = true));
    await send(page, 'From the page');
    const sent = page.locator('.event-chat-turn.user').last();
    await expect(sent).toContainText('From the page');
    await expect(sent, 'the message sent from the page eases in').toHaveAttribute('data-enter');
    await expect(page.locator('.event-chat-turn.user').first(), 'history is already in place').not.toHaveAttribute('data-enter');
    await expect(page.locator('.studio-chat-sheet').getByRole('status', { name: 'Opening conversation' })).toHaveCount(0);
    await page.evaluate(() => window.__chatMotionRelease?.());
  });

  test('Share Continue goes straight to the review and never shows another screen on the way', async ({ page }) => {
    await installStudio(page);
    await prepareShareMedia(page);
    await screen(page, '#event/' + eventId + '/share?step=0');
    await page.getByRole('button', { name: 'Select X (Twitter) account Northstar · x', exact: true }).click();
    await page.evaluate(() => {
      window.__hashes = [];
      window.__away = 0;
      navigation.addEventListener('navigate', (event) => window.__hashes.push(new URL(event.destination.url).hash));
      const tick = () => {
        if (!document.querySelector('.studio-share-sheet')) window.__away++;
        if (window.__hashes.length < 4) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const types = page.getByRole('region', { name: 'Post types' });
    const review = page.locator('.share-current-review');
    await expect(review.or(types)).toBeVisible();
    if (await types.isVisible()) await types.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(review).toBeVisible();
    const { hashes, away } = await page.evaluate(() => ({ hashes: window.__hashes, away: window.__away }));
    expect(hashes.filter((hash) => !hash.startsWith(`#event/${eventId}/share?step=`)), 'no legacy hop').toEqual([]);
    expect(away, 'Share stays on screen').toBe(0);
  });

  for (const width of [1440, 390])
    test(`checking a guest in springs the blue check on the shared timing and keeps the title at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
      await installStudio(page);
      await screen(page, '#event/' + eventId + '/guests');
      const sheet = page.locator("[data-slot='dialog-content']");
      const rows = page.getByRole('list').getByRole('button');
      for (let i = 0; i < (await rows.count()); i++) {
        await rows.nth(i).click();
        await expect(sheet).toBeVisible();
        if (await sheet.getByRole('button', { name: 'Check in', exact: true }).count()) break;
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
      }
      await page.waitForTimeout(SHEET_IN + 100);
      await page.evaluate(() => {
        window.__tops = [];
        const tick = () => {
          const node = document.querySelector("[data-slot='dialog-content']");
          if (node) window.__tops.push(node.getBoundingClientRect().top);
          if (window.__tops.length < 60) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await sheet.getByRole('button', { name: 'Check in', exact: true }).click();
      const check = sheet.locator("[data-slot='success-check']");
      await expect(check).toBeVisible();
      const timing = await check.evaluate((svg) =>
        svg.getAnimations({ subtree: true }).map((animation) => {
          const { duration, delay } = animation.effect.getComputedTiming();
          const spring = animation.effect.getKeyframes()[0].easing.startsWith('linear(');
          return { part: animation.effect.target.tagName, duration, delay, spring };
        }),
      );
      expect(timing, 'the disc springs in over 300 ms and the check draws over 240 ms from 120 ms').toEqual([
        { part: 'circle', duration: SHEET_IN, delay: 0, spring: true },
        { part: 'path', duration: 240, delay: 120, spring: false },
      ]);
      await page.waitForTimeout(600);
      const tops = await page.evaluate(() => window.__tops);
      const steps = tops.slice(1).map((top, i) => Math.abs(top - tops[i]));
      expect(Math.max(...steps), 'the sheet top glides instead of jumping').toBeLessThan(6);
      await expect(sheet).toHaveCount(0, { timeout: 4000 });
      await expect(page.getByRole('heading', { level: 1 }), 'the title stays').toHaveText('Guests');
      await expect(page.getByRole('status').filter({ hasText: 'Guest checked in.' })).toBeAttached();
    });

  test("Home's New event returns with the closing Create sheet, not after it", async ({ page }) => {
    await installStudio(page);
    await screen(page, '#events');
    const button = page.locator('.studio-home-new');
    await button.click();
    await expect(page.locator("[data-slot='dialog-content']")).toBeVisible();
    await expect(button).toBeHidden();
    await page.waitForTimeout(SHEET_IN + 100);
    await page.keyboard.press('Escape');
    const closing = await page.evaluate(() => {
      const node = document.querySelector('.studio-home-new');
      return {
        sheet: !!document.querySelector("[data-slot='dialog-content'][data-closed]"),
        visibility: getComputedStyle(node).visibility,
        fade: node.getAnimations().filter((a) => a.transitionProperty === 'opacity').map((a) => a.effect.getComputedTiming().duration),
      };
    });
    expect(closing, 'it fades back in over the sheet exit while the sheet is still leaving').toEqual({ sheet: true, visibility: 'visible', fade: [SHEET_OUT] });
  });

  test('reduced motion lands every open, close and send on its final state with nothing moving', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installChat(page);
    await startProbe(page);
    await send(page, 'Reduced');
    await expect(page.getByText(reply(1).trim())).toBeVisible();
    await page.locator('header.studio-header').getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator("[data-slot='dialog-content']")).toHaveCount(0);
    const probe = await stopProbe(page);
    expect(probe.animations.filter((a) => a.duration > 0), 'no animation or transition runs').toEqual([]);
  });
});
