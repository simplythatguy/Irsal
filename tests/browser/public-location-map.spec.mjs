import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { publicAttendeeEvent } from '../fixtures/public-attendee-browser.mjs';
import { installPublic, openEvent, submitValidOrder } from './public-fixture.mjs';
import { openHost } from './host-page-fixture.mjs';

test.use({ timezoneId: 'America/Edmonton' });

const mapsDouble = await readFile(new URL('../fixtures/location-maps-browser.js', import.meta.url), 'utf8');
const point = { lat: 53.5408, lng: -113.4912 };
const place = 'Garden Hall, Edmonton';
const pinned = { ...structuredClone(publicAttendeeEvent), location: { address: place, ...point } };
// Enough reviewed text that the Location section starts well below a phone's first screen.
const longRead = { ...pinned, description: Array.from({ length: 30 }, (_, i) => 'Paragraph ' + (i + 1) + ' of the evening.').join('\n\n') };
const section = (page) => page.locator('section[aria-labelledby="ep-location"]');
const live = (page) => section(page).locator('.ep-location-live[data-shown]');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function withMaps(page, country = 'CA') {
  await page.addInitScript({ content: mapsDouble + '\nwindow.__mapsQA.country = ' + JSON.stringify(country) + ';' });
}

async function mapState(page) {
  return page.evaluate(() => {
    const qa = window.__mapsQA;
    const map = qa.latest();
    return { imports: qa.imports, mode: map?.mode, center: map?.center, zoom: map?.zoom, marker: qa.markers.at(-1)?.position, maps: qa.maps.length };
  });
}

const inside = (inner, outer, label) => {
  expect(inner.x, label + ' left').toBeGreaterThanOrEqual(outer.x - 0.5);
  expect(inner.y, label + ' top').toBeGreaterThanOrEqual(outer.y - 0.5);
  expect(inner.x + inner.width, label + ' right').toBeLessThanOrEqual(outer.x + outer.width + 0.5);
  expect(inner.y + inner.height, label + ' bottom').toBeLessThanOrEqual(outer.y + outer.height + 0.5);
};

test('the read-only map loads only near the viewport and offers no way to move the pin', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withMaps(page);
  const chunks = [];
  page.on('request', (request) => {
    if (/live-location-map|location-map-view/.test(request.url())) chunks.push(request.url());
  });
  const observed = await installPublic(page, { event: longRead });
  await openEvent(page);
  await page.waitForTimeout(500);
  expect(chunks, 'the map code waits for the section').toEqual([]);
  expect((await mapState(page)).imports).toEqual([]);
  await expect(section(page).getByRole('img', { name: 'Map of ' + place })).toBeAttached();
  await section(page).scrollIntoViewIfNeeded();
  await expect(live(page)).toBeVisible();
  expect(chunks.length).toBeGreaterThan(0);
  const state = await mapState(page);
  expect(state.imports).toEqual(expect.arrayContaining(['maps', 'marker', 'geocoding']));
  expect(state.imports).not.toContain('maps3d');
  expect(state.center).toEqual(point);
  expect(state.marker).toEqual(point);
  const map = section(page).getByRole('application', { name: 'Map of ' + place });
  await expect(map).toHaveAttribute('tabindex', '-1');
  await expect(map).not.toHaveAttribute('aria-describedby');
  await expect(section(page).getByRole('img', { name: 'Map of ' + place })).toHaveCount(0);
  for (const name of ['Pin mode', 'Save to saved places', 'Saved pins', 'Remove location', 'Remove pin', 'Search address'])
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Search venue or address' })).toHaveCount(0);
  await expect(page.getByText('Press Enter to place the pin', { exact: false })).toHaveCount(0);
  await expect(button(section(page), '3D')).toBeVisible();
  await expect(button(section(page), 'Map')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__mapsQA.click({ lat: 53.541, lng: -113.492 }));
  expect((await mapState(page)).marker, 'a click never moves the reviewed pin').toEqual(point);
  await button(section(page), 'Satellite').click();
  await expect(section(page).locator('[aria-label="2D satellite map"]')).toBeAttached();
  await page.evaluate(() => {
    window.__mapsQA.pan({ lat: 53.55, lng: -113.5 });
    window.__mapsQA.latest().zoom = 15;
  });
  await button(section(page), 'Recenter to pin').click();
  await expect.poll(async () => (await mapState(page)).center).toEqual(point);
  expect((await mapState(page)).zoom).toBe(19);
  await page.evaluate(() => window.__mapsQA.click({ lat: 53.541, lng: -113.492 }));
  expect((await mapState(page)).marker).toEqual(point);
  await button(section(page), '3D').click();
  await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
  expect((await mapState(page)).mode).toBe('3d');
  await page.setViewportSize({ width: 1280, height: 844 });
  await button(section(page), 'Move map up').click();
  expect((await mapState(page)).center.lat).toBeGreaterThan(point.lat);
  expect((await mapState(page)).marker).toEqual(point);
  await button(section(page), 'Zoom in').focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.__mapsQA.latest().range)).toBeLessThan(700);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__mapsQA.click({ lat: 53.541, lng: -113.492 }));
  await map.focus();
  await page.keyboard.press('Enter');
  expect((await mapState(page)).marker, '3D never grants pin authority').toEqual(point);
  await page.evaluate(() => window.__mapsQA.pan({ lat: 53.55, lng: -113.5 }));
  await button(section(page), 'Recenter to pin').click();
  await expect.poll(async () => (await mapState(page)).center).toEqual(point);
  expect(observed.reservations).toEqual([]);
  expect(observed.management).toEqual([]);
  expect(observed.blocked).toEqual([]);
});

