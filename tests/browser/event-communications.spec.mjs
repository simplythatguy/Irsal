import { fillDateField } from './fixture.mjs';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { installStudio, screen, eventId } from './fixture.mjs';
import { installPublic, openEvent } from './public-fixture.mjs';

async function installEmail(page, configured = true) {
  await installStudio(page);
  await page.evaluate(({ eventId, configured }) => {
    window.__operationsQA.guests.get(eventId)[0].source = 'rsvp';
    const guest = window.__operationsQA.guests.get(eventId)[0];
    const state = window.__emailQA = { reviews: [], submissions: [], cancellations: [], items: [], delivered: false, loseSubmission: false };
    const fallback = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
      if (!url.pathname.startsWith('/api/events/' + eventId + '/communications')) return fallback(input, init);
      if (init.method !== 'POST') return Response.json({ configuration: { configured, deliveryVerified: false }, items: state.items.map(item => ({ ...item, state: state.delivered ? 'delivered' : item.state })) });
      const body = JSON.parse(init.body);
      if (url.pathname.endsWith('/review')) {
        state.reviews.push(body);
        const receipt = { id: body.requestId, revision: 1, source: 'rsvp', sourceId: guest.id, sourceRevision: guest.revision, pageRevision: 1, purpose: body.purpose, recipient: guest.email, subject: 'Event reminder: The Long Table', preview: 'The Long Table\n\n' + body.message + '\n\nPrivate confirmation: [private link]', state: 'review', createdAt: new Date().toISOString(), sendAt: body.sendAt ?? new Date().toISOString(), acceptedAt: null, deliveredAt: null, attention: '' };
        state.items = [receipt];
        return Response.json(receipt);
      }
      if (url.pathname.endsWith('/cancel')) {
        state.cancellations.push(body);
        state.items = state.items.map(item => ({ ...item, state: 'cancelled', revision: item.revision + 1 }));
        return Response.json(state.items[0]);
      }
      state.submissions.push(body);
      state.items = state.items.map(item => ({ ...item, state: 'queued', revision: 2 }));
      if (state.loseSubmission) { state.loseSubmission = false; throw Error('Simulated lost acknowledgement'); }
      return Response.json(state.items[0]);
    };
  }, { eventId, configured });
  if (!configured) {
    await screen(page, '#event/' + eventId + '/manage/emails');
    return page.getByRole('region', { name: 'Guest emails', exact: true });
  }
  return openEmails(page);
}

// Manage → Guest emails lists sent email; New email opens the single-guest composer.
async function openEmails(page) {
  await screen(page, '#event/' + eventId + '/manage/emails');
  await page.getByRole('region', { name: 'Guest emails', exact: true }).getByRole('button', { name: 'New email', exact: true }).click();
  return page.getByRole('dialog', { name: 'Attendee email', exact: true });
}

async function leaveEmails(page) {
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: /^(Manage|Back)$/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/manage$'));
}

