import { fillDateField } from './fixture.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { eventId, installStudio, screen, expectInViewport } from './fixture.mjs';

const evidence = 'work/ui-ux-implementation-2026-10-12/organizer-browser';
const otherEventId = '10000000-0000-4000-8000-000000000011';
async function installOrganizer(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
}
const views = {
  guests: ['/guests', 'Guests'],
  'check-in': ['/guests?mode=scan', 'Guests'],
  form: ['/manage/page', 'Event page'],
  tickets: ['/manage/tickets', 'Tickets'],
  orders: ['/manage/orders', 'Orders'],
  reports: ['/manage/reports', 'Reports'],
};
async function guests(page, view = 'guests') {
  const [path, title] = views[view];
  await screen(page, '#event/' + eventId + path);
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
}
const dialog = (page) => page.getByRole('dialog');
const details = (page) => page.getByRole('region', { name: 'Details', exact: true });
const guestRows = (page) => page.locator('.event-guests-page ul > li > button');
async function calls(page, resource, method = 'GET') {
  return page.evaluate(({ resource, method }) => window.__organizerQA.calls.filter((call) => call.path.includes('/' + resource) && call.method === method), { resource, method });
}

test('Task draft survives Escape and screen unmount, discards explicitly, then saves', async ({ page }) => {
  await installOrganizer(page);
  await screen(page, '#event/' + eventId + '/plan');
  await page.getByRole('tab', { name: 'Checklist', exact: true }).click();
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await dialog(page).getByLabel('Name', { exact: true }).fill('Reserve extra chairs');
  await dialog(page).getByLabel('Notes · optional').fill('Ask for four accessible seats.');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(dialog(page).getByLabel('Name', { exact: true })).toHaveValue('Reserve extra chairs');
  await screen(page, '#design/' + eventId);
  await screen(page, '#event/' + eventId + '/plan');
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(dialog(page).getByLabel('Notes · optional')).toHaveValue('Ask for four accessible seats.');
  await dialog(page).getByRole('button', { name: 'Discard draft', exact: true }).click();
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  await expect(dialog(page).getByLabel('Name', { exact: true })).toHaveValue('');
  await dialog(page).getByLabel('Name', { exact: true }).fill('Confirm accessible entrance');
  await dialog(page).getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Confirm accessible entrance', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__operationsQA.plans.get('10000000-0000-4000-8000-000000000010').plan.tasks.at(-1).title)).toBe('Confirm accessible entrance');
});

