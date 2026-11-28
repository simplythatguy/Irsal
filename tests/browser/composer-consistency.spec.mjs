import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// Every composer is the same 52px pill (docs/STUDIO-UI.md → Composer): Create, the host
// composer on the event page, the Chat panel and an Inbox reply, empty or holding a message
// longer than its line. Only the tall composer (Expand) leaves the pill, for 20px corners.
const long =
  'Make the poster warmer and add the date line under the title, then move the venue to the bottom and use a bolder typeface for the headline';

const places = [
  ['event page', '#event/' + eventId],
  ['Chat panel', '#event/' + eventId + '?chat=open'],
  ['Create', '#events?create=1'],
  ['Inbox', '#inbox?view=messages'],
];

async function pill(page, field) {
  return field.evaluate((node) => {
    const bar = node.closest('.create-event-field, .image-chat-composer, .ibx-compose');
    const box = bar.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(bar).borderTopLeftRadius);
    return { height: Math.round(box.height), ratio: +(Math.min(radius, box.height / 2) / box.height).toFixed(2) };
  });
}

for (const width of [1440, 390])
  test(`every composer is the same 52px pill, empty and with a long message, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await installStudio(page);
    const seen = [];
    for (const [name, hash] of places) {
      await screen(page, '#events');
      await screen(page, hash);
      if (name === 'Inbox') await page.locator('.inbox-conversation').first().click();
      const field = page.getByRole('textbox', { name: /^(Message Irsal|Describe your event|Message)$/ }).last();
      await expect(field, name).toBeVisible();
      for (const text of ['', long]) {
        await field.fill(text);
        await expect.poll(() => pill(page, field), `${name} ${text ? 'long' : 'empty'}`).toEqual({ height: 52, ratio: 0.5 });
        if (width === 390) {
          const bounds = await field.boundingBox();
          expect(bounds.height, `${name} keeps a 44px text hit area`).toBeGreaterThanOrEqual(44);
          await field.evaluate(node => node.blur());
          await field.click({ position: { x: bounds.width / 2, y: 2 } });
          await expect(field, 'tapping above the visible line focuses the message').toBeFocused();
        }
      }
      seen.push(name);
    }
    expect(seen).toEqual(places.map(([name]) => name));
  });

for (const [name, hash] of places.filter(([name]) => name !== 'Chat panel'))
  test(`${name}: a message longer than the pill offers Expand, and the tall composer takes 20px corners`, async ({ page }) => {
    if (name === 'Create') await page.setViewportSize({ width: 390, height: 844 });
    await installStudio(page);
    await screen(page, '#events');
    await screen(page, hash);
    if (name === 'Inbox') await page.locator('.inbox-conversation').first().click();
    const field = page.getByRole('textbox', { name: /^(Message Irsal|Describe your event|Message)$/ }).last();
    await field.fill('Warmer');
    await expect(page.getByRole('button', { name: 'Expand message' })).toBeHidden();
    await field.fill(long);
    await page.getByRole('button', { name: 'Expand message' }).click();
    await expect
      .poll(() => field.evaluate((node) => getComputedStyle(node.closest('.create-event-field, .image-chat-composer, .ibx-compose')).borderTopLeftRadius))
      .toBe('20px');
    await expect.poll(() => field.evaluate((node) => node.clientHeight), 'the tall composer shows more than one line').toBeGreaterThanOrEqual(72);
    if (name === 'Create') {
      const [cover, rows] = await Promise.all([page.locator('.create-event-cover').boundingBox(), page.locator('.create-event-rows').boundingBox()]);
      expect(cover.y + cover.height, 'the sheet scrolls rather than sliding the poster over its rows').toBeLessThanOrEqual(rows.y);
    }
    await page.getByRole('button', { name: 'Collapse message' }).click();
    await expect.poll(() => pill(page, field)).toEqual({ height: 52, ratio: 0.5 });
    await page.getByRole('button', { name: 'Expand message' }).click();
    await field.fill('');
    await field.fill('Warmer');
    await expect.poll(() => pill(page, field), 'a fresh message starts in the pill').toEqual({ height: 52, ratio: 0.5 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await field.fill('Make the poster warmer and put the date underneath the title.');
    await expect(page.getByRole('button', { name: 'Expand message' })).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('button', { name: 'Expand message' }), 'resizing offers Expand without another keystroke').toBeVisible();
  });
