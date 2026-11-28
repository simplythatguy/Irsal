import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import {
  publicAttendeeEvent,
  publicOrderReceipt,
} from '../fixtures/public-attendee-browser.mjs';
import {
  installPublic,
  openEvent,
  registerSheet,
  submitValidOrder,
} from './public-fixture.mjs';

// The fixture's own zone, so date lines carry no zone name.
test.use({ timezoneId: 'America/Edmonton' });

const shots = 'work/redesign-shots/B';
const main = (page) => page.locator('.ep-actions .ep-primary');
const status = (page) => page.locator('.ep-status');

async function menuItems(page) {
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  const items = await page.getByRole('menuitem').allTextContents();
  await page.keyboard.press('Escape');
  return items;
}

function eventWith(change) {
  const event = structuredClone(publicAttendeeEvent);
  change(event);
  return event;
}

const fullEvent = eventWith((event) => {
  event.full = true;
  for (const ticket of event.ticketing.tickets) {
    ticket.full = true;
    ticket.remaining = 0;
  }
});

test('Register ends on You’re in, then the page swaps in place to You’re going and My ticket', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const observed = await installPublic(page);
  await openEvent(page);
  await expect(status(page)).toHaveText('Free');
  await expect(main(page)).toHaveText('Register');
  expect(await menuItems(page)).toEqual(['Add to calendar', 'Share link', 'Contact host', 'Find my ticket', 'Report']);
  await submitValidOrder(page);
  const card = page.getByRole('dialog', { name: 'You’re in', exact: true });
  await expect(card.getByRole('heading', { name: 'You’re in.', exact: true })).toBeFocused();
  await expect(card.locator('p')).toHaveText('Dinner with neighbours\nFriday 24 October 2036 · 6:00–9:00 PM', { useInnerText: true });
  await expect(card.getByRole('link', { name: 'Add to calendar', exact: true })).toBeVisible();
  await expect(card).not.toContainText(/email/i);
  await card.getByRole('button', { name: 'View ticket', exact: true }).click();
  const ticket = page.getByRole('dialog', { name: 'My ticket', exact: true });
  await expect(ticket.getByRole('img', { name: 'Admission QR code', exact: true })).toBeVisible();
  await expect(ticket).toContainText('Avery · General admission');
  await ticket.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(status(page)).toHaveText('You’re going');
  await expect(main(page)).toHaveText('My ticket');
  const items = await menuItems(page);
  expect(items).toContain('Cancel registration');
  expect(items).not.toContain('Leave waitlist');
  expect(observed.reservations).toHaveLength(1);
  expect(observed.blocked).toEqual([]);
});

test('A full event joins the waitlist, ends on the amber card and offers Leave waitlist only while waiting', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const observed = await installPublic(page, {
    event: fullEvent,
    reserve: () => publicOrderReceipt({ status: 'waitlist' }),
  });
  await openEvent(page);
  await expect(status(page)).toHaveText('Full · waitlist open');
  await expect(main(page)).toHaveText('Join waitlist');
  await main(page).click();
  const sheet = registerSheet(page);
  await expect(sheet).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Your name', exact: true }).fill('Avery');
  await sheet.getByRole('textbox', { name: 'Email address', exact: true }).fill('avery@example.test');
  await sheet.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
  await sheet.getByRole('button', { name: /^(Register|Join waitlist)$/ }).click();
  const card = page.getByRole('dialog', { name: 'You’re on the waitlist', exact: true });
  await expect(card).toContainText('The host can offer you a spot.');
  await card.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(status(page)).toHaveText('You’re on the waitlist');
  await expect(status(page)).toHaveAttribute('data-tone', 'waitlist');
  await expect(main(page)).toHaveCount(0);
  const items = await menuItems(page);
  expect(items).toContain('Leave waitlist');
  expect(items).not.toContain('Cancel registration');
  expect(observed.reservations).toHaveLength(1);
});

test('An invitation link the server cannot read falls back to the ordinary page without sending its token anywhere', async ({ page }) => {
  const token = 'invite_' + 'Q'.repeat(40);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  const observed = await installPublic(page);
  await page.route('**/api/events/public/*/invitation**', (route) =>
    route.fulfill({ status: 404, json: { error: 'This invitation is not available.' } }),
  );
  await openEvent(page, '#invitation=' + token);
  await expect(status(page)).toHaveText('Free');
  await expect(main(page)).toHaveText('Register');
  await expect(page.getByRole('button', { name: 'Decline', exact: true })).toHaveCount(0);
  expect(requests.filter((url) => url.includes(token))).toEqual([]);
  expect(observed.blocked).toEqual([]);
});