for (const { country, location, eligible } of [
  { country: 'US', location: { lat: 40.758, lng: -73.9855 }, eligible: true },
  { country: 'CA', location: point, eligible: true },
  { country: 'MX', location: { lat: 19.4326, lng: -99.1332 }, eligible: false },
  { country: 'GB', location: { lat: 51.5074, lng: -0.1278 }, eligible: false },
  { country: 'GL', location: { lat: 64.1814, lng: -51.6941 }, eligible: false },
  { country: null, location: point, eligible: false },
]) {
  test(`public 3D eligibility follows the reviewed point's ${country ?? 'missing'} country`, async ({ page }) => {
    await withMaps(page, country);
    const observed = await installPublic(page, { event: { ...pinned, location: { address: place, ...location } } });
    await openEvent(page);
    await section(page).scrollIntoViewIfNeeded();
    await expect(live(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__mapsQA.geocodes.length)).toBe(1);
    if (eligible) await expect(button(section(page), '3D')).toBeVisible();
    else await expect(button(section(page), '3D')).toHaveCount(0);
    await button(section(page), 'Satellite').click();
    expect((await mapState(page)).center).toEqual(location);
    expect((await mapState(page)).marker).toEqual(location);
    expect((await mapState(page)).imports).not.toContain('maps3d');
    expect(await page.evaluate(() => window.__mapsQA.geocodes)).toEqual([{ location }]);
    expect(observed.blocked).toEqual([]);
  });
}

