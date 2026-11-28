import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import sharp from 'sharp';
import {
  eventId,
  installStudio,
  screen,
  expectInViewport,
} from './fixture.mjs';
import { installPublicRoutes } from './public-route-fixture.mjs';

const evidence = 'work/rsvp-audit/qr-link';
const immutableSlug = 'a0000000-0000-4000-8000-000000000011';
const downloadButton = (page) =>
  page.getByRole('button', { name: 'Download QR code', exact: true });
const previewButton = (page) =>
  page.getByRole('button', { name: 'View QR code', exact: true });
const previewImage = (page) =>
  page.getByRole('img', {
    name: 'QR code for the public RSVP page',
    exact: true,
  });

async function openQr(page) {
  await previewButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Event QR code', exact: true });
  await expect(dialog).toBeVisible();
  // On phones the sheet rises from the bottom; measure and decode it once it has settled.
  await dialog.evaluate((sheet) =>
    // A replaced transition also settles when its animation is cancelled.
    Promise.allSettled(
      sheet
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await expectInViewport(previewImage(page));
  await expect(previewImage(page)).toHaveJSProperty('naturalWidth', 1024);
  const png = PNG.sync.read(await previewImage(page).screenshot());
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  expect(decoded).not.toBeNull();
  return decoded.data;
}

async function closeQr(page) {
  await page
    .getByRole('dialog', { name: 'Event QR code', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Event QR code', exact: true }),
  ).toHaveCount(0);
}

async function installOrganizer(page, registration = {}) {
  await installStudio(page);
  await page.evaluate(
    await readFile(
      new URL('../fixtures/organizer-ui-browser.js', import.meta.url),
      'utf8',
    ),
  );
  await page.evaluate(
    ({ eventId, registration, immutableSlug }) => {
      const current = window.__operationsQA.registrations.get(eventId);
      Object.assign(current, {
        slug: immutableSlug,
        state: 'open',
        ...registration,
      });
    },
    { eventId, registration, immutableSlug },
  );
}

async function downloadQr(page, filename) {
  if (!(await downloadButton(page).isVisible())) await openQr(page);
  const ready = page.waitForEvent('download');
  await downloadButton(page).click();
  const download = await ready;
  expect(download.suggestedFilename()).toBe('irsal-rsvp-qr.png');
  const path = evidence + '/' + filename;
  await download.saveAs(path);
  expect(await download.failure()).toBeNull();
  const png = PNG.sync.read(await readFile(path));
  expect(png.width).toBe(1024);
  expect(png.height).toBe(1024);
  expect([...png.data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  const pixels = await sharp(path)
    .flatten({ background: '#FFFFFF' })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const decoded = jsQR(new Uint8ClampedArray(pixels), png.width, png.height);
  expect(decoded).not.toBeNull();
  return decoded.data;
}

test.beforeEach(async () => {
  await mkdir(evidence, { recursive: true });
});

for (const width of [390, 1440])
  test(`Scan keeps the page's QR in the Guests header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
    await installOrganizer(page, { slug: immutableSlug });
    await screen(page, '#event/' + eventId + '/guests');
    await expect(previewButton(page)).toBeVisible();
    await screen(page, '#event/' + eventId + '/guests?mode=scan');
    await expect(page.getByRole('button', { name: 'Start camera', exact: true })).toBeVisible();
    await expect(previewButton(page)).toBeVisible();
  });

test('Guest list shows a scannable RSVP QR without downloading and its download opens the real public route', async ({
  page,
  context,
}) => {
  const publicPage = await context.newPage();
  const fixture = await installPublicRoutes(publicPage);
  try {
    const slug = fixture.event.slug;
    expect(slug).toMatch(/^[a-f0-9-]{36}$/);
    await installOrganizer(page, { slug });
    await screen(page, '#guests/' + eventId);
    let downloads = 0;
    page.on('download', () => downloads++);
    expect(await openQr(page)).toBe(new URL('/e/' + slug, page.url()).href);
    expect(downloads).toBe(0);
    const decoded = await downloadQr(page, 'default-rsvp-qr.png');
    expect(decoded).toBe(new URL('/e/' + slug, page.url()).href);
    await page.screenshot({
      path: evidence + '/guest-list-qr-action.png',
      fullPage: true,
    });
    await publicPage.goto(decoded);
    await expect(
      publicPage.getByRole('heading', {
        name: 'Dinner with neighbours',
        exact: true,
      }),
    ).toBeVisible();
    expect(
      fixture.calls.some(
        (call) =>
          call.path === '/api/events/public/' + slug && call.method === 'GET',
      ),
    ).toBe(true);
    expect(fixture.blocked).toEqual([]);
    await publicPage.screenshot({
      path: evidence + '/decoded-rsvp-page.png',
      fullPage: true,
    });
  } finally {
    await fixture.close();
  }
});

test('Form and page downloads the reviewed public alias while registration is closed on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await installOrganizer(page, {
    state: 'closed',
    publicSlug: 'dinner-with-neighbours',
  });
  await screen(page, '#guests/' + eventId);
  await expectInViewport(previewButton(page));
  expect(
    (await previewButton(page).boundingBox()).height,
  ).toBeGreaterThanOrEqual(44);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: evidence + '/guest-list-qr-phone.png',
    fullPage: true,
  });
  await screen(page, '#guests/' + eventId + '?view=form');
  await expect(
    page.getByText('Registration closed', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View page', exact: true }),
  ).toHaveAttribute('href', '/e/dinner-with-neighbours');
  // One group, one width: the link field and its two icon utilities span the page's column.
  const group = await page.locator('.v2m-link-actions').evaluate((row) => {
    const box = (el) => el.getBoundingClientRect();
    const column = box(row.closest('.event-page-block'));
    const items = [...row.children].map(box);
    return {
      edges: [Math.round(items[0].left - column.left), Math.round(column.right - items.at(-1).right)],
      heights: items.map((item) => Math.round(item.height)),
      bordered: [...row.children].slice(1).filter((el) => getComputedStyle(el).borderTopColor !== 'rgba(0, 0, 0, 0)').length,
    };
  });
  expect(group).toEqual({ edges: [0, 0], heights: [44, 44, 44], bordered: 0 });
  expect(await openQr(page)).toBe(
    new URL('/e/dinner-with-neighbours', page.url()).href,
  );
  await expectInViewport(downloadButton(page));
  expect(await downloadQr(page, 'closed-alias-rsvp-qr.png')).toBe(
    new URL('/e/dinner-with-neighbours', page.url()).href,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      window.__organizerQA.calls.filter((call) => call.method !== 'GET'),
    ),
  ).toEqual([]);
  await page.screenshot({
    path: evidence + '/closed-page-qr-phone.png',
    fullPage: true,
  });
});

test('Unpublished event pages do not offer a QR preview or download in either entry point', async ({
  page,
}) => {
  await installOrganizer(page, {
    state: 'draft',
    publicSlug: 'previous-public-link',
  });
  await screen(page, '#guests/' + eventId);
  await expect(page.getByRole('heading', { name: 'Guests', level: 1 })).toBeVisible();
  await expect(downloadButton(page)).toHaveCount(0);
  await expect(previewButton(page)).toHaveCount(0);
  await screen(page, '#guests/' + eventId + '?view=form');
  await expect(
    page.getByRole('button', { name: 'Review and publish', exact: true }),
  ).toBeVisible();
  await expect(downloadButton(page)).toHaveCount(0);
  await expect(previewButton(page)).toHaveCount(0);
});

for (const alias of ['abc', '3b142e445231ac93e01b4a', 'a'.repeat(64)])
  for (const colorScheme of ['light', 'dark'])
    test(`A ${alias.length}-character public alias decodes in the ${colorScheme} phone preview and transparent download`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 760 });
      await page.emulateMedia({ colorScheme });
      await installOrganizer(page, { publicSlug: alias });
      await screen(page, '#guests/' + eventId);
      const expectedUrl = new URL('/e/' + alias, page.url()).href;
      expect(await openQr(page)).toBe(expectedUrl);
      expect(
        await downloadQr(page, `boundary-${alias.length}-${colorScheme}.png`),
      ).toBe(expectedUrl);
      expect(
        await page.evaluate(() =>
          window.__organizerQA.calls.filter((call) => call.method !== 'GET'),
        ),
      ).toEqual([]);
    });

test('QR description text stays clear of Close at 320 pixels', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ colorScheme: 'light' });
  await installOrganizer(page, { publicSlug: 'dinner-with-neighbours' });
  await screen(page, '#guests/' + eventId);
  expect(await openQr(page)).toBe(
    new URL('/e/dinner-with-neighbours', page.url()).href,
  );
  const overlaps = await page
    .getByRole('dialog', { name: 'Event QR code', exact: true })
    .evaluate((dialog) => {
      const close = dialog.querySelector('[data-slot="dialog-close"]');
      const description = dialog.querySelector(
        '[data-slot="dialog-description"]',
      );
      const bounds = close.getBoundingClientRect();
      const text = document.createTreeWalker(description, NodeFilter.SHOW_TEXT);
      const overlaps = [];
      while (text.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(text.currentNode);
        for (const fragment of range.getClientRects())
          if (
            fragment.left < bounds.right &&
            fragment.right > bounds.left &&
            fragment.top < bounds.bottom &&
            fragment.bottom > bounds.top
          )
            overlaps.push({
              left: fragment.left,
              right: fragment.right,
              top: fragment.top,
              bottom: fragment.bottom,
            });
      }
      return overlaps;
    });
  expect(overlaps).toEqual([]);
});

test('A PNG creation failure shows an error without a download and the same action retries', async ({
  page,
}) => {
  await installOrganizer(page);
  await screen(page, '#guests/' + eventId);
  await openQr(page);
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.evaluate(() => {
    const prototype = HTMLCanvasElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'toBlob');
    Object.defineProperty(prototype, 'toBlob', {
      ...descriptor,
      value(callback) {
        Object.defineProperty(prototype, 'toBlob', descriptor);
        callback(null);
      },
    });
  });
  await downloadButton(page).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'The QR code could not be downloaded.' }),
  ).toBeVisible();
  await expect(downloadButton(page)).toBeEnabled();
  expect(downloads).toBe(0);
  await page.screenshot({
    path: evidence + '/qr-download-error.png',
    fullPage: true,
  });
  expect(await downloadQr(page, 'retried-rsvp-qr.png')).toBe(
    new URL('/e/' + immutableSlug, page.url()).href,
  );
  expect(downloads).toBe(1);
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'The QR code could not be downloaded.' }),
  ).toHaveCount(0);
});

test('A delayed QR failure cannot add an error after the public link changes or the view closes', async ({
  page,
}) => {
  await installOrganizer(page);
  await screen(page, '#guests/' + eventId);
  const delayPng = async () => {
    if (!(await downloadButton(page).isVisible())) await openQr(page);
    await page.evaluate(() => {
      const prototype = HTMLCanvasElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'toBlob');
      window.__finishQrBlob = null;
      Object.defineProperty(prototype, 'toBlob', {
        ...descriptor,
        value(callback) {
          window.__finishQrBlob = () => {
            Object.defineProperty(prototype, 'toBlob', descriptor);
            callback(null);
          };
        },
      });
    });
    await downloadButton(page).click();
    await page.waitForFunction(
      () => typeof window.__finishQrBlob === 'function',
    );
  };
  const finishPng = () =>
    page.evaluate(async () => {
      window.__finishQrBlob();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
  await delayPng();
  await closeQr(page);
  await page.evaluate((eventId) => {
    const registration = window.__operationsQA.registrations.get(eventId);
    registration.publicSlug = 'updated-rsvp-link';
    registration.revision++;
  }, eventId);
  await screen(page, '#guests/' + eventId + '?view=form');
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(
      page.getByRole('link', { name: 'View page', exact: true }),
    ).toHaveAttribute('href', '/e/updated-rsvp-link', { timeout: 1000 });
  }).toPass();
  await finishPng();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'The QR code could not be downloaded.' }),
  ).toHaveCount(0);
  expect(await downloadQr(page, 'updated-link-rsvp-qr.png')).toBe(
    new URL('/e/updated-rsvp-link', page.url()).href,
  );

  await delayPng();
  await closeQr(page);
  await screen(page, '#guests/' + eventId + '?view=form');
  await expect(
    page.getByRole('heading', { name: 'Event page', level: 1, exact: true }),
  ).toBeVisible();
  await finishPng();
  await screen(page, '#guests/' + eventId + '?view=guests');
  await expect(previewButton(page)).toBeEnabled();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'The QR code could not be downloaded.' }),
  ).toHaveCount(0);
});

test('Preview generation can retry and closing returns keyboard focus without downloading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await installOrganizer(page, { publicSlug: 'dinner-with-neighbours' });
  await screen(page, '#guests/' + eventId + '?view=form');
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.evaluate(() => {
    const prototype = HTMLCanvasElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'toDataURL');
    prototype.toDataURL = function () {
      Object.defineProperty(prototype, 'toDataURL', descriptor);
      throw Error('Simulated preview encoding failure');
    };
  });
  await previewButton(page).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'The QR code could not be displayed.' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Retry QR code', exact: true })
    .click();
  await expectInViewport(previewImage(page));
  await expect(previewImage(page)).toHaveJSProperty('naturalWidth', 1024);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({
    path: evidence + '/qr-preview-phone-dark.png',
    fullPage: true,
  });
  expect(downloads).toBe(0);
  await page.keyboard.press('Escape');
  await expect(previewButton(page)).toBeFocused();
  expect(await openQr(page)).toBe(
    new URL('/e/dinner-with-neighbours', page.url()).href,
  );
  expect(downloads).toBe(0);
});
