import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { installStudio, screen } from './fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';
import { contentSecurityPolicy } from '../../lib/http-security.ts';

const organizationId = '10000000-0000-4000-8000-000000000001';
const address = { label: 'Garden Hall, Edmonton', lat: 53.54, lng: -113.49 };
const precise = { lat: 53.5408, lng: -113.4912 };
const evidence = 'work/location-pin-mode';
const picker = (page) => page.getByRole('region', { name: 'Precise location', exact: true });
const mode = (page, name) => picker(page).getByRole('button', { name, exact: true });
const coordinates = (page) => picker(page).locator('output');

async function openPlaces(page, { point = precise, country = 'CA', replies = [] } = {}) {
  await installStudio(page);
  await page.route('**/api/maps/config', route => route.fulfill({ json: { available: true } }));
  await page.evaluate(await readFile(new URL('../fixtures/location-maps-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(({ country, replies }) => {
    window.__mapsQA.country = country;
    window.__mapsQA.geocodeReplies = replies;
  }, { country, replies });
  await page.evaluate(({ organizationId, address, precise }) => {
    window.__eventQA.savedPins.push({
      id: '10000000-0000-4000-8000-000000000080',
      organizationId, teamId: null, label: 'Garden entrance', address,
      ...precise, revision: 1, updatedAt: new Date().toISOString(),
    }, {
      id: '10000000-0000-4000-8000-000000000081',
      organizationId, teamId: null, label: 'South entrance', address,
      lat: 53.5394, lng: -113.4905, revision: 1, updatedAt: new Date().toISOString(),
    });
  }, { organizationId, address: point === precise ? address : { ...address, ...point }, precise: point });
  await screen(page, '#settings/organizations/' + organizationId);
  await page.getByRole('link', { name: 'Saved places', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved places', exact: true })).toBeVisible();
}

async function chooseSaved(page, name = 'Garden entrance', expected) {
  await picker(page).getByRole('button', { name: 'Saved pins', exact: true }).click();
  await page.locator('.studio-saved-pins').getByRole('button', { name: new RegExp('^' + name) }).click();
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await expect.poll(async () => (await snapshotMap(page)).center).toEqual(
    expected ?? (name === 'South entrance' ? { lat: 53.5394, lng: -113.4905 }
      : name === 'West door' ? { lat: 53.5406, lng: -113.4909 } : precise),
  );
}

async function snapshotMap(page) {
  return page.evaluate(() => {
    const qa = window.__mapsQA;
    const map = qa.latest();
    return {
      imports: qa.imports,
      mode: map?.mode,
      center: map?.center,
      marker: qa.markers.at(-1)?.position,
      instances: qa.maps.length,
      mapType: map?.mapTypeId,
      zoom: map?.zoom,
      range: map?.range,
      heading: map?.heading,
      tilt: map?.tilt ?? map?.options.tilt,
      gestures: map?.options.gestureHandling,
      active2dListeners: qa.maps.filter((item) => item.mode === '2d').map((item) => [...item.listeners.values()].reduce((sum, listeners) => sum + listeners.size, 0)),
      writes: window.__eventQA.writes.filter((write) => write.path.startsWith('/api/saved-pins')),
    };
  });
}

test.beforeAll(async () => { await mkdir(evidence, { recursive: true }); });

test('production map policy permits WebAssembly while blocking JavaScript evaluation', async ({ page }) => {
  const nonce = 'map-csp-probe';
  await page.route('**/map-csp-check', route => route.fulfill({
    contentType: 'text/html',
    headers: { 'Content-Security-Policy': contentSecurityPolicy(nonce) },
    body: `<script nonce="${nonce}">
      window.mapCspResult = {};
      try { new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0])); window.mapCspResult.wasm = 'allowed'; }
      catch (error) { window.mapCspResult.wasm = error.name; }
      try { eval('1 + 1'); window.mapCspResult.javascript = 'allowed'; }
      catch (error) { window.mapCspResult.javascript = error.name; }
      try { new Function('return 1')(); window.mapCspResult.constructor = 'allowed'; }
      catch (error) { window.mapCspResult.constructor = error.name; }
    </script><script>window.untrustedMapScript = true;</script>`,
  }));
  await page.goto('/map-csp-check');
  expect(await page.evaluate(() => ({ ...window.mapCspResult, untrusted: window.untrustedMapScript === true })))
    .toEqual({ wasm: 'allowed', javascript: 'EvalError', constructor: 'EvalError', untrusted: false });
});

test('the map is lazy and a precise saved point survives same-address reuse', async ({ page }) => {
  await openPlaces(page);
  expect((await snapshotMap(page)).imports).toEqual([]);
  await chooseSaved(page);
  await expect(mode(page, '2D')).toHaveCount(0);
  await expect(mode(page, '3D')).toBeVisible();
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  let state = await snapshotMap(page);
  expect(state.imports).not.toContain('maps3d');
  expect(state.center).toEqual(precise);
  expect(state.marker).toEqual(precise);
  await chooseSaved(page, 'South entrance');
  expect((await snapshotMap(page)).center).toEqual({ lat: 53.5394, lng: -113.4905 });
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await expect(coordinates(page)).toHaveText('53.539400, -113.490500');
  state = await snapshotMap(page);
  expect(state.center).toEqual({ lat: 53.5394, lng: -113.4905 });
  expect(state.writes).toEqual([]);
});

test('satellite changes imagery in place and preserves navigation', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await page.evaluate(() => {
    window.__mapsQA.pan({ lat: 53.542, lng: -113.493 });
    window.__mapsQA.latest().zoom = 19;
  });
  await mode(page, 'Satellite').click();
  await expect(mode(page, 'Satellite')).toHaveAttribute('aria-pressed', 'true');
  await expect(picker(page).locator('[aria-label="2D satellite map"]')).toBeVisible();
  expect(await snapshotMap(page)).toMatchObject({
    instances: 1, mapType: 'satellite', center: { lat: 53.542, lng: -113.493 },
    zoom: 19, tilt: 0, marker: precise, writes: [],
  });
  await mode(page, 'Map').click();
  expect(await snapshotMap(page)).toMatchObject({ instances: 1, mapType: 'roadmap', zoom: 19 });
  await mode(page, 'Satellite').click();
  await expect(mode(page, 'Satellite')).toHaveAttribute('aria-pressed', 'true');
  expect(await snapshotMap(page)).toMatchObject({ instances: 1, mapType: 'satellite', marker: precise, writes: [] });
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
});

test(`Recenter animates to a closer view, keeps closer zoom and yields to map input`, async ({ page }) => {
    await openPlaces(page);
    await chooseSaved(page);
    await expect(mode(page, 'Recenter to pin')).toBeEnabled();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    await page.evaluate(() => {
      window.__mapsQA.pan({ lat: 53.55, lng: -113.51 });
      Object.assign(window.__mapsQA.latest(), { zoom: 16, cameraHistory: [] });
    });
    await mode(page, 'Recenter to pin').click();
    await page.clock.runFor(400);
    let state = await snapshotMap(page);
    expect(state.center.lat).toBeGreaterThan(53.5408);
    expect(state.center.lat).toBeLessThan(53.55);
    expect(state.zoom).toBeGreaterThan(16);
    expect(state.zoom).toBeLessThan(19);
    await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
    await page.clock.runFor(600);
    expect(await snapshotMap(page)).toMatchObject({ center: precise, zoom: 19, marker: precise, writes: [] });
    expect(await page.evaluate(() => window.__mapsQA.latest().cameraHistory.length)).toBeGreaterThan(3);

    await page.evaluate(() => {
      window.__mapsQA.pan({ lat: 53.55, lng: -113.51 });
      Object.assign(window.__mapsQA.latest(), { zoom: 21, cameraHistory: [] });
    });
    await mode(page, 'Recenter to pin').click();
    await page.clock.runFor(1000);
    expect(await snapshotMap(page)).toMatchObject({ center: precise, zoom: 21 });
    const zooms = await page.evaluate(() => window.__mapsQA.latest().cameraHistory.map((frame) => frame.zoom));
    expect(zooms.every((value) => value >= 21)).toBe(true);

    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.55, lng: -113.51 }));
    await mode(page, 'Recenter to pin').click();
    await page.clock.runFor(200);
    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.544, lng: -113.5 }));
    await page.clock.runFor(1000);
    expect((await snapshotMap(page)).center).toEqual({ lat: 53.544, lng: -113.5 });
    await expect(coordinates(page)).toHaveText('53.540800, -113.491200');

    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.55, lng: 179.99 }));
    await mode(page, 'Recenter to pin').click();
    await page.clock.runFor(300);
    state = await snapshotMap(page);
    expect(state.center.lng).toBeLessThan(-140);
    expect(state.center.lng).toBeGreaterThan(-180);
    await page.clock.runFor(700);
    expect((await snapshotMap(page)).center).toEqual(precise);
  });