for (const width of [360, 400]) {
  test(`narrow desktop 3D error recovery stays clickable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await withMaps(page);
    const observed = await installPublic(page, { event: pinned });
    await openEvent(page);
    await page.addStyleTag({ content: `.ep-location-map { width: ${width}px; height: 240px; }` });
    await section(page).scrollIntoViewIfNeeded();
    await expect(live(page)).toBeVisible();
    await button(section(page), '3D').click();
    await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
    await page.evaluate(() => window.__mapsQA.fail());
    await expect(section(page).getByRole('alert')).toBeVisible();
    await button(section(page), 'Try again').click({ timeout: 3000 });
    await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
    expect((await mapState(page)).mode).toBe('3d');
    await page.evaluate(() => window.__mapsQA.fail());
    await page.screenshot({ path: `work/maps-camera-narrow-${width}-error.png` });
    await button(section(page), 'Use 2D').click({ timeout: 3000 });
    await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
    expect((await mapState(page)).mode).toBe('2d');
    expect((await mapState(page)).marker).toEqual(point);
    expect(observed.reservations).toEqual([]);
    expect(observed.management).toEqual([]);
    expect(observed.blocked).toEqual([]);
  });
}

test('public 3D failure recovers to 2D with the reviewed pin and no mutation controls', async ({ page }) => {
  await withMaps(page);
  const observed = await installPublic(page, { event: pinned });
  await openEvent(page);
  await section(page).scrollIntoViewIfNeeded();
  await expect(live(page)).toBeVisible();
  await button(section(page), '3D').click();
  await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
  await page.evaluate(() => window.__mapsQA.fail());
  await expect(section(page).getByRole('alert')).toHaveText(/3D map could not load/);
  await button(section(page), 'Use 2D').click();
  await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
  expect((await mapState(page)).mode).toBe('2d');
  expect((await mapState(page)).marker).toEqual(point);
  await expect(page.getByRole('button', { name: 'Pin mode' })).toHaveCount(0);
  expect(observed.reservations).toEqual([]);
  expect(observed.management).toEqual([]);
  expect(observed.blocked).toEqual([]);
});

test('without a Maps key the pinned spot keeps the drawn map at the same size', async ({ page }) => {
  await installPublic(page, { event: pinned });
  const configs = [];
  await page.route('**/api/maps/public-config', (route) => {
    configs.push(route.request().method());
    return route.fulfill({ json: { available: false } });
  });
  await openEvent(page);
  await section(page).scrollIntoViewIfNeeded();
  await expect.poll(() => configs).toEqual(['GET']);
  await page.waitForTimeout(300);
  const drawn = section(page).getByRole('img', { name: 'Map of ' + place });
  await expect(drawn).toBeVisible();
  await expect(section(page).locator('.ep-location-live')).toHaveCount(0);
  await expect(section(page).getByRole('application')).toHaveCount(0);
  const box = await section(page).locator('.ep-location-map').boundingBox();
  expect(box.height).toBe(300);
  inside(await drawn.boundingBox(), box, 'drawn map');
  await expect(section(page).getByRole('link', { name: /Directions/ })).toHaveAttribute('href', /53\.5408/);
});

test('a venue without a pin keeps its text and Directions, and loads no map', async ({ page }) => {
  await withMaps(page);
  const observed = await installPublic(page, { event: publicAttendeeEvent });
  await openEvent(page);
  await section(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await expect(section(page)).toContainText(place);
  await expect(section(page).getByRole('link', { name: /Directions/ })).toHaveAttribute(
    'href',
    'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place),
  );
  await expect(section(page).locator('.ep-location-map')).toHaveCount(0);
  expect((await mapState(page)).imports).toEqual([]);
  expect(observed.blocked).toEqual([]);
});

for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
  test(`the map sits inside its section with its actions under it at ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await withMaps(page);
    await installPublic(page, { event: pinned });
    await openEvent(page);
    await section(page).scrollIntoViewIfNeeded();
    await expect(live(page)).toBeVisible();
    const area = await section(page).boundingBox();
    const heading = await section(page).getByRole('heading', { name: 'Location' }).boundingBox();
    const box = await section(page).locator('.ep-location-map').boundingBox();
    inside(box, area, 'map box');
    expect(box.x, 'one left edge with the heading').toBeCloseTo(heading.x, 0);
    expect(await section(page).locator('.ep-location-map').evaluate((node) => getComputedStyle(node).borderTopLeftRadius)).toBe('20px');
    const toolbar = section(page).locator('.studio-location-map-toolbar');
    inside(await toolbar.boundingBox(), box, 'view choices');
    expect(await toolbar.evaluate((node) => getComputedStyle(node).borderTopLeftRadius)).toBe('14px');
    const recenter = await button(section(page), 'Recenter to pin').boundingBox();
    inside(recenter, box, 'Recenter');
    expect(recenter.height).toBeGreaterThanOrEqual(width <= 640 ? 44 : 36);
    for (const name of ['Map', 'Satellite', '3D'])
      expect((await button(section(page), name).boundingBox()).height).toBeGreaterThanOrEqual(width <= 640 ? 44 : 36);
    const directions = await section(page).getByRole('link', { name: /Directions/ }).boundingBox();
    expect(directions.y, 'Directions sits under the map').toBeGreaterThanOrEqual(box.y + box.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);

    await submitValidOrder(page);
    await page.getByRole('dialog', { name: 'You’re in', exact: true }).getByRole('button', { name: 'View ticket', exact: true }).click();
    const guide = page.getByRole('region', { name: 'Plan your arrival' });
    await guide.scrollIntoViewIfNeeded();
    await expect(guide.locator('.ep-location-live[data-shown]')).toBeVisible();
    const ticketMap = await guide.locator('.ep-location-map').boundingBox();
    inside(ticketMap, await guide.boundingBox(), 'ticket map');
    inside(await button(guide, 'Recenter to pin').boundingBox(), ticketMap, 'ticket Recenter');
    for (const name of [/Directions/, /Add to calendar/]) {
      const action = await guide.getByRole('link', { name }).boundingBox();
      expect(action.y, 'ticket actions sit under the map').toBeGreaterThanOrEqual(ticketMap.y + ticketMap.height);
      expect(action.x).toBeGreaterThanOrEqual(ticketMap.x - 0.5);
      expect(action.x + action.width).toBeLessThanOrEqual(ticketMap.x + ticketMap.width + 0.5);
    }
  });
}

