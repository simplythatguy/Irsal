import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { eventId, installStudio, screen, expectInViewport } from './fixture.mjs';
import { installPublicRoutes } from './public-route-fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';

const evidence = 'work/rsvp-location';
const point = { lat: 53.5408, lng: -113.4912 };
const address = { label: 'Garden Hall, Edmonton', lat: 53.54, lng: -113.49, placeId: 'fixture-garden-address' };
const mapUrl = 'https://www.google.com/maps/search/?api=1&query=53.5408%2C-113.4912';
const details = (page) => page.getByRole('region', { name: 'Details', exact: true });
const sheet = (page) => page.getByRole('dialog', { name: 'Place', exact: true });
const field = (page) => sheet(page).getByRole('combobox', { name: 'Place', exact: true });
const picker = (page) => sheet(page).getByRole('region', { name: 'Precise location', exact: true });

async function openForm(page) {
  await installStudio(page);
  for (const file of ['organizer-ui-browser.js', 'location-maps-browser.js'])
    await page.evaluate(await readFile(new URL('../fixtures/' + file, import.meta.url), 'utf8'));
  await screen(page, '#guests/' + eventId + '?view=form');
  await expect(page.getByRole('button', { name: 'Edit date & location', exact: true })).toBeVisible();
}

/** Date and location opens Details; its Place row opens the one-field place sheet. */
async function openPlace(page) {
  await page.getByRole('button', { name: 'Edit date & location', exact: true }).click();
  await details(page).locator('#event-place').click();
  await expect(field(page)).toBeFocused();
}

async function chooseLocation(page) {
  await field(page).fill('Garden');
  await sheet(page).getByRole('option', { name: /^Garden Hall/ }).click();
  await expect(field(page)).toHaveValue('Garden Hall');
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
  await page.evaluate((point) => window.__mapsQA.click(point), point);
  await expect(picker(page).locator('output')).toHaveText('53.540000, -113.490000');
  await picker(page).getByRole('button', { name: 'Pin mode', exact: true }).click();
  await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate((point) => window.__mapsQA.click(point), point);
  await expect(picker(page).locator('output')).toHaveText('53.540800, -113.491200');
}

async function savePlace(page) {
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet(page)).toBeHidden();
}

async function leaveDetails(page) {
  await page.goBack();
  await expect(details(page)).toBeHidden();
}

async function saved(page) {
  return page.evaluate((id) => ({
    event: window.__eventQA.events.get(id),
    page: window.__operationsQA.registrations.get(id),
    publicationWrites: window.__organizerQA.calls.filter((call) => call.method === 'PUT' && call.path.endsWith('/registration')),
  }), eventId);
}

test.beforeAll(async () => { await mkdir(evidence, { recursive: true }); });