test(`Recenter snaps across the globe and respects both reduced-motion preferences`, async ({ page }) => {
    await openPlaces(page);
    await chooseSaved(page);
    await expect(mode(page, 'Recenter to pin')).toBeEnabled();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.clock.install();
    for (const policy of ['globe', 'system', 'studio']) {
      await page.emulateMedia({ reducedMotion: policy === 'system' ? 'reduce' : 'no-preference' });
      await page.evaluate((policy) => {
        document.documentElement.dataset.reduceMotion = String(policy === 'studio');
        window.__mapsQA.pan(policy === 'globe' ? { lat: -33.8688, lng: 151.2093 } : { lat: 53.55, lng: -113.51 });
        Object.assign(window.__mapsQA.latest(), { zoom: 16, cameraHistory: [] });
      }, policy);
      await mode(page, 'Recenter to pin').click();
      expect(await snapshotMap(page)).toMatchObject({ center: precise, zoom: 19, marker: precise, writes: [] });
      expect(await page.evaluate(() => window.__mapsQA.latest().cameraHistory.length)).toBeLessThanOrEqual(2);
    }
  });

test('Pin mode alone enables repeated click placement and switches off when browsing again', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  {
    await chooseSaved(page);
    await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
    await expect(mode(page, 'Pin mode')).toHaveAttribute('aria-pressed', 'false');
    await page.evaluate(() => window.__mapsQA.click({ lat: 53.541, lng: -113.492 }));
    await page.evaluate(() => window.__mapsQA.click({ lat: 54.1, lng: -114.1 }));
    await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
    expect((await snapshotMap(page)).marker).toEqual(precise);
    await expect(picker(page).getByRole('alert')).toHaveCount(0);
    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.542, lng: -113.493 }));
    await mode(page, 'Recenter to pin').click();
    await expect.poll(async () => (await snapshotMap(page)).center).toEqual(precise);
    await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
    await picker(page).getByRole('button', { name: 'Pin mode', exact: true }).click();
    await expect(mode(page, 'Pin mode')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => window.__mapsQA.click({ lat: 53.542, lng: -113.493 }));
    await expect(coordinates(page)).toHaveText('53.542000, -113.493000');
    await page.evaluate(() => window.__mapsQA.click({ lat: 54.1, lng: -114.1 }));
    await expect(picker(page).getByRole('alert').filter({ hasText: 'within 5 km' })).toBeVisible();
    await expect(coordinates(page)).toHaveText('53.542000, -113.493000');
    await page.evaluate(() => window.__mapsQA.click({ lat: 53.5412, lng: -113.4914 }));
    await expect(picker(page).getByRole('alert').filter({ hasText: 'within 5 km' })).toHaveCount(0);
    await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
    await mode(page, 'Pin mode').click();
    await page.evaluate(() => window.__mapsQA.click({ lat: 53.543, lng: -113.494 }));
    await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.543, lng: -113.494 }));
    await mode(page, 'Recenter to pin').click();
    await expect.poll(async () => (await snapshotMap(page)).center).toEqual({ lat: 53.5412, lng: -113.4914 });
    await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
  }
  expect((await snapshotMap(page)).writes).toEqual([]);
});