test('Accepting an invitation ends on You’re in and swaps the invitation token for a confirmation link', async ({ page }) => {
  const token = 'invite_' + 'A'.repeat(40);
  const requests = [];
  const bodies = [];
  page.on('request', (request) => requests.push(request.url()));
  await installPublic(page);
  await page.route('**/api/events/public/*/invitation**', async (route) => {
    const body = route.request().postDataJSON();
    bodies.push(body);
    const invitation = {
      status: 'pending',
      inviterName: 'Sara Ahmed',
      note: 'Save me a seat.',
      guestName: 'Avery',
    };
    if (route.request().url().endsWith('/accept'))
      return route.fulfill({
        json: {
          invitation: { ...invitation, status: 'accepted' },
          registration: {
            status: 'going',
            name: 'Avery',
            partySize: 1,
            checkedIn: false,
            ticketName: 'General admission',
            checkInCode: 'a0000000-0000-4000-8000-000000000061',
          },
        },
      });
    return route.fulfill({ json: invitation });
  });
  await openEvent(page, '#invitation=' + token);
  await expect(status(page)).toContainText('Sara Ahmed invited you');
  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'You’re in' })).toBeVisible();
  const accept = bodies.find((body) => body.manageToken);
  expect(accept.token).toBe(token);
  expect(accept.manageToken).toMatch(/^[a-f0-9]{64}$/);
  expect(await page.evaluate(() => location.hash)).toBe('#confirmation=' + accept.manageToken);
  expect(requests.filter((url) => url.includes(token))).toEqual([]);
});

for (const width of [1440, 390])
  for (const scheme of ['light', 'dark'])
    test(`Guest states and sheets render at ${width}px in ${scheme}`, async ({ page }) => {
      await mkdir(shots, { recursive: true });
      await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const shot = (name) => page.screenshot({ path: `${shots}/guest-${name}-${width}-${scheme}.png` });
      const fewLeft = eventWith((event) => {
        event.ticketing.tickets[0].remaining = 8;
      });
      const past = eventWith((event) => {
        event.startsAt = '2020-10-25T00:00:00Z';
        event.endsAt = '2020-10-25T03:00:00Z';
        event.date = '24 October 2020';
      });
      for (const [name, event] of [['open', publicAttendeeEvent], ['few-left', fewLeft], ['full', fullEvent], ['past', past]]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await installPublic(page, { event });
        await openEvent(page);
        await shot(name);
      }
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installPublic(page);
      await openEvent(page);
      await page.locator('.ep-actions').getByRole('button', { name: 'Register', exact: true }).click();
      await expect(registerSheet(page)).toBeVisible();
      await shot('register-sheet');
      await page.keyboard.press('Escape');
      await submitValidOrder(page);
      await expect(page.getByRole('heading', { name: 'You’re in.', exact: true })).toBeFocused();
      await shot('youre-in');
      await page.getByRole('button', { name: 'View ticket', exact: true }).click();
      await expect(page.getByRole('img', { name: 'Admission QR code', exact: true })).toBeVisible();
      await shot('ticket');
      await page.keyboard.press('Escape');
      await expect(status(page)).toHaveText('You’re going');
      await shot('going');
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installPublic(page, { event: fullEvent, reserve: () => publicOrderReceipt({ status: 'waitlist' }) });
      await openEvent(page);
      await main(page).click();
      const sheet = registerSheet(page);
      await sheet.getByRole('textbox', { name: 'Your name', exact: true }).fill('Avery');
      await sheet.getByRole('textbox', { name: 'Email address', exact: true }).fill('avery@example.test');
      await sheet.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
      await sheet.getByRole('button', { name: /^(Register|Join waitlist)$/ }).click();
      await expect(page.getByRole('dialog', { name: 'You’re on the waitlist', exact: true })).toBeVisible();
      await shot('waitlist-card');
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await shot('waitlisted');
    });

for (const scheme of ['light', 'dark'])
  test(`The ticket leads with Directions to the pinned spot at 390px in ${scheme}`, async ({ page }) => {
    await mkdir(shots, { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const pinned = eventWith((event) => {
      event.location = { address: 'Garden Hall, 10 Main Street, Edmonton', lat: 53.5461, lng: -113.4938 };
    });
    await installPublic(page, { event: pinned });
    await openEvent(page);
    await submitValidOrder(page);
    await page.getByRole('button', { name: 'View ticket', exact: true }).click();
    const ticket = page.getByRole('dialog', { name: 'My ticket', exact: true });
    const directions = ticket.getByRole('link', { name: 'Directions', exact: true });
    await expect(directions).toHaveAttribute('href', /53\.5461/);
    await expect(ticket.getByRole('img', { name: /^Map of / })).toBeVisible();
    await expect(ticket.getByRole('link', { name: 'Add to calendar' })).toBeVisible();
    expect(await ticket.getByRole('link').evaluateAll((links) => links.some((link) => link.href.includes('#order=')))).toBe(false);
    await page.screenshot({ path: `${shots}/guest-ticket-pinned-390-${scheme}.png` });
  });
