import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';
import { installPublic, openEvent, openRegister, submitButton } from './public-fixture.mjs';
import {
  publicAttendeeEvent,
  publicOrderReceipt,
} from '../fixtures/public-attendee-browser.mjs';

const evidence = 'work/interaction-fixes-2026-10-15/events';
async function organizer(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
}

test('Plan saves lock cost, agenda and goal fields until the submitted result arrives', async ({ page }) => {
  await organizer(page);
  await page.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const result = await fetch(input, init);
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/plan') && init.method === 'PUT')
        await new Promise(resolve => { window.__releasePlanSave = resolve; });
      return result;
    };
  });
  await screen(page, '#event/' + eventId + '/plan');
  await page.getByRole('tab', { name: 'Budget', exact: true }).click();
  await page.getByRole('button', { name: 'Add cost', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Cost', { exact: true }).fill('Save boundary cost');
  await dialog.getByLabel('Planned · CAD', { exact: true }).fill('10');
  await dialog.getByLabel('Actual · optional', { exact: true }).fill('8');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  try {
    await expect(dialog.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('Planned · CAD', { exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('Actual · optional', { exact: true })).toBeDisabled();
    await expect(dialog.getByRole('checkbox', { name: 'Paid', exact: true })).toBeDisabled();
    await page.screenshot({ path: `${evidence}/plan-pending-save.png` });
  } finally {
    await page.evaluate(() => window.__releasePlanSave?.());
  }
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button').filter({ hasText: 'Save boundary cost' })).toContainText('$10.00');
  await page.getByRole('tab', { name: 'Run of show', exact: true }).click();
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Save boundary session');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  try {
    await expect(dialog.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    for (const label of ['Start time', 'Event day', 'Minutes'])
      await expect(dialog.getByLabel(label, { exact: true })).toBeDisabled();
  } finally {
    await page.evaluate(() => window.__releasePlanSave?.());
  }
  await expect(dialog).toHaveCount(0);
  await page.getByRole('tab', { name: 'Checklist', exact: true }).click();
  await page.getByRole('button', { name: 'Plan options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Edit goal', exact: true }).click();
  await dialog.getByLabel('The goal', { exact: true }).fill('Bring everyone together');
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
  try {
    await expect(dialog.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('The goal', { exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('Attendance goal · optional', { exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Workshop', exact: true })).toBeDisabled();
  } finally {
    await page.evaluate(() => window.__releasePlanSave?.());
  }
  await expect(dialog).toHaveCount(0);
});

test('A fresh public listing uses its private schedule for validation and publishes it only after native review', async ({ page }) => {
  await organizer(page);
  await page.evaluate(id => {
    const record = window.__organizerQA.ticketing.get(id);
    Object.assign(record.settings, { startsAt: null, endsAt: null, tickets: [], closesAt: null });
  }, eventId);
  await screen(page, '#event/' + eventId + '/manage/page');
  await page.getByRole('combobox', { name: 'Visibility', exact: true }).click();
  await page.getByRole('option', { name: 'Public directory', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Review registration settings', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Update registration', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(id => {
    const registration = window.__operationsQA.registrations.get(id);
    const settings = window.__organizerQA.ticketing.get(id).settings;
    return { listing: settings.listing, startsAt: settings.startsAt, endsAt: settings.endsAt, state: registration.state, snapshot: registration.snapshot };
  }, eventId)).toEqual({ listing: 'public', startsAt: null, endsAt: null, state: 'draft', snapshot: null });
  await page.getByRole('button', { name: 'Review and publish', exact: true }).click();
  await expect(dialog).toContainText('2036');
  await dialog.getByRole('checkbox', { name: /reviewed these details/ }).check();
  await page.screenshot({ path: `${evidence}/public-listing-native-review.png` });
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(id => ({
    startsAt: window.__organizerQA.ticketing.get(id).settings.startsAt,
    publicStartsAt: window.__operationsQA.registrations.get(id).snapshot.startsAt,
  }), eventId)).toEqual({ startsAt: '2036-10-24T18:00:00.000Z', publicStartsAt: '2036-10-24T18:00:00.000Z' });
});

const hidden = (id, name) => ({ ...publicAttendeeEvent.ticketing.tickets[0], id, name, hidden: true });
test('Replacing the only selected hidden ticket leaves zero tickets and requires a new selection', async ({ page }) => {
  const event = structuredClone(publicAttendeeEvent);
  event.ticketing.questions = [];
  event.ticketing.hasHiddenTickets = true;
  event.ticketing.tickets = [];
  const a = hidden('a0000000-0000-4000-8000-000000000081', 'Invite A');
  const b = hidden('a0000000-0000-4000-8000-000000000082', 'Invite B');
  await installPublic(page, { event });
  await page.route('**/api/events/public/ui-public-fixture/tickets', route => route.fulfill({ json: {
    ...event, ticketing: { ...event.ticketing, tickets: [route.request().postDataJSON().accessCode === 'A' ? a : b] },
  } }));
  await openEvent(page);
  await openRegister(page);
  await page.getByLabel('Invitation code', { exact: true }).fill('A');
  await page.getByRole('button', { name: 'Apply code', exact: true }).click();
  await page.getByRole('combobox', { name: 'Invite A quantity', exact: true }).selectOption('2');
  await page.getByLabel('Invitation code', { exact: true }).fill('B');
  await page.getByRole('button', { name: 'Apply code', exact: true }).click();
  await expect(page.locator('.public-order-total')).toContainText('0 tickets');
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
});

test('Replacing an invitation code removes inaccessible selections and retains public selections', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const event = structuredClone(publicAttendeeEvent);
  event.ticketing.questions = [];
  event.ticketing.hasHiddenTickets = true;
  const general = event.ticketing.tickets[0];
  const a = hidden('a0000000-0000-4000-8000-000000000081', 'Invite A');
  const b = hidden('a0000000-0000-4000-8000-000000000082', 'Invite B');
  const observed = await installPublic(page, { event });
  await page.route('**/api/events/public/ui-public-fixture/tickets', route => route.fulfill({ json: {
    ...event, ticketing: { ...event.ticketing, tickets: [general, route.request().postDataJSON().accessCode === 'A' ? a : b] },
  } }));
  await openEvent(page);
  await openRegister(page);
  await page.getByLabel('Invitation code', { exact: true }).fill('A');
  await page.getByRole('button', { name: 'Apply code', exact: true }).click();
  await page.getByRole('combobox', { name: 'General admission quantity', exact: true }).selectOption('1');
  await page.getByRole('combobox', { name: 'Invite A quantity', exact: true }).selectOption('2');
  await page.getByLabel('Invitation code', { exact: true }).fill('B');
  await page.getByRole('button', { name: 'Apply code', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Invite B quantity', exact: true })).toHaveValue('0');
  await expect(page.getByRole('combobox', { name: 'General admission quantity', exact: true })).toHaveValue('1');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const code = page.getByLabel('Invitation code', { exact: true });
    const bounds = await code.boundingBox();
    const apply = await page.getByRole('button', { name: 'Apply code', exact: true }).boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(100);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(Math.abs(bounds.y + bounds.height / 2 - apply.y - apply.height / 2)).toBeLessThanOrEqual(1);
    await expect(code).toHaveValue('B');
  }
  await expect(page.locator('.public-order-total')).toContainText('1 ticket');
  await expect(page.getByText('Your ticket selection changed. Review the available tickets.', { exact: true })).toBeVisible();
  await page.screenshot({ path: `${evidence}/invitation-replacement.png`, fullPage: true });
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('Avery');
  await page.getByRole('textbox', { name: 'Email address', exact: true }).fill('avery@example.test');
  await submitButton(page).click();
  await expect(page.getByRole('heading', { name: 'You’re in.', exact: true })).toBeFocused();
  expect(observed.reservations).toHaveLength(1);
  expect(observed.reservations[0].items.map(item => ({ ticketId: item.ticketId, quantity: item.quantity }))).toEqual([{ ticketId: general.id, quantity: 1 }]);
  expect(observed.reservations[0].accessCode).toBe('B');
});

test('An ambiguous hidden-ticket order retains its original canonical request for retry', async ({ page }) => {
  const event = structuredClone(publicAttendeeEvent);
  event.ticketing.questions = [];
  event.ticketing.tickets = [hidden('a0000000-0000-4000-8000-000000000081', 'Invite A')];
  event.ticketing.hasHiddenTickets = true;
  const requests = [];
  await installPublic(page, { event });
  await page.route('**/api/events/public/ui-public-fixture/orders', async route => {
    requests.push(route.request().postData());
    if (requests.length === 1) return route.abort();
    return route.fulfill({ json: publicOrderReceipt() });
  });
  await openEvent(page);
  await openRegister(page);
  await page.getByRole('combobox', { name: 'Invite A quantity', exact: true }).selectOption('1');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('Avery');
  await page.getByRole('textbox', { name: 'Email address', exact: true }).fill('avery@example.test');
  await submitButton(page).click();
  await expect(page.getByRole('button', { name: 'Retry my order', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change tickets', exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Your name', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Retry my order', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'You’re in.', exact: true })).toBeFocused();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toBe(requests[0]);
});
