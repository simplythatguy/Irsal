import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import {
  installPublic as installPublicFixture,
  openEvent,
  openRegister,
  registerSheet,
  submitButton,
} from './public-fixture.mjs';
import { installPublicRoutes as installPublicRouteFixture } from './public-route-fixture.mjs';
import { publicAttendeeEvent } from '../fixtures/public-attendee-browser.mjs';

async function localFonts(page) {
  for (const [name, directory] of [
    ['inter-latin-wght-normal.woff2', '@fontsource-variable/inter'],
    ['instrument-serif-latin-400-normal.woff2', '@fontsource/instrument-serif'],
    ['instrument-serif-latin-400-normal.woff', '@fontsource/instrument-serif'],
  ])
    await page.route('**/' + name, (route) =>
      route.fulfill({
        path: fileURLToPath(
          new URL(
            '../../node_modules/' + directory + '/files/' + name,
            import.meta.url,
          ),
        ),
      }),
    );
}
async function installPublic(page, options) {
  const fixture = await installPublicFixture(page, options);
  await localFonts(page);
  return fixture;
}
async function installPublicRoutes(page, options) {
  const fixture = await installPublicRouteFixture(page, options);
  await localFonts(page);
  return fixture;
}

const evidence = 'work/attendee-enhancements';
const selectionPrefix = 'irsal-public-registration-selection:v1:';
const groupEvent = () => {
  const event = structuredClone(publicAttendeeEvent);
  event.ticketing.collectAttendees = true;
  event.ticketing.questions.push({
    id: 'a0000000-0000-4000-8000-000000000032',
    label: 'I agree to the attendee terms',
    type: 'terms',
    required: true,
    options: [],
    ticketIds: [],
    condition: null,
  });
  return event;
};
// A single free ticket opens Register straight to details for one person; its count is a stepper there.
async function choose(page, count = '2', { skipsTickets = true } = {}) {
  await openRegister(page);
  const details = page.getByRole('heading', { name: 'Your details', exact: true });
  if (skipsTickets) {
    await expect(details).toBeFocused();
    await expect(page.getByRole('button', { name: 'More tickets', exact: true })).toHaveCount(0);
    for (let n = 1; n < Number(count); n++)
      await page.getByRole('button', { name: 'Add a ticket', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Tickets', exact: true }).locator('output')).toHaveText(count);
    return;
  }
  await page
    .getByRole('combobox', { name: 'General admission quantity' })
    .selectOption(count);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(details).toBeFocused();
}
async function selectionData(page) {
  return page.evaluate(
    (prefix) =>
      Object.keys(sessionStorage)
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({
          key,
          value: JSON.parse(sessionStorage.getItem(key)),
        })),
    selectionPrefix,
  );
}

test('mobile initial group progress restores only ticket choices and explicitly clears every form field', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const observed = await installPublic(page, { event: groupEvent() });
  await openEvent(page);
  await choose(page);
  await page
    .getByRole('textbox', { name: 'Your name', exact: true })
    .fill('Private buyer');
  await page
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill('private@example.test');
  await page
    .getByRole('textbox', { name: 'Attendee name', exact: true })
    .first()
    .fill('Private attendee');
  await page
    .getByRole('checkbox', {
      name: 'I agree to the attendee terms *',
      exact: true,
    })
    .first()
    .check();
  const saved = await selectionData(page);
  expect(saved).toHaveLength(1);
  expect(saved[0].value).toMatchObject({
    step: 'details',
    items: [{ quantity: 2 }],
  });
  expect(JSON.stringify(saved.map((entry) => entry.value))).not.toMatch(
    /Private|private|answers|attendees|manageToken|email/,
  );
  await page.reload();
  await expect(
    page.getByText(
      'Ticket selection restored for this tab. Enter your details and answers again.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'Your name', exact: true }),
  ).toHaveValue('');
  await expect(
    page.getByRole('textbox', { name: 'Email address', exact: true }),
  ).toHaveValue('');
  await expect(
    page.getByRole('textbox', { name: 'Attendee name', exact: true }),
  ).toHaveCount(2);
  await expect(
    page.getByRole('textbox', { name: 'Attendee name', exact: true }).first(),
  ).toHaveValue('');
  await expect(
    page
      .getByRole('checkbox', {
        name: 'I agree to the attendee terms *',
        exact: true,
      })
      .first(),
  ).not.toBeChecked();
  await mkdir(evidence, { recursive: true });
  await page.screenshot({
    path: evidence + '/mobile-restored-selection.png',
    fullPage: true,
  });
  await page
    .getByRole('button', { name: 'Clear registration', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Choose your tickets' }),
  ).toBeFocused();
  await expect(
    page.getByRole('combobox', { name: 'General admission quantity' }),
  ).toHaveValue('0');
  expect(await selectionData(page)).toHaveLength(0);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await expect(registerSheet(page)).toBeHidden();
  expect(observed.reservations).toHaveLength(0);
  expect(observed.blocked).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test('expired selections and changed form definitions do not restore prior progress', async ({
  page,
}) => {
  const event = groupEvent();
  await installPublic(page, { event });
  await openEvent(page);
  await choose(page);
  await page.evaluate((prefix) => {
    for (const key of Object.keys(sessionStorage).filter((key) =>
      key.startsWith(prefix),
    )) {
      const value = JSON.parse(sessionStorage.getItem(key));
      value.savedAt = Date.now() - 31 * 60 * 1000;
      sessionStorage.setItem(key, JSON.stringify(value));
    }
  }, selectionPrefix);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await expect(registerSheet(page)).toBeHidden();
  await choose(page);
  event.ticketing.questions[0].label = 'Updated dietary question';
  await page.route('**/api/events/public/' + event.slug, (route) =>
    route.fulfill({ json: event }),
  );
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await expect(registerSheet(page)).toBeHidden();
  await expect(
    page.getByText(
      'Ticket selection restored for this tab. Enter your details and answers again.',
    ),
  ).toHaveCount(0);
});

test('group validation links name the attendee, retain entered details and focus the failed field', async ({
  page,
}) => {
  const observed = await installPublic(page, { event: groupEvent() });
  await openEvent(page);
  await choose(page);
  await page
    .getByRole('textbox', { name: 'Your name', exact: true })
    .fill('Avery');
  await page
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill('avery@example.test');
  await page
    .getByRole('textbox', { name: 'Attendee name', exact: true })
    .first()
    .fill('Avery');
  await submitButton(page).press('Enter');
  await expect(
    page.getByText('Complete the required details before reserving.'),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Attendee 2 · Attendee name', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'Attendee name', exact: true }).nth(1),
  ).toBeFocused();
  await expect(
    page.getByRole('textbox', { name: 'Your name', exact: true }),
  ).toHaveValue('Avery');
  await expect(
    page.getByRole('textbox', { name: 'Email address', exact: true }),
  ).toHaveValue('avery@example.test');
  expect(observed.reservations).toHaveLength(0);
  await mkdir(evidence, { recursive: true });
  const accessibility = await new AxeBuilder({ page })
    .include('.public-event-rsvp')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.screenshot({
    path: evidence + '/group-validation.png',
    fullPage: true,
  });
});

test('registration still reserves when all session storage operations are unavailable', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage disabled', 'SecurityError');
      },
    });
  });
  const observed = await installPublic(page);
  await openEvent(page);
  await choose(page, '1');
  await expect(
    page.getByText(
      'This browser cannot keep ticket choices. Keep this page open until you submit.',
    ),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: 'Your name', exact: true })
    .fill('Avery');
  await page
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill('avery@example.test');
  await page.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
  await submitButton(page).click();
  await expect(page.getByRole('heading', { name: 'You’re in' })).toBeFocused();
  expect(observed.reservations).toHaveLength(1);
  expect(observed.blocked).toEqual([]);
});

