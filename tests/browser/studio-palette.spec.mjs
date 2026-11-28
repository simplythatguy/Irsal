import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const modK = process.platform === 'darwin' ? 'Meta+K' : 'Control+K';
const eventHash = '#event/' + eventId;

function trackWrites(page) {
  const writes = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/') && request.method() !== 'GET') writes.push(request.method() + ' ' + request.url());
  });
  return writes;
}

test('Mod+K opens one palette over any screen: recents when empty, grouped results when typing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installStudio(page);
  await screen(page, eventHash + '/guests');
  await screen(page, '#inbox?view=messages');
  await screen(page, eventHash + '/plan?view=checklist');
  const writes = trackWrites(page);
  const composer = page.locator('#direction-prompt');
  await composer.focus();
  await page.keyboard.press(modK);
  const box = page.getByRole('combobox', { name: 'Search events, guests, tools and settings' });
  await expect(box).toBeFocused();
  const list = page.getByRole('listbox', { name: 'Suggestions' });
  await expect(list.getByRole('group', { name: 'Recent' }).getByRole('option')).toHaveText([/^Inbox · Messages/, /^Guests\s*The Long Table/]);
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  // Beyond recents the empty palette offers the open event's main tools, never what recents name.
  await expect(list.getByRole('group', { name: 'Tools' }).getByRole('option')).toHaveText([/^Poster/, /^Share/, /^Manage/, /^Invite/, /^Message/]);

  await box.fill('tick');
  const results = page.getByRole('listbox', { name: 'Results' });
  const first = results.getByRole('group', { name: 'Tools' }).getByRole('option').first();
  await expect(first).toContainText('Tickets');
  await expect(first).toContainText('The Long Table');
  await expect(box).toHaveAttribute('aria-activedescendant', await first.getAttribute('id'));
  await page.keyboard.press('ArrowDown');
  await expect(first).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('ArrowUp');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(eventHash + '/manage/tickets$'));
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0);

  await page.keyboard.press(modK);
  await box.fill('appearance');
  await expect(page.getByRole('group', { name: 'Settings' }).getByRole('option', { name: /Appearance/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('every palette label starts on one edge, whatever leads its row', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installStudio(page);
  await screen(page, eventHash);
  await page.keyboard.press(modK);
  await page.getByRole('combobox', { name: 'Search events, guests, tools and settings' }).fill('long table');
  const results = page.getByRole('listbox', { name: 'Results' });
  await expect(results.locator('.studio-palette-thumb').first()).toBeVisible();
  await expect(results.locator('.studio-palette-icon').first()).toBeVisible();
  const edges = await results.locator('.studio-palette-label').evaluateAll((labels) => [...new Set(labels.map((label) => Math.round(label.getBoundingClientRect().left)))]);
  expect(edges, 'poster, icon and initials rows share one label edge').toHaveLength(1);
});

test('guests of the open event are found through its guest list and open filtered to that guest', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installStudio(page);
  await screen(page, eventHash);
  const writes = trackWrites(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const box = page.getByRole('combobox', { name: 'Search events, guests, tools and settings' });
  await box.fill('casey');
  const guest = page.getByRole('group', { name: 'Guests' }).getByRole('option', { name: /Casey Williams/ });
  await expect(guest).toContainText('Waitlist · The Long Table');
  await guest.click();
  await expect(page).toHaveURL(new RegExp(eventHash + '/guests$'));
  await expect(page.getByText('Casey Williams')).toBeVisible();
  await expect(page.getByText('Alex Chen')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('phones open the palette from the header search icon and return focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installStudio(page);
  await screen(page, eventHash + '/plan?view=checklist');
  const trigger = page.locator('.studio-header').getByRole('button', { name: 'Search', exact: true });
  const box = await trigger.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await screen(page, '#events');
  await expect(page.locator('.studio-header').getByRole('button', { name: 'Search', exact: true })).toBeVisible();
});