test('Pin mode supports keyboard placement without changing the pin while off', async ({ page }) => {
  await openPlaces(page);
  {
    await chooseSaved(page);
    await expect(mode(page, 'Pin mode')).toBeEnabled();
    const map = picker(page).getByRole('application', { name: 'Location map', exact: true });
    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.542, lng: -113.493 }));
    await map.focus();
    await page.keyboard.press('Enter');
    await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
    await mode(page, 'Pin mode').focus();
    await page.keyboard.press('Space');
    await expect(mode(page, 'Pin mode')).toHaveAttribute('aria-pressed', 'true');
    await map.focus();
    await page.keyboard.press('Enter');
    await expect(coordinates(page)).toHaveText('53.542000, -113.493000');
    await page.evaluate(() => window.__mapsQA.pan({ lat: 53.5412, lng: -113.4914 }));
    await map.dispatchEvent('keydown', { key: 'Enter', repeat: true });
    await expect(coordinates(page)).toHaveText('53.542000, -113.493000');
    await page.keyboard.press('Enter');
    await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
  }
  expect((await snapshotMap(page)).writes).toEqual([]);
});

test('address search, exact pin save, removal and saved-pin reuse', async ({ page }) => {
  await openPlaces(page);
  await picker(page).getByRole('textbox', { name: 'Search venue or address' }).fill('Garden Hall');
  await picker(page).getByRole('button', { name: 'Search address', exact: true }).click();
  await picker(page).getByRole('group', { name: 'Address results' }).getByRole('button', { name: /^Garden Hall/ }).click();
  await expect(coordinates(page)).toHaveText('53.540000, -113.490000');
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await picker(page).getByRole('button', { name: 'Pin mode', exact: true }).click();
  await page.evaluate(() => window.__mapsQA.click({ lat: 53.5406, lng: -113.4909 }));
  await picker(page).getByRole('button', { name: 'Save to saved places', exact: true }).click();
  const save = page.getByRole('dialog', { name: 'Save precise pin', exact: true });
  await save.getByRole('textbox', { name: 'Name', exact: true }).fill('West door');
  await save.getByRole('button', { name: 'Save pin', exact: true }).click();
  await expect(save).toBeHidden();
  const state = await snapshotMap(page);
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0].body).toMatchObject({ organizationId, address: { ...address, placeId: 'fixture-garden-address' }, lat: 53.5406, lng: -113.4909, label: 'West door' });
  await picker(page).getByRole('button', { name: 'Remove location', exact: true }).click();
  await expect(coordinates(page)).toHaveCount(0);
  await chooseSaved(page, 'West door');
  await expect(coordinates(page)).toHaveText('53.540600, -113.490900');
});