test('Guest draft survives Escape and unmount without a write, stays event-scoped, discards and saves', async ({ page }) => {
  await installOrganizer(page);
  await guests(page);
  const add = page.getByRole('button', { name: 'Add guest', exact: true });
  await add.click();
  await dialog(page).getByLabel('Name', { exact: true }).fill('Taylor Draft');
  await dialog(page).getByLabel('Email · optional').fill('taylor@example.test');
  await page.keyboard.press('Escape');
  await add.click();
  await expect(dialog(page).getByLabel('Name', { exact: true })).toHaveValue('Taylor Draft');
  await screen(page, '#design/' + eventId);
  await guests(page);
  await add.click();
  await expect(dialog(page).getByLabel('Email · optional')).toHaveValue('taylor@example.test');
  expect(await calls(page, 'guests', 'POST')).toEqual([]);
  await screen(page, '#guests/' + otherEventId);
  await add.click();
  await expect(dialog(page).getByLabel('Name', { exact: true })).toHaveValue('');
  await page.keyboard.press('Escape');
  await guests(page);
  await add.click();
  await dialog(page).getByRole('button', { name: 'Discard draft', exact: true }).click();
  await add.click();
  await expect(dialog(page).getByLabel('Name', { exact: true })).toHaveValue('');
  await dialog(page).getByLabel('Name', { exact: true }).fill('Taylor Saved');
  await dialog(page).getByRole('button', { name: 'Save guest', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(guestRows(page).filter({ hasText: 'Taylor Saved' })).toBeVisible();
});

test('Publication draft retains capacity across dismissals, resets consent and publishes exact paid schedule', async ({ page }) => {
  await installOrganizer(page);
  await guests(page, 'form');
  const review = page.getByRole('button', { name: 'Review and publish', exact: true });
  await review.click();
  await expect(dialog(page)).toContainText('Dinner admission · CAD 25.00');
  await dialog(page).getByLabel('Capacity', { exact: true }).fill('60');
  await dialog(page).getByRole('checkbox', { name: /reviewed these details/ }).check();
  await page.keyboard.press('Escape');
  await review.click();
  await expect(dialog(page).getByLabel('Capacity', { exact: true })).toHaveValue('60');
  await expect(dialog(page).getByRole('checkbox', { name: /reviewed these details/ })).not.toBeChecked();
  await expect(dialog(page).getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
  await screen(page, '#design/' + eventId);
  await guests(page, 'form');
  await review.click();
  await expect(dialog(page).getByLabel('Capacity', { exact: true })).toHaveValue('60');
  expect(await calls(page, 'registration', 'PUT')).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Discard draft', exact: true }).click();
  await review.click();
  await expect(dialog(page).getByLabel('Capacity', { exact: true })).toHaveValue('');
  await dialog(page).getByLabel('Capacity', { exact: true }).fill('60');
  await dialog(page).getByRole('checkbox', { name: /reviewed these details/ }).check();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText('Registration open', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View page', exact: true })).toHaveAttribute('href', '/e/fixture-long-table');
  const accepted = await calls(page, 'registration', 'PUT');
  expect(accepted).toHaveLength(1);
  expect(accepted[0].body).toMatchObject({ revision: 1, designRevision: 1, ticketingRevision: 1, state: 'open', capacity: 60 });
  expect(await page.evaluate(() => {
    const id = '10000000-0000-4000-8000-000000000010';
    return { snapshot: window.__operationsQA.registrations.get(id).snapshot.startsAt, calendar: window.__organizerQA.ticketing.get(id).settings.startsAt };
  })).toEqual({ snapshot: '2036-10-24T18:00:00.000Z', calendar: '2036-10-24T18:00:00.000Z' });
});

test('Unsaved Form & page settings prevent publication and cutoff explains saved event zone', async ({ page }) => {
  await installOrganizer(page);
  await screen(page, '#event/' + eventId + '/manage/tickets?section=registration');
  await expect(page.getByText(/Effective registration cutoff:/)).toContainText('Registration deadline');
  await expect(page.getByText(/Effective registration cutoff:/)).toContainText('2:00');
  await page.getByLabel('Message when registration is closed').fill('Registration has ended.');
  await guests(page, 'form');
  await expect(page.getByRole('button', { name: 'Review and publish', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeEnabled();
  await guests(page, 'tickets');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.locator('.ds-save-note')).toHaveText('Saved.');
  await guests(page, 'form');
  await expect(page.getByRole('button', { name: 'Review and publish', exact: true })).toBeEnabled();
  expect((await calls(page, 'ticketing', 'PUT'))[0].body).toMatchObject({ revision: 1, settings: { closedMessage: 'Registration has ended.' } });
});

test('Whole-party admission and undo are separate from individual details', async ({ page }) => {
  await installOrganizer(page);
  await guests(page);
  const row = guestRows(page).filter({ hasText: 'Mina Example' });
  await expect(row).toContainText('1 of 4 checked in');
  await row.click();
  const sheet = page.getByRole('dialog', { name: 'Mina Example' });
  await expect(sheet.getByRole('list', { name: 'Party check-in' }).getByRole('listitem')).toHaveCount(4);
  await sheet.getByRole('button', { name: 'Edit guest', exact: true }).click();
  await expect(dialog(page).locator('details').first()).toHaveAttribute('open', '');
  await expect(dialog(page)).toContainText('Individual check-in · 1 of 4 checked in');
  await page.keyboard.press('Escape');
  await row.click();
  await sheet.getByRole('button', { name: 'Check in party of 4', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row).toContainText('Checked in');
  await row.click();
  await expect(sheet).toContainText(/Checked in · .+/);
  await expect(sheet).not.toContainText('By Taylor');
  await sheet.getByRole('button', { name: 'Undo check in', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('This removes every check-in timestamp');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Undo entire party', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Check in party of 4', exact: true })).toBeVisible();
  const writes = await calls(page, 'guests', 'PUT');
  expect(writes.map((entry) => ({ revision: entry.body.revision, checkedIn: entry.body.checkedIn, resetAdmissions: entry.body.resetAdmissions }))).toEqual([
    { revision: 1, checkedIn: true, resetAdmissions: undefined },
    { revision: 2, checkedIn: false, resetAdmissions: true },
  ]);
});

test('A pending admission blocks the next ticket, then the scanner returns ready for the next code', async ({ page }) => {
  await installOrganizer(page);
  await guests(page, 'check-in');
  const code = page.getByLabel('Ticket code', { exact: true });
  await code.fill('fixture-ticket');
  await page.getByRole('button', { name: 'Find ticket', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Mina Example' });
  await expect(sheet).toBeVisible();
  await page.evaluate(() => { window.__organizerQA.delayAdmission = true; });
  await sheet.getByRole('button', { name: 'Check in party of 4', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Check in party of 4', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  await expect(code).toBeDisabled();
  await page.evaluate(() => window.__organizerQA.releaseAdmission());
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Guest checked in.' })).toBeVisible();
  await expect(code).toBeEnabled();
  await expect(code).toHaveValue('');
  expect((await calls(page, 'check-in', 'POST')).map((entry) => entry.body)).toEqual([
    { code: 'fixture-ticket', checkIn: false, undo: false },
    { code: 'fixture-ticket', checkIn: true, undo: false, revision: 1 },
  ]);
});

test('Guest search debounces, rejects delayed stale results and restores subview/history/context', async ({ page }) => {
  await installOrganizer(page);
  await page.evaluate(() => { window.__organizerQA.listedTotal = 12; });
  await guests(page);
  await page.getByRole('button', { name: 'Search guests', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Find a guest', exact: true });
  await page.evaluate(() => window.__organizerQA.delayQueries.add('mi'));
  await search.fill('mi');
  await expect.poll(async () => (await calls(page, 'guests')).filter((call) => call.path.includes('search=mi')).length).toBe(1);
  await search.fill('j');
  await search.fill('jo');
  await search.fill('jordan');
  await expect(search).toHaveValue('jordan');
  await expect(guestRows(page)).toHaveCount(1);
  await expect(guestRows(page)).toContainText('Jordan Example');
  await page.evaluate(() => window.__organizerQA.pendingSearches.get('mi')());
  await expect(guestRows(page)).toContainText('Jordan Example');
  const requests = (await calls(page, 'guests')).filter((call) => call.path.includes('search='));
  expect(requests.map((call) => new URL(call.path, 'http://localhost').searchParams.get('search'))).toEqual(['mi', 'jordan']);
  await guests(page, 'reports');
  await expect(page.getByRole('tab', { name: 'Attendance', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Guests', level: 1, exact: true })).toBeVisible();
  await expect(search).toHaveValue('jordan');
  await page.goForward();
  await expect(page.getByRole('tab', { name: 'Attendance', exact: true })).toHaveAttribute('aria-selected', 'true');
  await screen(page, '#event/' + eventId + '/poster');
  await guests(page);
  await expect(search).toHaveValue('jordan');
  await screen(page, '#guests/' + otherEventId);
  await expect(search).toHaveCount(0);
});

test('Run of show orders midnight by event day and saves an overlapping item', async ({ page }) => {
  await installOrganizer(page);
  await screen(page, '#event/' + eventId + '/plan');
  await page.getByRole('tab', { name: 'Run of show', exact: true }).click();
  const rows = page.locator('.event-agenda-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Day 1 · 23:00');
  await expect(rows.nth(0)).toContainText('Ends Day 2 · 00:30');
  await expect(rows.nth(1)).toContainText('Wrap up');
  await expect(rows.nth(1)).toContainText('Day 2 · 00:30');
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await dialog(page).getByLabel('Name', { exact: true }).fill('Parallel late session');
  await fillDateField(dialog(page).getByLabel('Start time', { exact: true }), '00:15');
  await dialog(page).getByLabel('Event day', { exact: true }).fill('2');
  await dialog(page).getByLabel('Minutes', { exact: true }).fill('30');
  await dialog(page).getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('Parallel late session');
  await expect(rows.nth(1)).toContainText('Overlaps another item');
  await expect(rows.nth(2)).toContainText('Wrap up');
});

test('Plan chooses urgency and a session override that the event page follows', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-12T16:00:00Z') });
  await installOrganizer(page);
  // The next task shows on a published page's This week; a draft lists what is ready to publish.
  await page.evaluate((id) => {
    const registration = window.__operationsQA.registrations.get(id);
    window.__operationsQA.registrations.set(id, { ...registration, state: 'open', slug: 'long-table', snapshot: { title: 'The Long Table' } });
  }, eventId);
  await screen(page, '#event/' + eventId);
  const next = page.locator('.ep-next');
  await expect(next).toContainText('Book venue');
  await expect(next).toContainText('Overdue');
  await screen(page, '#event/' + eventId + '/plan');
  await expect(page.getByRole('tab', { name: 'Checklist', exact: true })).toHaveAttribute('aria-selected', 'true');
  const chooseNext = async () => {
    await page.getByRole('button', { name: 'Plan options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Choose next task', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
  };
  await chooseNext();
  await page.getByRole('menuitemradio', { name: 'Confirm caterer', exact: true }).click();
  await chooseNext();
  await expect(page.getByRole('menuitemradio', { name: 'Confirm caterer', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await screen(page, '#event/' + eventId);
  await expect(next).toContainText('Confirm caterer');
  await expect(next).toContainText('Due today');
  await next.getByRole('button', { name: 'Complete Confirm caterer', exact: true }).click();
  await expect(next).toContainText('Book venue');
});

test('Manage routes to the event page review by keyboard', async ({ page }) => {
  await installOrganizer(page);
  await screen(page, '#event/' + eventId + '/manage');
  const ready = page.getByRole('link', { name: /^Event page Not published/ });
  await ready.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Event page', level: 1, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review and publish', exact: true })).toBeVisible();
});

test('This-event reports keep exact totals and chronological daily table', async ({ page }) => {
  await installOrganizer(page);
  await guests(page, 'reports');
  await expect(page.getByText('Scope', { exact: true })).toBeVisible();
  await expect(page.locator('details', { hasText: 'Scope' }).locator('summary')).toContainText('This event · all time');
  await expect(page.locator('[class*="reportLead"] > p')).toContainText('of 8 checked in');
  await expect(page.getByText('3 registrations', { exact: true })).toBeVisible();
  // Days are the event's own calendar days, and the chart names that zone (UTC+14 here, never the viewer's).
  const bars = page.locator('svg[aria-label^="Registrations by Pacific/Kiritimati date"] rect');
  await expect(bars).toHaveCount(2);
  for (const bar of await bars.all()) expect(Number(await bar.getAttribute('width'))).toBeLessThanOrEqual(24);
  // The chart's axis names its days; no separate long-form range repeats them in a fourth date format.
  await expect(page.getByText(/October 2026/)).toHaveCount(0);
  await page.getByText('Daily data table', { exact: true }).click();
  const dailyRows = page.locator('.event-registration-reports details tbody tr');
  await expect(dailyRows).toHaveCount(2);
  await expect(dailyRows.nth(0)).toHaveText('2026-10-1113');
  await expect(dailyRows.nth(1)).toHaveText('2026-10-1225');
  expect((await calls(page, 'reports')).every((call) => call.path.includes('scope=event'))).toBe(true);
});

test('Guest pagination and filters survive unmount and search resets to the first page', async ({ page }) => {
  await installOrganizer(page);
  await page.evaluate(() => { window.__organizerQA.pageSize = 1; window.__organizerQA.listedTotal = 12; });
  await guests(page);
  await expect(guestRows(page)).toHaveCount(1);
  await expect(guestRows(page)).toContainText('Mina Example');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await expect(guestRows(page)).toContainText('Jordan Example');
  await screen(page, '#design/' + eventId);
  await screen(page, '#guests/' + eventId);
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await expect(guestRows(page)).toContainText('Jordan Example');
  const filters = page.getByRole('group', { name: 'Filter guests' });
  await filters.getByRole('button', { name: /^Not yet\b/ }).click();
  await expect(guestRows(page)).toContainText('Mina Example');
  await expect(page.getByText('Page 2', { exact: true })).toHaveCount(0);
  await screen(page, '#design/' + eventId);
  await screen(page, '#guests/' + eventId);
  await expect(filters.getByRole('button', { name: /^Not yet\b/ })).toHaveAttribute('aria-pressed', 'true');
  await filters.getByRole('button', { name: /^Going\b/ }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Search guests', exact: true }).click();
  await page.getByRole('textbox', { name: 'Find a guest', exact: true }).fill('jordan');
  await expect(page.getByText('Page 2', { exact: true })).toHaveCount(0);
  await expect(guestRows(page)).toContainText('Jordan Example');
  await expect.poll(async () => (await calls(page, 'guests')).filter((call) => call.path.includes('search=jordan')).map((call) => call.path)).toEqual([
    '/api/events/' + eventId + '/guests?search=jordan&status=going',
  ]);
});

test('Event details saves exact schedule while public dates wait for native publication', async ({ page }) => {
  await installOrganizer(page);
  await page.evaluate((id) => {
    const registration = window.__operationsQA.registrations.get(id);
    registration.state = 'open';
    registration.slug = 'fixture-long-table';
    registration.snapshot = {
      ...window.__eventQA.events.get(id).event,
      coverAssetId: null, startsAt: '2036-10-24T17:00:00.000Z',
      endsAt: '2036-10-24T21:00:00.000Z', timeZone: 'America/Edmonton',
    };
  }, eventId);
  await screen(page, '#event/' + eventId + '/manage/details');
  await fillDateField(details(page).getByLabel('Start date and time', { exact: true }), '2036-10-25T11:30');
  await fillDateField(details(page).getByLabel('End date and time', { exact: true }), '2036-10-25T14:30');
  await details(page).getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(details(page).locator('.ds-save-note')).toHaveText('Saved.');
  expect(await page.evaluate((id) => ({
    saved: window.__eventQA.events.get(id).lifecycle.startsAt,
    public: window.__operationsQA.registrations.get(id).snapshot.startsAt,
  }), eventId)).toEqual({ saved: '2036-10-25T11:30:00-06:00', public: '2036-10-24T17:00:00.000Z' });
  await guests(page, 'form');
  await expect(page.getByText(/Published schedule:/)).toContainText('Friday 24 October 2036 · 11:00 AM');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await expect(dialog(page)).toContainText('25 Oct 2036');
  await page.keyboard.press('Escape');
  expect(await calls(page, 'registration', 'PUT')).toEqual([]);
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await dialog(page).getByRole('checkbox', { name: /reviewed these details/ }).check();
  await dialog(page).getByRole('button', { name: 'Publish changes', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate((id) => ({
    public: window.__operationsQA.registrations.get(id).snapshot.startsAt,
    calendar: window.__organizerQA.ticketing.get(id).settings.startsAt,
  }), eventId)).toEqual({ public: '2036-10-25T11:30:00-06:00', calendar: '2036-10-25T11:30:00-06:00' });
});

test('Event schedule rejects a DST gap and requires a repeated-time occurrence', async ({ page }) => {
  await installOrganizer(page);
  await screen(page, '#event/' + eventId + '/manage/details');
  // A zone that reads like the viewer's own clock waits in More details.
  if (!(await details(page).getByRole('combobox', { name: 'Time zone', exact: true }).count()))
    await details(page).getByRole('button', { name: /^More details/ }).click();
  await details(page).getByRole('combobox', { name: 'Time zone', exact: true }).click();
  await page.getByRole('option', { name: 'New York', exact: true }).click();
  await fillDateField(details(page).getByLabel('Start date and time', { exact: true }), '2024-03-10T02:30');
  await fillDateField(details(page).getByLabel('End date and time', { exact: true }), '2024-03-10T04:30');
  await expect(details(page).getByRole('alert')).toContainText('This start time does not exist because the clocks change.');
  await details(page).getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(details(page)).toBeVisible();
  await fillDateField(details(page).getByLabel('Start date and time', { exact: true }), '2024-11-03T01:30');
  await fillDateField(details(page).getByLabel('End date and time', { exact: true }), '2024-11-03T03:30');
  await expect(details(page).getByLabel('This start time occurs twice', { exact: true })).toBeVisible();
  await details(page).getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(details(page).getByRole('alert')).toContainText('Choose its first or second occurrence.');
  await details(page).getByLabel('This start time occurs twice', { exact: true }).click();
  await page.getByRole('option', { name: /^Second occurrence/ }).click();
  await details(page).getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(details(page).locator('.ds-save-note')).toHaveText('Saved.');
  expect(await page.evaluate((id) => window.__eventQA.events.get(id).lifecycle, eventId)).toEqual({
    // The second 1:30 AM (06:30Z), saved as the clock time with its offset.
    startsAt: '2024-11-03T01:30:00-05:00', endsAt: '2024-11-03T03:30:00-05:00',
    timeZone: 'America/New_York', settlement: 'auto',
  });
});

for (const width of [320, 390]) for (const colorScheme of ['light', 'dark']) {
  test(`Organizer guest and publication dialogs at ${width}px ${colorScheme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await installOrganizer(page);
    await guests(page);
    await expect(guestRows(page).filter({ hasText: 'Mina Example' })).toContainText('1 of 4 checked in');
    await page.getByRole('button', { name: 'Add guest', exact: true }).click();
    await expectInViewport(dialog(page));
    await dialog(page).getByLabel('Name', { exact: true }).fill('A guest with a long name for narrow-screen review');
    await expect(dialog(page).getByLabel('Name', { exact: true })).toBeFocused();
    const guestAxe = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add guest', exact: true })).toBeFocused();
    await guests(page, 'form');
    const review = page.getByRole('button', { name: 'Review and publish', exact: true });
    await review.click();
    await expectInViewport(dialog(page));
    await expect(dialog(page)).toContainText('Dinner admission · CAD 25.00');
    const publicationAxe = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    const rendered = await checkPage(page, {
      fonts: ['Inter', 'Inter Variable', 'sans-serif'], fontSizes: [12, 14, 24, 28], minControlSize: 24,
      typeRules: [{ selector: '.event-shell h1', sizes: [24, 28] }, { selector: '.event-composer textarea', sizes: [16] }, { selector: '.sr-only, input[type="file"]', sizes: [14, 16] }],
      exceptions: [
        { selector: '.sr-only, input[type="file"]', rules: ['content-clipping', 'font-size'], reason: 'Visually hidden accessible text and native file controls.' },
        { selector: 'input[aria-hidden="true"][tabindex="-1"][id^="base-ui-"]', rules: ['form-label'], reason: 'Base UI\'s aria-hidden, non-tabbable proxy input behind the named Poster chooser, as in the shared UI policy.' },
      ],
    });
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/publication-${width}-${colorScheme}.png` });
    await writeFile(`${evidence}/accessibility-${width}-${colorScheme}.json`, JSON.stringify({ guestAxe: guestAxe.violations, publicationAxe: publicationAxe.violations, rendered }, null, 2));
    await testInfo.attach('organizer-accessibility', { body: JSON.stringify({ guestAxe: guestAxe.violations, publicationAxe: publicationAxe.violations, rendered }), contentType: 'application/json' });
    const horizontal = await dialog(page).evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }));
    expect(horizontal.scroll).toBeLessThanOrEqual(horizontal.client + 1);
    const publish = dialog(page).getByRole('button', { name: 'Publish', exact: true });
    await publish.scrollIntoViewIfNeeded();
    await expectInViewport(publish);
    for (const field of [dialog(page).getByRole('spinbutton', { name: 'Capacity', exact: true }), dialog(page).getByRole('combobox', { name: 'Poster', exact: true })]) {
      const bounds = await field.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }
    const consent = dialog(page).getByRole('checkbox', { name: /reviewed these details/ });
    const consentBounds = await consent.locator('..').boundingBox();
    expect(consentBounds.height).toBeGreaterThanOrEqual(44);
    await consent.check();
    await expect(publish).toBeEnabled();
    expect(await calls(page, 'registration', 'PUT')).toEqual([]);
    await page.screenshot({ path: `${evidence}/publication-footer-${width}-${colorScheme}.png` });
    expect(guestAxe.violations).toEqual([]);
    expect(publicationAxe.violations).toEqual([]);
    expect(rendered.findings.filter((finding) => ['horizontal-overflow', 'accessible-name', 'form-label', 'aria-reference', 'text-contrast'].includes(finding.rule) && finding.status !== 'unresolved')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(review).toBeFocused();
  });
}