test('View as guest shows the reviewed spot on the same read-only map', async ({ page }) => {
  await withMaps(page);
  const host = await openHost(page, 'live', { spot: true });
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'View as guest', exact: true }).click();
  await section(page).scrollIntoViewIfNeeded();
  await expect(live(page)).toBeVisible();
  expect((await mapState(page)).marker).toEqual({ lat: 53.52, lng: -113.52 });
  await expect(page.getByRole('button', { name: 'Pin mode' })).toHaveCount(0);
  await expect(button(section(page), 'Recenter to pin')).toBeEnabled();
  expect(host.blocked).toEqual([]);
});

const shots = process.env.IRSAL_MAP_SHOTS_DIR;
// The Maps double paints a plain surface; its label moves to the centre so a capture says so.
const simulatedLabel = '.studio-location-map-canvas > span, gmp-map-3d > span { position: absolute; inset: 50% auto auto 50%; translate: -50% -50%; padding: 0 !important; }';
const stage = process.env.IRSAL_MAP_SHOTS_STAGE;

for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
  test(`capture the Location section at ${width}px ${theme}`, async ({ page }) => {
    test.skip(!shots || !stage, 'Set IRSAL_MAP_SHOTS_DIR and IRSAL_MAP_SHOTS_STAGE to capture.');
    await mkdir(shots, { recursive: true });
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await withMaps(page);
    await installPublic(page, { event: pinned });
    await openEvent(page);
    await page.addStyleTag({ content: simulatedLabel });
    await section(page).evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${shots}/map-${stage}-${width}-${theme}.png` });
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await page.setViewportSize({ width: 1440, height: 844 });
    await openHost(page, 'live', { spot: true, dark: theme === 'dark' });
    await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'View as guest', exact: true }).click();
    await page.addStyleTag({ content: simulatedLabel });
    await page.setViewportSize({ width, height: 844 });
    await section(page).evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${shots}/map-${stage}-${width}-${theme}-preview.png` });
  });
}