test('an actual persisted receipt groups the calendar with reviewed arrival directions and clears safe progress', async ({
  page,
}) => {
  const fixture = await installPublicRoutes(page, {
    eventLocation: {
      address: {
        label: 'Garden Hall, Edmonton',
        lat: 53.54,
        lng: -113.49,
        placeId: 'garden',
      },
      lat: 53.5405,
      lng: -113.4905,
    },
  });
  try {
    await page.goto('/e/' + fixture.event.publicSlug);
    await choose(page, '1');
    await page
      .getByRole('textbox', { name: 'Your name', exact: true })
      .fill('Avery');
    await page
      .getByRole('textbox', { name: 'Email address', exact: true })
      .fill('avery@example.test');
    await page
      .getByRole('checkbox', { name: 'Vegetarian', exact: true })
      .check();
    await submitButton(page).click();
    const success = page.getByRole('dialog', { name: 'You’re in', exact: true });
    await expect(success.getByRole('heading', { name: 'You’re in' })).toBeFocused();
    await expect(
      success.getByRole('link', { name: 'Add to calendar' }),
    ).toHaveAttribute('href', /\/calendar$/);
    await success.getByRole('button', { name: 'View ticket', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Your tickets are ready.' }),
    ).toBeFocused();
    const arrival = page.getByRole('region', { name: 'Plan your arrival' });
    await expect(
      arrival.getByRole('img', { name: 'Map of Garden Hall, Edmonton' }),
    ).toBeVisible();
    await expect(
      arrival.getByRole('link', { name: 'Directions' }),
    ).toHaveAttribute('href', /query=53\.5405%2C-113\.4905/);
    await expect(
      arrival.getByRole('link', { name: 'Add to calendar' }),
    ).toHaveAttribute('href', /\/calendar$/);
    expect(await selectionData(page)).toHaveLength(0);
    await expect(page).toHaveURL(/#order=[a-f0-9]{64}$/);
    await mkdir(evidence, { recursive: true });
    await expect(page.locator('[data-loading-spinner]:visible')).toHaveCount(0);
    await page.screenshot({
      path: evidence + '/receipt-arrival.png',
      fullPage: true,
    });
    expect(fixture.blocked).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test('a validation response focuses its error and keeps the same editable buyer details', async ({
  page,
}) => {
  await installPublic(page);
  await page.route('**/api/events/public/ui-public-fixture/orders', (route) =>
    route.fulfill({
      status: 400,
      json: { error: 'The selected tickets changed. Review your selection.' },
    }),
  );
  await openEvent(page);
  await choose(page, '1');
  await page
    .getByRole('textbox', { name: 'Your name', exact: true })
    .fill('Avery');
  await page
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill('avery@example.test');
  await page.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
  await submitButton(page).click();
  await expect(
    page.getByRole('alert').filter({
      hasText: 'The selected tickets changed. Review your selection.',
    }),
  ).toBeFocused();
  await expect(
    page.getByRole('textbox', { name: 'Your name', exact: true }),
  ).toHaveValue('Avery');
  await expect(
    page.getByRole('textbox', { name: 'Your name', exact: true }),
  ).toBeEditable();
  await expect(
    page.getByRole('checkbox', { name: 'Vegetarian', exact: true }),
  ).toBeChecked();
  // The free single ticket's count changes in place, keeping the buyer's details.
  const tickets = page.getByRole('group', { name: 'Tickets', exact: true });
  await expect(tickets.getByRole('button', { name: 'Remove a ticket', exact: true })).toBeDisabled();
  await tickets.getByRole('button', { name: 'Add a ticket', exact: true }).click();
  await expect(tickets.locator('output')).toHaveText('2');
  await expect(
    page.getByRole('textbox', { name: 'Your name', exact: true }),
  ).toHaveValue('Avery');
});

test('the invitation shows the actual public price range without implying paid availability', async ({
  page,
}) => {
  const event = structuredClone(publicAttendeeEvent);
  event.ticketing.tickets[0].price = 1200;
  event.ticketing.tickets[0].available = false;
  event.ticketing.tickets.push({
    ...event.ticketing.tickets[0],
    id: 'a0000000-0000-4000-8000-000000000022',
    name: 'Supporter',
    price: 2500,
  });
  await installPublic(page, { event });
  await openEvent(page);
  await expect(page.locator('.ep-status')).toHaveText(
    /^From CAD\s12\.00$/,
  );
  await openRegister(page);
  await expect(
    page.getByRole('combobox', { name: 'General admission quantity' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('combobox', { name: 'Supporter quantity' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Continue', exact: true }),
  ).toBeDisabled();
});

test('unlocking invitation tickets preserves live attendee details and answers while adding empty questions', async ({
  page,
}) => {
  const event = structuredClone(publicAttendeeEvent);
  event.ticketing.collectAttendees = true;
  event.ticketing.hasHiddenTickets = true;
  const unlocked = structuredClone(event);
  const hiddenTicketId = 'a0000000-0000-4000-8000-000000000023';
  unlocked.ticketing.tickets.push({
    ...unlocked.ticketing.tickets[0],
    id: hiddenTicketId,
    name: 'Invitation admission',
    hidden: true,
  });
  unlocked.ticketing.questions.push({
    id: 'a0000000-0000-4000-8000-000000000033',
    label: 'Invitation meal note',
    type: 'text',
    required: false,
    options: [],
    ticketIds: [],
    condition: null,
  });
  const observed = await installPublic(page, { event });
  await page.route('**/api/events/public/' + event.slug + '/tickets', (route) =>
    route.fulfill({ json: unlocked }),
  );
  await openEvent(page);
  await choose(page, '1', { skipsTickets: false });
  await page
    .getByRole('textbox', { name: 'Your name', exact: true })
    .fill('Buyer Avery');
  await page
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill('buyer@example.test');
  await page
    .getByRole('textbox', { name: 'Attendee name', exact: true })
    .fill('Guest Avery');
  await page
    .getByRole('textbox', { name: 'Attendee email · optional', exact: true })
    .fill('guest@example.test');
  await page.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
  await page
    .getByRole('button', { name: 'Change tickets', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: 'Invitation code', exact: true })
    .fill('FRIENDS');
  await page.getByRole('button', { name: 'Apply code', exact: true }).click();
  await expect(
    page.getByRole('combobox', {
      name: 'Invitation admission quantity',
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: 'Attendee name', exact: true }),
  ).toHaveValue('Guest Avery');
  await expect(
    page.getByRole('textbox', {
      name: 'Attendee email · optional',
      exact: true,
    }),
  ).toHaveValue('guest@example.test');
  await expect(
    page.getByRole('checkbox', { name: 'Vegetarian', exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole('textbox', { name: 'Your name', exact: true }),
  ).toHaveValue('Buyer Avery');
  await expect(
    page.getByRole('textbox', { name: 'Invitation meal note', exact: true }),
  ).toHaveValue('');
  expect(observed.reservations).toHaveLength(0);
  const saved = await selectionData(page);
  expect(JSON.stringify(saved.map((entry) => entry.value))).not.toMatch(
    /Avery|buyer@example|guest@example|Vegetarian|answers|attendees/,
  );
  await mkdir(evidence, { recursive: true });
  await page.screenshot({
    path: evidence + '/invitation-preserved-details.png',
    fullPage: true,
  });
});