test('RSVP settings expose map editing, preserve exact points on reopen, and publish only after review', async ({ page }) => {
  await openForm(page);
  await expect(page.getByRole('button', { name: 'Edit date & location', exact: true })).toContainText('Date and location');
  await openPlace(page);
  await chooseLocation(page);
  await page.evaluate(() => window.__mapsQA.pan({ lat: 53.542, lng: -113.493 }));
  await picker(page).getByRole('button', { name: 'Recenter to pin', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__mapsQA.latest().center)).toEqual(point);
  expect((await saved(page)).event.eventLocation).toBeUndefined();
  await picker(page).getByRole('button', { name: '3D', exact: true }).click();
  await expect(picker(page).getByRole('button', { name: 'Recenter to pin', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.__mapsQA.latest().mode)).toBe('3d');
  expect((await saved(page)).event.eventLocation).toBeUndefined();
  await picker(page).getByRole('button', { name: 'Map', exact: true }).click();
  await savePlace(page);
  await leaveDetails(page);
  let state = await saved(page);
  expect(state.event.eventLocation, 'the pin records the name it was chosen for').toEqual({ address: { ...address, name: 'Garden Hall' }, ...point });
  expect(state.event.event.venue, 'the place keeps its name; the address is its secondary line').toBe('Garden Hall');
  expect(state.page.snapshot).toBeNull();
  expect(state.publicationWrites).toEqual([]);
  await expect(page.getByRole('link', { name: 'View selected pin on map', exact: true })).toHaveAttribute('href', mapUrl);
  await openPlace(page);
  await expect(picker(page).locator('output')).toHaveText('53.540800, -113.491200');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
  await leaveDetails(page);
  await page.getByRole('button', { name: 'Review and publish', exact: true }).click();
  const review = page.getByRole('dialog');
  // The review lists the pin as its own value row that opens the map.
  await expect(review.getByRole('link', { name: /^Exact spot/ })).toHaveAttribute('href', mapUrl);
  await expect(review).toContainText('53.540800, -113.491200');
  await review.getByRole('button', { name: 'Close', exact: true }).click();
  expect((await saved(page)).publicationWrites).toEqual([]);
  await page.getByRole('button', { name: 'Review and publish', exact: true }).click();
  await expect(review.getByRole('checkbox', { name: /reviewed these details/ })).not.toBeChecked();
  await review.getByRole('checkbox', { name: /reviewed these details/ }).check();
  await review.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(review).toBeHidden();
  state = await saved(page);
  expect(state.page.snapshot.location).toEqual({ address: address.label, ...point });
  expect(state.publicationWrites).toHaveLength(1);
  await expect(page.getByText(/Your event has changed since this page was published/)).toHaveCount(0);
  await openPlace(page);
  await picker(page).getByRole('button', { name: 'Remove pin', exact: true }).click();
  await expect(field(page), 'removing the pin keeps the venue name').toHaveValue('Garden Hall');
  await savePlace(page);
  await leaveDetails(page);
  await expect(page.getByText(/Your event has changed since this page was published/)).toBeVisible();
  expect((await saved(page)).page.snapshot.location).toEqual({ address: address.label, ...point });
});

test('a text-only venue update never restores the previous venue pin in Event details', async ({ page }) => {
  await installStudio(page);
  for (const file of ['organizer-ui-browser.js', 'location-maps-browser.js'])
    await page.evaluate(await readFile(new URL('../fixtures/' + file, import.meta.url), 'utf8'));
  await page.evaluate(async ({ id, address, point }) => {
    const { updateEvent } = await import('/lib/event-content.ts');
    const campaign = window.__eventQA.events.get(id);
    campaign.event.venue = address.label;
    campaign.eventLocation = { address, ...point };
    window.__eventQA.events.set(id, updateEvent(campaign, { venue: 'Replacement Hall' }));
  }, { id: eventId, address, point });
  await screen(page, '#guests/' + eventId + '?view=form');
  await openPlace(page);
  await expect(field(page)).toHaveValue('Replacement Hall');
  await expect(sheet(page).locator('.studio-location-coordinates')).toHaveCount(0);
  await expect(sheet(page).getByRole('button', { name: 'Pin mode', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.__mapsQA.maps)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
  // The description saves itself when it loses focus, and that save keeps the replaced venue.
  await details(page).locator('summary', { hasText: 'Description' }).click();
  await details(page).getByRole('textbox', { name: 'Description', exact: true }).fill('Doors open at six.');
  await details(page).getByRole('textbox', { name: 'Description', exact: true }).blur();
  await expect(details(page).locator('.ds-save-note')).toHaveText('Saved.');
  await leaveDetails(page);
  expect((await saved(page)).event.event.venue).toBe('Replacement Hall');
  await expect(page.getByRole('link', { name: 'View selected pin on map', exact: true })).toHaveCount(0);
});

test('saving a reusable pin keeps the place sheet open and saves no event change', async ({ page }) => {
  await openForm(page);
  await openPlace(page);
  await chooseLocation(page);
  await picker(page).getByRole('button', { name: 'Save to saved places', exact: true }).click();
  const savePin = page.getByRole('dialog', { name: 'Save precise pin', exact: true });
  await savePin.getByRole('textbox', { name: 'Name', exact: true }).fill('Garden entrance');
  await savePin.getByRole('button', { name: 'Save pin', exact: true }).click();
  await expect(savePin).toBeHidden();
  await expect(sheet(page)).toBeVisible();
  expect((await saved(page)).event.eventLocation).toBeUndefined();
  expect(await page.evaluate(() => window.__eventQA.savedPins.at(-1).label)).toBe('Garden entrance');
});

test('closing, manual venue edits and location removal preserve reviewed public data', async ({ page }) => {
  await openForm(page);
  await openPlace(page);
  await chooseLocation(page);
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet(page)).toBeHidden();
  await leaveDetails(page);
  expect((await saved(page)).event.eventLocation, 'closing without Save saves nothing').toBeUndefined();
  await openPlace(page);
  await chooseLocation(page);
  await savePlace(page);
  await leaveDetails(page);
  await openPlace(page);
  await field(page).fill('New venue');
  await expect(picker(page).locator('output'), 'a typed venue clears its pin').toHaveCount(0);
  await savePlace(page);
  await leaveDetails(page);
  let state = await saved(page);
  expect(state.event.eventLocation).toBeNull();
  expect(state.event.event.venue).toBe('New venue');
  await openPlace(page);
  await chooseLocation(page);
  await picker(page).getByRole('button', { name: 'Remove pin', exact: true }).click();
  await field(page).fill('');
  await savePlace(page);
  await leaveDetails(page);
  state = await saved(page);
  expect(state.event.eventLocation).toBeNull();
  expect(state.event.event.venue).toBe('');
  expect(state.publicationWrites).toEqual([]);
});

for (const [width, theme] of [[1440, 'light'], [390, 'dark'], [320, 'light']]) {
  test(`RSVP place sheet fits and remains keyboard-accessible at ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openForm(page);
    await page.getByRole('button', { name: 'Edit date & location', exact: true }).focus();
    await page.keyboard.press('Enter');
    await details(page).locator('#event-place').focus();
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await chooseLocation(page);
    const satellite = picker(page).getByRole('button', { name: 'Satellite', exact: true });
    await satellite.focus();
    await page.keyboard.press('Space');
    await expect(satellite).toHaveAttribute('aria-pressed', 'true');
    await expect(picker(page).getByRole('button', { name: 'Pin mode', exact: true })).toBeEnabled();
    await expectInViewport(sheet(page).getByRole('button', { name: 'Save', exact: true }));
    const axe = await new AxeBuilder({ page }).include('.event-place-sheet').analyze();
    expect(axe.violations).toEqual([]);
    const report = await checkPage(page, studioUiPolicy(width));
    const relevant = await page.evaluate((findings) => findings.filter((finding) => document.querySelector(finding.selector)?.closest('.event-place-sheet')), report.findings);
    await writeFile(`${evidence}/accessibility-${width}-${theme}.json`, JSON.stringify({ axe, relevant }, null, 2));
    expect(relevant.filter((finding) => finding.severity === 'error')).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `${evidence}/editing-${width}-${theme}.png` });
  });
}

test('the actual public RSVP route exposes directions to only its approved precise point', async ({ page }) => {
  const fixture = await installPublicRoutes(page, { eventLocation: { address, ...point } });
  try {
    await page.goto('/e/' + fixture.event.slug);
    const link = page.getByRole('link', { name: 'Directions', exact: true });
    await expect(link).toHaveAttribute('href', mapUrl);
    await expect(link).toHaveAttribute('target', '_blank');
    const response = await fixture.api({ path: '/api/events/public/' + fixture.event.slug, method: 'GET' });
    const event = JSON.parse(response.body);
    expect(event.location).toEqual({ address: address.label, ...point });
    expect(event.location).not.toHaveProperty('placeId');
    await page.locator('.ep-actions').getByRole('button', { name: 'Register', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Register', exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/public-rsvp-location.png`, fullPage: true });
  } finally {
    await fixture.close();
  }
});
