import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { eventId, installStudio, screen } from './fixture.mjs';

const evidence = 'work/rsvp-audit/qr-transparent';
const immutableSlug = 'a0000000-0000-4000-8000-000000000011';
const pixel = (png, x, y) => {
  const offset = (y * png.width + x) * 4;
  return [...png.data.subarray(offset, offset + 4)];
};

for (const alias of [null, 'dinner-with-neighbours']) {
  test(`Transparent artwork uses a scannable light surface across themes and downloads (${alias ?? 'immutable link'})`, async ({
    page,
  }) => {
    await mkdir(evidence, { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await installStudio(page);
    await page.evaluate(
      await readFile(
        new URL('../fixtures/organizer-ui-browser.js', import.meta.url),
        'utf8',
      ),
    );
    await page.evaluate(
      ({ eventId, immutableSlug, alias }) => {
        Object.assign(window.__operationsQA.registrations.get(eventId), {
          slug: immutableSlug,
          publicSlug: alias,
          state: 'open',
        });
      },
      { eventId, immutableSlug, alias },
    );
    await screen(page, '#guests/' + eventId);
    await page
      .getByRole('button', { name: 'View QR code', exact: true })
      .click();
    const image = page.getByRole('img', {
      name: 'QR code for the public RSVP page',
      exact: true,
    });
    await expect(image).toHaveJSProperty('naturalWidth', 1024);
    await expect(image).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const src = await image.getAttribute('src');
    const preview = PNG.sync.read(Buffer.from(src.split(',')[1], 'base64'));
    expect(pixel(preview, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(preview, 512, 32)).toEqual([0, 0, 0, 0]);
    expect(pixel(preview, 144, 144)).toEqual([0, 0, 0, 0]);
    for (const [x, y] of [
      [140, 179],
      [179, 140],
      [806, 179],
      [179, 806],
    ])
      expect(pixel(preview, x, y)).toEqual([0, 0, 0, 0]);
    for (const [x, y] of [
      [120, 179],
      [179, 179],
      [243, 243],
      [845, 179],
      [179, 845],
    ])
      expect(pixel(preview, x, y)).toEqual([82, 102, 235, 255]);

    const dialog = page.getByRole('dialog', {
      name: 'Event QR code',
      exact: true,
    });
    // The public link is the shared LinkField: the full URL in its title, Copy inside it.
    await expect(dialog.locator('.ds-link-field-text')).toHaveAttribute(
      'title',
      new URL('/e/' + (alias ?? immutableSlug), page.url()).href,
    );
    const light = PNG.sync.read(await image.screenshot());
    expect(pixel(light, 0, 0)).toEqual([255, 255, 255, 255]);
    const expectedUrl = new URL('/e/' + (alias ?? immutableSlug), page.url())
      .href;
    expect(
      jsQR(new Uint8ClampedArray(light.data), light.width, light.height)?.data,
    ).toBe(expectedUrl);
    await page.screenshot({
      path: evidence + '/light-' + (alias ? 'alias' : 'immutable') + '.png',
    });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expect(image).toHaveAttribute('src', src);
    const dark = PNG.sync.read(await image.screenshot());
    const background = await dialog.evaluate((element) =>
      getComputedStyle(element)
        .backgroundColor.match(/[\d.]+/g)
        .map(Number),
    );
    expect(pixel(dark, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(background.slice(0, 3).every((channel) => channel < 64)).toBe(true);
    expect(
      jsQR(new Uint8ClampedArray(dark.data), dark.width, dark.height)?.data,
    ).toBe(expectedUrl);
    await page.screenshot({
      path: evidence + '/dark-' + (alias ? 'alias' : 'immutable') + '.png',
    });

    const ready = page.waitForEvent('download');
    await dialog
      .getByRole('button', { name: 'Download QR code', exact: true })
      .click();
    const download = await ready;
    const path = evidence + '/' + (alias ? 'alias' : 'immutable') + '.png';
    await download.saveAs(path);
    const exported = PNG.sync.read(await readFile(path));
    expect(exported.width).toBe(1024);
    expect(exported.height).toBe(1024);
    expect(exported.data.equals(preview.data)).toBe(true);
    expect(pixel(exported, 0, 0)).toEqual([0, 0, 0, 0]);
  });
}
