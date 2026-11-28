import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { eventId, installStudio, screen } from './fixture.mjs';

const organizationId = '10000000-0000-4000-8000-000000000001';
const mapsDouble = await readFile(new URL('../fixtures/location-maps-browser.js', import.meta.url), 'utf8');

async function openPlaceSheet(page) {
  await installStudio(page);
  await page.evaluate(mapsDouble);
  await page.evaluate((organizationId) => {
    window.__eventQA.savedPins.push({
      id: '10000000-0000-4000-8000-000000000080',
      organizationId,
      teamId: null,
      label: 'Garden entrance',
      address: { label: 'Garden Hall, Edmonton', lat: 53.54, lng: -113.49 },
      lat: 53.5408,
      lng: -113.4912,
      revision: 1,
      updatedAt: new Date().toISOString(),
    });
  }, organizationId);
  await screen(page, '#event/' + eventId);
  await page.locator('.ep-stage-row[data-row="spot"]').click();
  const sheet = page.getByRole('dialog', { name: 'Place' });
  await expect(sheet).toBeVisible();
  return sheet;
}

for (const width of [1440, 390])
  test(`a place action opens one field that suggests places as the organizer types at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    const sheet = await openPlaceSheet(page);
    const field = sheet.getByRole('combobox', { name: 'Place' });
    await expect(field, 'search is focused on arrival').toBeFocused();
    await expect(sheet.getByRole('textbox')).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Search address' })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: '3D', exact: true })).toHaveCount(0);

    await field.fill('');
    await field.pressSequentially('Gar');
    const list = sheet.getByRole('listbox', { name: 'Places' });
    await expect(list.getByRole('option')).toHaveText([/^Garden entrance/, /^Garden Hall/, /^Garden Park/]);
    await expect(field).toHaveAttribute('aria-expanded', 'true');
    await expect(sheet.getByText('Google Maps', { exact: true }), 'Google attribution under its suggestions').toBeVisible();
    expect(await page.evaluate(() => window.__mapsQA.suggestionRequests.at(-1).input)).toBe('Gar');

    await field.press('Escape');
    await expect(list).toBeHidden();
    await field.press('ArrowDown');
    await field.press('ArrowDown');
    await expect(list.getByRole('option', { selected: true })).toHaveText(/^Garden Hall/);
    expect(await new AxeBuilder({ page }).include('.event-place-sheet').analyze().then((result) => result.violations)).toEqual([]);
    await field.press('Enter');

    await expect(field, 'the name stays the venue').toHaveValue('Garden Hall');
    await expect(sheet.locator('.studio-location-address > span')).toHaveText('Garden Hall, Edmonton');
    await expect(sheet.getByText('Garden Hall, Edmonton')).toHaveCount(1);
    await expect(sheet.getByRole('application', { name: 'Location map' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Satellite', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__mapsQA.placeDetails.at(-1))).toEqual(['displayName', 'formattedAddress', 'location']);

    await field.fill('Garden Hall back door');
    await expect(sheet.locator('.studio-location-address'), 'typing a new venue clears its pin').toHaveCount(0);
    await field.fill('Garden Hall');
    await expect(list.getByRole('option')).toHaveText([/^Garden entrance/, /^Garden Hall/, /^Garden Park/]);
    await field.press('ArrowDown');
    await field.press('ArrowDown');
    await field.press('Enter');
    await expect(sheet.locator('.studio-location-address')).toBeVisible();

    const save = sheet.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toHaveCount(1);
    await save.click();
    await expect(sheet).toBeHidden();
    await expect(page, 'a place action returns to the event page after Save').toHaveURL(new RegExp('#event/' + eventId + '$'));
    await expect(page.locator('.ep-place-row')).toContainText('Garden Hall');
  });

test('closing a sheet opened from a place action returns to the event page', async ({ page }) => {
  const sheet = await openPlaceSheet(page);
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '$'));
});

test('a saved place in the list fills its name and exact pin', async ({ page }) => {
  const sheet = await openPlaceSheet(page);
  const field = sheet.getByRole('combobox', { name: 'Place' });
  await field.fill('Garden ent');
  await sheet.getByRole('option', { name: /^Garden entrance/ }).click();
  await expect(field).toHaveValue('Garden entrance');
  await expect(sheet.locator('.studio-location-coordinates')).toHaveText('53.540800, -113.491200');
});