for (const width of [390, 1440]) test(`email requires an exact native review and refreshes delivery status at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  const dialog = await installEmail(page);
  await dialog.getByRole('textbox', { name: 'Message', exact: true }).fill('Please use the garden entrance.');
  await dialog.getByRole('button', { name: 'Review email', exact: true }).click();
  await expect(dialog.getByText('alex@example.test', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__emailQA.submissions.length)).toBe(0);
  await expect(dialog.getByText(/Private confirmation: \[private link\]/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm email', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: /^Queued$/ })).toBeVisible();
  await page.evaluate(() => { window.__emailQA.delivered = true; });
  await page.keyboard.press('Escape');
  const history = page.getByRole('region', { name: 'Guest emails', exact: true });
  await expect(history.getByRole('button', { name: /alex@example\.test.*Delivered/ })).toBeVisible();
  await history.getByRole('button', { name: /alex@example\.test/ }).click();
  await expect(dialog.getByRole('status').filter({ hasText: /^Delivered$/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expect(async () => expect((await new AxeBuilder({ page }).include('.event-manage-tool').analyze()).violations).toEqual([])).toPass();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mkdir('work/feature-program/evidence', { recursive: true });
  await page.screenshot({ path: `work/feature-program/evidence/attendee-email-${width}.png`, fullPage: true });
});

test('ambiguous confirmation retries the same exact review and retained message survives dismissal', async ({ page }) => {
  let dialog = await installEmail(page);
  await dialog.getByRole('textbox', { name: 'Message', exact: true }).fill('Retained event note');
  await leaveEmails(page);
  await expect(page.getByRole('region', { name: 'Guest emails', exact: true })).toHaveCount(0);
  dialog = await openEmails(page);
  await expect(dialog.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Retained event note');
  await dialog.getByRole('button', { name: 'Review email', exact: true }).click();
  await page.evaluate(() => { window.__emailQA.loseSubmission = true; });
  await dialog.getByRole('button', { name: 'Confirm email', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Simulated lost acknowledgement');
  await dialog.getByRole('button', { name: 'Confirm email', exact: true }).click();
  const calls = await page.evaluate(() => window.__emailQA.submissions);
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
  expect(await page.evaluate(() => window.__emailQA.reviews.length)).toBe(1);
});

test('disabled email configuration says so first and offers no email to write', async ({ page }) => {
  const screenRegion = await installEmail(page, false);
  const off = screenRegion.getByRole('button', { name: 'Email Off', exact: true });
  await expect(off).toBeVisible();
  const newEmail = screenRegion.getByRole('button', { name: 'New email', exact: true });
  await expect(newEmail).toBeDisabled();
  await expect(newEmail, 'the unavailable button says why').toHaveAccessibleDescription('Sends once the email sender is verified.');
  await off.click();
  await expect(page.getByText(/^Tickets and reminders send once the email sender is verified\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy link', exact: true }), 'Guest emails offers nothing that is not email').toHaveCount(0);
  expect(await page.evaluate(() => window.__emailQA.reviews.length)).toBe(0);
});

test('scheduled email reviews the exact instant and requires a native cancellation', async ({ page }) => {
  const dialog = await installEmail(page);
  await dialog.getByRole('button', { name: /^Delivery/ }).click();
  const sendAt = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 16);
  await fillDateField(dialog.getByLabel('Send date and time (optional)', { exact: true }), sendAt);
  await dialog.getByLabel('Time zone', { exact: true }).fill('UTC');
  await dialog.getByRole('button', { name: 'Review email', exact: true }).click();
  expect((await page.evaluate(() => window.__emailQA.reviews))[0].sendAt).toBe(sendAt + ':00.000Z');
  await dialog.getByRole('button', { name: 'Confirm email', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel email', exact: true }).click();
  expect(await page.evaluate(() => window.__emailQA.cancellations.length)).toBe(0);
  await page.getByRole('alertdialog', { name: 'Cancel this email?', exact: true }).getByRole('button', { name: 'Cancel email', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: /^Cancelled$/ })).toBeVisible();
  expect((await page.evaluate(() => window.__emailQA.cancellations))[0]).toEqual({ revision: 2, confirmed: true });
});

test('ticket recovery hides existence, preserves an ambiguous identity and allows a fresh completed request', async ({ page }) => {
  await installPublic(page);
  const requests = [];
  await page.route('**/api/events/public/*/recover', async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.abort('failed');
    return route.fulfill({ status: 202, json: { message: 'Generic response' } });
  });
  await openEvent(page);
  const findTicket = async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Find my ticket', exact: true }).click();
  };
  await findTicket();
  const dialog = page.getByRole('dialog', { name: 'Find my ticket', exact: true });
  await dialog.getByRole('textbox', { name: 'Registration email' }).fill('avery@example.test');
  await dialog.getByRole('button', { name: 'Request confirmation', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Request confirmation', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('If a saved confirmation is available');
  expect(requests[1]).toEqual(requests[0]);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await findTicket();
  await expect(dialog.getByRole('textbox', { name: 'Registration email' })).toHaveValue('avery@example.test');
  await dialog.getByRole('button', { name: 'Request confirmation', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('If a saved confirmation is available');
  expect(requests).toHaveLength(3);
  expect(requests[2].requestId).not.toBe(requests[1].requestId);
  expect(requests[2].email).toBe(requests[1].email);
});