test('2D import and late authentication failures recover without changing the selected pin', async ({ page }) => {
  await openPlaces(page);
  await page.evaluate(() => { window.__mapsQA.failNext = 'maps'; });
  await picker(page).getByRole('button', { name: 'Saved pins', exact: true }).click();
  await page.locator('.studio-saved-pins').getByRole('button', { name: /^Garden entrance/ }).click();
  await expect(picker(page).getByRole('alert')).toBeVisible();
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  await picker(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await page.evaluate(() => window.gm_authFailure());
  await expect(picker(page).getByRole('alert')).toHaveText(/could not verify its connection/);
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeDisabled();
  await picker(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  expect((await snapshotMap(page)).writes).toEqual([]);
});

test('2D waits for map tiles and a stalled tile load offers retry without losing the pin', async ({ page }) => {
  await openPlaces(page);
  await page.clock.install();
  await page.evaluate(() => { window.__mapsQA.holdNextTiles = true; });
  await picker(page).getByRole('button', { name: 'Saved pins', exact: true }).click();
  await page.locator('.studio-saved-pins').getByRole('button', { name: /^Garden entrance/ }).click();
  await expect.poll(() => page.evaluate(() => window.__mapsQA.latest()?.mode)).toBe('2d');
  await page.evaluate(() => window.__mapsQA.latest().emit('idle'));
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeDisabled();
  await expect(picker(page).locator('.studio-location-map')).toHaveAttribute('aria-busy', 'true');
  await page.clock.fastForward(20_001);
  await expect(picker(page).getByRole('alert')).toHaveText(/map took too long/);
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  await picker(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await page.clock.runFor(30);
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await expect(picker(page).getByRole('alert')).toHaveCount(0);
});

async function open3D(page) {
  await mode(page, '3D').click();
  await expect(mode(page, '3D')).toHaveAttribute('aria-pressed', 'true');
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  expect((await snapshotMap(page)).mode).toBe('3d');
}

test('recovered 3D camera buttons retain the selected point and recenter closer without resetting the angle', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await mode(page, '3D').click();
  await expect(mode(page, 'Zoom in')).toBeEnabled();
  expect(await snapshotMap(page)).toMatchObject({ range: 700, tilt: 60, heading: 0, gestures: 'GREEDY' });
  await mode(page, 'Pin mode').click();
  await mode(page, 'Zoom in').click();
  expect((await snapshotMap(page)).range).toBeCloseTo(466.666667, 5);
  await mode(page, 'Zoom out').click();
  expect((await snapshotMap(page)).range).toBeCloseTo(700, 5);
  await mode(page, 'Rotate right').click();
  expect((await snapshotMap(page)).heading).toBe(15);
  await mode(page, 'Rotate left').click();
  expect((await snapshotMap(page)).heading).toBe(0);
  await mode(page, 'Tilt up').click();
  expect((await snapshotMap(page)).tilt).toBe(70);
  await mode(page, 'Tilt down').click();
  expect((await snapshotMap(page)).tilt).toBe(60);
  await page.evaluate(() => Object.assign(window.__mapsQA.latest(), { range: 1200, heading: 90, tilt: 40, center: { lat: 53.5408, lng: -113.4912, altitude: 750 } }));
  await mode(page, 'Zoom in').click();
  expect(await snapshotMap(page)).toMatchObject({ range: 800, heading: 90, tilt: 40 });
  expect((await snapshotMap(page)).center).toEqual({ ...precise, altitude: 750 });
  await mode(page, 'Move map up').click();
  const state = await snapshotMap(page);
  expect(state.center.lat).toBeCloseTo(precise.lat, 5);
  expect(state.center.lng).toBeGreaterThan(precise.lng);
  expect(state.marker).toEqual(precise);
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  await mode(page, 'Recenter to pin').click();
  await expect.poll(() => snapshotMap(page)).toMatchObject({ center: precise, range: 200, tilt: 40, heading: 90, writes: [] });
  await mode(page, 'Move map up').click();
  expect((await snapshotMap(page)).center.lng).toBeGreaterThan(precise.lng);
  await mode(page, 'Move map right').click();
  expect((await snapshotMap(page)).center.lat).toBeLessThan(precise.lat);
  await mode(page, 'Move map down').click();
  await mode(page, 'Move map left').click();
  await mode(page, 'Move map right').click();
  await expect(mode(page, 'Pin mode')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__mapsQA.click({ lat: 53.5412, lng: -113.4914 }));
  await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
  expect((await snapshotMap(page)).writes).toEqual([]);
});

for (const { country, point } of [
  { country: 'US', point: { lat: 40.758, lng: -73.9855 } },
  { country: 'CA', point: precise },
]) {
  test(`${country} eligibility uses the exact point and loads 3D only after selection`, async ({ page }) => {
    await openPlaces(page, { point, replies: [{ country, hold: true }] });
    await chooseSaved(page, 'Garden entrance', point);
    await expect(mode(page, '3D')).toHaveCount(0);
    await expect(mode(page, 'Recenter to pin')).toBeEnabled();
    expect((await snapshotMap(page)).imports).not.toContain('maps3d');
    await mode(page, 'Satellite').click();
    expect((await snapshotMap(page)).mapType).toBe('satellite');
    expect(await page.evaluate(() => window.__mapsQA.geocodes)).toEqual([{ location: point }]);
    await page.evaluate(() => window.__mapsQA.releaseCountries());
    await expect(mode(page, '3D')).toBeVisible();
    await mode(page, 'Map').click();
    await mode(page, 'Satellite').click();
    await open3D(page);
    expect(await snapshotMap(page)).toMatchObject({ center: point, marker: point, range: 700, tilt: 60, gestures: 'GREEDY', writes: [] });
    await mode(page, 'Map').click();
    await expect(mode(page, 'Recenter to pin')).toBeEnabled();
    await mode(page, 'Satellite').click();
    expect(await page.evaluate(() => window.__mapsQA.geocodes)).toEqual([{ location: point }]);
    expect((await snapshotMap(page)).marker).toEqual(point);
  });
}

for (const { country, point } of [
  { country: 'MX', point: { lat: 19.4326, lng: -99.1332 } },
  { country: 'GB', point: { lat: 51.5074, lng: -0.1278 } },
  { country: 'GL', point: { lat: 64.1814, lng: -51.6941 } },
]) {
  test(`${country} keeps 2D despite the Canadian venue label and viewer timezone`, async ({ page }) => {
    await openPlaces(page, { point, country });
    await chooseSaved(page, 'Garden entrance', point);
    await expect.poll(() => page.evaluate(() => window.__mapsQA.geocodes.length)).toBe(1);
    await mode(page, 'Satellite').click();
    await expect(mode(page, '3D')).toHaveCount(0);
    expect((await snapshotMap(page)).imports).not.toContain('maps3d');
    expect(await snapshotMap(page)).toMatchObject({ mode: '2d', marker: point, writes: [] });
    expect(await page.evaluate(() => window.__mapsQA.geocodes)).toEqual([{ location: point }]);
  });
}

for (const { label, reply } of [
  { label: 'missing country', reply: { country: null } },
  { label: 'failed geocoding', reply: { error: true } },
  { label: 'a locality named CA', reply: { results: [{ address_components: [{ types: ['locality'], short_name: 'CA' }] }] } },
  { label: 'a lowercase code', reply: { country: 'ca' } },
  { label: 'conflicting countries', reply: { results: [
    { address_components: [{ types: ['country'], short_name: 'US' }] },
    { address_components: [{ types: ['country'], short_name: 'MX' }] },
  ] } },
]) {
  test(`${label} leaves a usable 2D map`, async ({ page }) => {
    await openPlaces(page, { replies: [reply] });
    await chooseSaved(page);
    await expect.poll(() => page.evaluate(() => window.__mapsQA.geocodes.length)).toBe(1);
    await mode(page, 'Satellite').click();
    await expect(mode(page, '3D')).toHaveCount(0);
    await expect(mode(page, 'Recenter to pin')).toBeEnabled();
    await expect(picker(page).getByRole('alert')).toHaveCount(0);
    expect(await snapshotMap(page)).toMatchObject({ mode: '2d', marker: precise, writes: [] });
    expect((await snapshotMap(page)).imports).not.toContain('maps3d');
  });
}

test('a late country result cannot authorize a different selected pin', async ({ page }) => {
  await openPlaces(page, { replies: [{ country: 'CA', hold: true }, { country: 'MX' }] });
  await chooseSaved(page);
  await chooseSaved(page, 'South entrance');
  await expect.poll(() => page.evaluate(() => window.__mapsQA.geocodes.length)).toBe(2);
  await page.evaluate(() => window.__mapsQA.releaseCountries());
  await expect(mode(page, '3D')).toHaveCount(0);
  await expect(coordinates(page)).toHaveText('53.539400, -113.490500');
  expect(await snapshotMap(page)).toMatchObject({ mode: '2d', marker: { lat: 53.5394, lng: -113.4905 }, writes: [] });
  expect((await snapshotMap(page)).imports).not.toContain('maps3d');
});

test('country deadlines leave 2D usable and ignore a reply after expiry', async ({ page }) => {
  await openPlaces(page, { replies: [{ country: 'CA', hold: true }] });
  await page.clock.install();
  await chooseSaved(page);
  await page.clock.fastForward(20_001);
  await page.evaluate(() => window.__mapsQA.releaseCountries());
  await mode(page, 'Satellite').click();
  await expect(mode(page, '3D')).toHaveCount(0);
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  expect((await snapshotMap(page)).imports).not.toContain('maps3d');
  await expect(picker(page).getByRole('alert')).toHaveCount(0);
});

test('an expired geocoding library load does not dispatch a late country request', async ({ page }) => {
  await openPlaces(page);
  await page.clock.install();
  await page.evaluate(() => { window.__mapsQA.delayNext = 'geocoding'; });
  await chooseSaved(page);
  await page.clock.fastForward(20_001);
  await page.evaluate(() => window.__mapsQA.release());
  await mode(page, 'Satellite').click();
  await expect(mode(page, '3D')).toHaveCount(0);
  expect(await page.evaluate(() => window.__mapsQA.geocodes)).toEqual([]);
});

test('3D pin placement preserves the 5 km guard and a changed point returns to 2D immediately', async ({ page }) => {
  await openPlaces(page, { replies: [{ country: 'CA' }, { country: 'CA', hold: true }] });
  await chooseSaved(page);
  await open3D(page);
  await mode(page, 'Pin mode').click();
  await page.evaluate(() => window.__mapsQA.click({ lat: 54.1, lng: -114.1 }));
  await expect(picker(page).getByRole('alert')).toHaveText(/within 5 km/);
  expect((await snapshotMap(page)).marker).toEqual(precise);
  expect((await snapshotMap(page)).mode).toBe('3d');
  await page.evaluate(() => window.__mapsQA.click({ lat: 53.5412, lng: -113.4914 }));
  await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
  await expect(mode(page, '3D')).toHaveCount(0);
  await expect(mode(page, 'Pin mode')).toHaveAttribute('aria-pressed', 'false');
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  expect((await snapshotMap(page)).mode).toBe('2d');
  await page.evaluate(() => window.__mapsQA.releaseCountries());
  await expect(mode(page, '3D')).toBeVisible();
  await expect(mode(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
  expect((await snapshotMap(page)).writes).toEqual([]);
});

test('3D Enter places only a pin-mode centre, and selecting another saved point resets the view', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await open3D(page);
  const map = picker(page).getByRole('application', { name: 'Location map', exact: true });
  await page.evaluate(() => window.__mapsQA.pan({ lat: 53.5412, lng: -113.4914 }));
  await map.focus();
  await page.keyboard.press('Enter');
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  await mode(page, 'Pin mode').click();
  await map.focus();
  await map.dispatchEvent('keydown', { key: 'Enter', repeat: true });
  await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
  await page.keyboard.press('Enter');
  await expect(coordinates(page)).toHaveText('53.541200, -113.491400');
  await expect(mode(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  await open3D(page);
  await chooseSaved(page, 'South entrance');
  await expect(mode(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
  expect((await snapshotMap(page)).mode).toBe('2d');
  expect((await snapshotMap(page)).writes).toEqual([]);
});

for (const { label, reply } of [
  { label: 'ineligible', reply: { country: 'MX' } },
  { label: 'failed', reply: { error: true } },
]) {
  test(`a new point with ${label} eligibility disposes 3D and cannot reuse its old country result`, async ({ page }) => {
    await openPlaces(page, { replies: [{ country: 'CA' }, reply, { country: 'CA', hold: true }] });
    await chooseSaved(page);
    await open3D(page);
    await page.evaluate(() => { window.__previous3D = window.__mapsQA.latest(); });
    await chooseSaved(page, 'South entrance');
    await expect(mode(page, '3D')).toHaveCount(0);
    await expect(mode(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => {
      window.__previous3D.emitPoint({ lat: 53.542, lng: -113.493 });
      window.__previous3D.emitSteady();
      window.__previous3D.dispatchEvent(new Event('gmp-error'));
    });
    await expect(coordinates(page)).toHaveText('53.539400, -113.490500');
    await expect(picker(page).getByRole('alert')).toHaveCount(0);
    await chooseSaved(page);
    await expect(mode(page, '3D')).toHaveCount(0);
    await page.evaluate(() => window.__mapsQA.releaseCountries());
    await expect(mode(page, '3D')).toBeVisible();
    await expect(mode(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
    expect((await snapshotMap(page)).mode).toBe('2d');
    expect((await snapshotMap(page)).writes).toEqual([]);
  });
}

test('3D import/runtime errors offer retry and 2D recovery without changing imagery or the pin', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await mode(page, 'Satellite').click();
  await page.evaluate(() => { window.__mapsQA.failNext = 'maps3d'; });
  await mode(page, '3D').click();
  await expect(picker(page).getByRole('alert')).toBeVisible();
  await mode(page, 'Try again').click();
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  expect((await snapshotMap(page)).mode).toBe('3d');
  await page.evaluate(() => window.__mapsQA.fail());
  await expect(picker(page).getByRole('alert')).toHaveText(/3D map could not load/);
  for (const button of await picker(page).getByRole('group', { name: '3D map controls', exact: true }).getByRole('button').all())
    await expect(button).toBeDisabled();
  await mode(page, 'Use 2D').click();
  await expect(mode(page, 'Satellite')).toHaveAttribute('aria-pressed', 'true');
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  expect(await snapshotMap(page)).toMatchObject({ mode: '2d', mapType: 'satellite', marker: precise, writes: [] });
  expect(await page.evaluate(() => window.__mapsQA.geocodes)).toHaveLength(1);
});

test('3D readiness uses steadychange, requires surface positioning and times out safely', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await page.clock.install();
  await page.evaluate(() => { window.__mapsQA.holdNext3d = true; });
  await mode(page, '3D').click();
  await expect.poll(async () => (await snapshotMap(page)).mode).toBe('3d');
  await expect(mode(page, 'Zoom in')).toBeDisabled();
  await page.evaluate(() => {
    const map = window.__mapsQA.latest();
    const legacy = new Event('gmp-steadystate');
    legacy.isSteady = true;
    map.dispatchEvent(legacy);
    const moving = new Event('gmp-steadychange');
    moving.isSteady = false;
    map.dispatchEvent(moving);
  });
  await expect(mode(page, 'Pin mode')).toBeDisabled();
  expect(await page.evaluate(() => window.__mapsQA.latest().cameraMotions)).toHaveLength(0);
  await page.evaluate(() => window.__mapsQA.latest().emitSteady());
  await expect(mode(page, 'Pin mode')).toBeDisabled();
  expect((await snapshotMap(page)).range).toBe(700);
  await page.evaluate(() => window.__mapsQA.latest().emitSteady());
  await expect(mode(page, 'Pin mode')).toBeEnabled();
  await mode(page, 'Map').click();
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  await page.evaluate(() => { window.__mapsQA.holdNext3d = true; });
  await mode(page, '3D').click();
  await expect.poll(async () => (await snapshotMap(page)).mode).toBe('3d');
  await page.clock.fastForward(20_001);
  await expect(picker(page).getByRole('alert')).toHaveText(/3D map took too long/);
  await mode(page, 'Use 2D').click();
  await page.clock.runFor(50);
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  expect((await snapshotMap(page)).marker).toEqual(precise);
});

test('a cancelled late 3D library load never replaces the usable 2D map', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await page.evaluate(() => { window.__mapsQA.delayNext = 'maps3d'; });
  await mode(page, '3D').click();
  await expect(picker(page).locator('.studio-location-map')).toHaveAttribute('aria-busy', 'true');
  await mode(page, 'Map').click();
  await expect(mode(page, 'Recenter to pin')).toBeEnabled();
  await page.evaluate(() => window.__mapsQA.release());
  await expect(picker(page).locator('gmp-map-3d')).toHaveCount(0);
  expect((await snapshotMap(page)).mode).toBe('2d');
  expect(await page.evaluate(() => window.__mapsQA.maps.filter((map) => map.mode === '3d'))).toHaveLength(0);
  expect((await snapshotMap(page)).writes).toEqual([]);
});

test('3D Recenter retains closer range and camera angle, respects reduced motion and yields to input', async ({ page }) => {
  await openPlaces(page);
  await chooseSaved(page);
  await open3D(page);
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => {
    window.__mapsQA.pan({ lat: 53.55, lng: -113.51 });
    Object.assign(window.__mapsQA.latest(), { range: 700, tilt: 48, heading: 32 });
  });
  await mode(page, 'Recenter to pin').click();
  await page.clock.runFor(400);
  expect((await snapshotMap(page)).range).toBeGreaterThan(200);
  await page.clock.runFor(600);
  expect(await snapshotMap(page)).toMatchObject({ center: precise, range: 200, tilt: 48, heading: 32, marker: precise, writes: [] });
  await page.evaluate(() => window.__mapsQA.pan({ lat: 53.55, lng: -113.51 }));
  await mode(page, 'Recenter to pin').click();
  await page.clock.runFor(200);
  await page.evaluate(() => window.__mapsQA.pan({ lat: 53.544, lng: -113.5 }));
  await page.clock.runFor(1000);
  expect((await snapshotMap(page)).center).toEqual({ lat: 53.544, lng: -113.5 });
  for (const policy of ['system', 'studio', 'globe']) {
    await page.emulateMedia({ reducedMotion: policy === 'system' ? 'reduce' : 'no-preference' });
    await page.evaluate((policy) => {
      document.documentElement.dataset.reduceMotion = String(policy === 'studio');
      window.__mapsQA.pan(policy === 'globe' ? { lat: -33.8688, lng: 151.2093 } : { lat: 53.55, lng: -113.51 });
      window.__mapsQA.latest().range = 100;
    }, policy);
    await mode(page, 'Recenter to pin').click();
    expect(await snapshotMap(page)).toMatchObject({ center: precise, range: 100, tilt: 48, heading: 32, marker: precise, writes: [] });
    expect(await page.evaluate(() => window.__mapsQA.latest().cameraMotions.at(-1).durationMillis)).toBe(0);
  }
});

for (const [width, theme, touch] of [[1440, 'light', false], [768, 'dark', false], [390, 'dark', true], [320, 'light', true], [768, 'light', true]]) {
  test(`location modes remain keyboard-accessible and contained at ${width}px ${theme}${touch ? ' touch' : ''}`, async ({ page: fixturePage, browser, baseURL }) => {
    const context = touch ? await browser.newContext({ baseURL, hasTouch: true }) : null;
    const page = context ? await context.newPage() : fixturePage;
    try {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openPlaces(page);
    await chooseSaved(page);
    await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
    await expect(mode(page, '3D')).toBeVisible();
    const targets = [];
    const recenter = mode(page, 'Recenter to pin');
    await expect(recenter).toBeEnabled();
    const recenterBounds = await recenter.boundingBox();
    const mapBounds = await picker(page).locator('.studio-location-map').boundingBox();
    expect(recenterBounds.height).toBeGreaterThanOrEqual(width <= 640 || touch ? 44 : 36);
    expect(recenterBounds.x).toBeGreaterThanOrEqual(mapBounds.x);
    expect(recenterBounds.x + recenterBounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width);
    expect(recenterBounds.y + recenterBounds.height).toBeLessThanOrEqual(mapBounds.y + mapBounds.height - 30);
    targets.push(recenterBounds);
    for (let i = 0; i < targets.length; i++)
      for (let j = i + 1; j < targets.length; j++) {
        const a = targets[i], b = targets[j];
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
    await page.evaluate(() => {
      window.__mapsQA.click({ lat: 53.541, lng: -113.492 });
      window.__mapsQA.pan({ lat: 53.542, lng: -113.493 });
    });
    await expect(coordinates(page)).toHaveText('53.540800, -113.491200');
    await recenter.focus();
    await page.keyboard.press('Enter');
    expect((await snapshotMap(page)).center).toEqual(precise);
    expect((await snapshotMap(page)).marker).toEqual(precise);
    expect((await snapshotMap(page)).writes).toEqual([]);
    await expect(picker(page).locator('.studio-location-gesture-hint')).toHaveCount(0);
    await mode(page, 'Satellite').focus();
    await page.keyboard.press('Space');
    await expect(mode(page, 'Satellite')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => {
      window.__mapsQA.latest().zoom = 19;
      window.__mapsQA.pan({ lat: 53.542, lng: -113.493 });
    });
    await recenter.click();
    expect(await snapshotMap(page)).toMatchObject({ center: precise, zoom: 19, mapType: 'satellite', marker: precise, writes: [] });
    for (const button of [mode(page, 'Map'), mode(page, 'Satellite'), mode(page, '3D')]) {
      const bounds = await button.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(width <= 640 || touch ? 44 : 36);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
    await mode(page, '3D').focus();
    await page.keyboard.press('Space');
    await expect(mode(page, '3D')).toHaveAttribute('aria-pressed', 'true');
    await expect(mode(page, 'Recenter to pin')).toBeEnabled();
    const map3dBounds = await picker(page).locator('gmp-map-3d').boundingBox();
    expect(map3dBounds.x).toBeGreaterThanOrEqual(mapBounds.x);
    expect(map3dBounds.x + map3dBounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width);
    expect(map3dBounds.y + map3dBounds.height).toBeLessThanOrEqual(mapBounds.y + mapBounds.height);
    const controls = picker(page).locator('.studio-location-camera-controls');
    if (width > 640 && !touch) {
      await expect(controls).toBeVisible();
      await mode(page, 'Zoom in').focus();
      await expect(page.getByRole('tooltip')).toHaveText('Zoom in');
      await page.keyboard.press('Enter');
      expect((await snapshotMap(page)).range).toBeLessThan(700);
      const actionBounds = await picker(page).locator('.studio-location-map-actions').boundingBox();
      const buttons = await controls.getByRole('button').all();
      expect(buttons).toHaveLength(10);
      const boxes = [actionBounds];
      for (const button of buttons) {
        const bounds = await button.boundingBox();
        expect(bounds.width).toBeGreaterThanOrEqual(36);
        expect(bounds.height).toBeGreaterThanOrEqual(36);
        expect(bounds.x).toBeGreaterThanOrEqual(mapBounds.x);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width);
        expect(bounds.y).toBeGreaterThan(mapBounds.y + mapBounds.height / 2);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(mapBounds.y + mapBounds.height - 30);
        for (const other of boxes)
          expect(bounds.x + bounds.width <= other.x || other.x + other.width <= bounds.x || bounds.y + bounds.height <= other.y || other.y + other.height <= bounds.y).toBe(true);
        boxes.push(bounds);
      }
    } else {
      await expect(controls).toBeHidden();
      await expect(mode(page, 'Zoom in')).toHaveCount(0);
    }
    expect((await snapshotMap(page)).gestures).toBe('GREEDY');
    expect((await snapshotMap(page)).marker).toEqual(precise);
    expect((await snapshotMap(page)).writes).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const axe = await new AxeBuilder({ page }).include('.studio-location-picker').analyze();
    expect(axe.violations).toEqual([]);
    const report = await checkPage(page, studioUiPolicy(width));
    const findings = report.findings.filter((finding) => finding.selector.includes('studio-location') || finding.selector.includes('studio-saved'));
    await writeFile(`${evidence}/ui-${width}-${theme}.json`, JSON.stringify({ axe, findings, report }, null, 2));
    expect(findings.filter((finding) => finding.severity === 'error')).toEqual([]);
    await page.screenshot({ path: `${evidence}/fixture-${width}-${theme}.png` });
    } finally {
      await context?.close();
    }
  });
}
