import { expect } from '@playwright/test';
import {
  publicAttendeeEvent,
  publicDirectoryPage,
  publicOrderReceipt,
} from '../fixtures/public-attendee-browser.mjs';

export const capability = 'c'.repeat(64);
export const savedKey = 'irsal-saved-public-events-v1';
export const secondPublicId = 'a0000000-0000-4000-8000-000000000012';
export const evidenceDirectory =
  'work/ui-ux-implementation-2026-10-12/public-browser';

export async function installPublic(page, options = {}) {
  const observed = {
    reservations: [],
    management: [],
    discovery: [],
    blocked: [],
    external: [],
  };
  const event = structuredClone(options.event ?? publicAttendeeEvent);
  if (event.ticketing?.refundPolicy === 'none')
    event.ticketing.refundPolicy = 'no_refunds';
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
      observed.external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === '/api/events/discover') {
      observed.discovery.push(url.search);
      const result = options.directory
        ? await options.directory(url, route)
        : publicDirectoryPage(Number(url.searchParams.get('page') ?? '1'));
      if (result === null) return;
      return route.fulfill({ json: result });
    }
    if (
      url.pathname === '/api/events/public/' + event.slug &&
      request.method() === 'GET'
    )
      return route.fulfill({ json: event });
    if (url.pathname === '/api/events/public/' + event.slug + '/series')
      return route.fulfill({ json: { events: [] } });
    if (url.pathname === '/api/events/public/' + event.slug + '/hub')
      return route.fulfill({ json: { hub: { available: false, round: 0, expiresAt: null, resources: [], polls: [], qaEnabled: false, questions: [], ownQuestions: [] }, accepted: null } });
    if (url.pathname === '/api/events/public/' + event.slug + '/sessions')
      return route.fulfill({ json: { agenda: { available: false, publishedRevision: 0, expiresAt: null, sessions: [], tickets: [], bookings: [], legacyGroup: false }, accepted: null, calendar: null } });
    if (url.pathname === '/api/events/public/' + event.slug + '/quote') {
      const body = request.postDataJSON();
      const subtotal = body.items.reduce((sum, i) => sum + i.quantity * (event.ticketing?.tickets.find((t) => t.id === i.ticketId)?.price ?? 0), 0);
      const custom = await options.quote?.(body);
      return route.fulfill({ json: custom ?? { id: crypto.randomUUID(), subtotal, discount: 0, total: subtotal, currency: event.ticketing?.currency ?? 'cad', offerId: null, label: '', code: '', ticketingRevision: 1, discountRevision: 0, expiresAt: new Date(Date.now()+600000).toISOString() } });
    }
    if (url.pathname === '/api/events/public/' + event.slug + '/orders') {
      const body = request.postDataJSON();
      if (url.searchParams.get('manage') === 'true') {
        observed.management.push(body);
        const receipt = structuredClone(
          (await options.manage?.(body)) ??
            options.receipt ??
            publicOrderReceipt(),
        );
        if (receipt.payment?.refundPolicy === 'none')
          receipt.payment.refundPolicy = 'no_refunds';
        return route.fulfill({ json: receipt });
      }
      observed.reservations.push(body);
      const receipt = structuredClone(
        (await options.reserve?.(body)) ??
          options.receipt ??
          publicOrderReceipt(),
      );
      if (receipt.payment?.refundPolicy === 'none')
        receipt.payment.refundPolicy = 'no_refunds';
      return route.fulfill({ json: receipt });
    }
    if (url.pathname === '/api/events/public/' + event.slug + '/manage') {
      observed.management.push(request.postDataJSON());
      return route.fulfill({ json: options.rsvpReceipt });
    }
    if (url.pathname.startsWith('/api/')) {
      observed.blocked.push({ path: url.pathname, method: request.method() });
      return route.fulfill({
        status: 503,
        json: { error: 'Unmocked API blocked by public browser fixture.' },
      });
    }
    return route.continue();
  });
  return observed;
}

export async function openEvent(page, hash = '') {
  await page.goto('/e/ui-public-fixture' + hash);
  await expect(
    page.getByRole('heading', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
}

export const registerSheet = (page) =>
  page.getByRole('dialog', { name: 'Register', exact: true });

export async function openRegister(page) {
  await page
    .locator('.ep-actions')
    .getByRole('button', { name: 'Register', exact: true })
    .click();
  await expect(registerSheet(page)).toBeVisible();
}

export async function registrationDetails(page) {
  await openRegister(page);
  const sheet = registerSheet(page);
  await expect(
    sheet.getByRole('heading', { name: 'Your details', exact: true }),
  ).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Your name', exact: true }).fill('Avery');
  await sheet
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill('avery@example.test');
}

export const submitButton = (page) =>
  registerSheet(page).getByRole('button', { name: 'Register', exact: true });

export async function submitValidOrder(page) {
  await registrationDetails(page);
  await registerSheet(page)
    .getByRole('checkbox', { name: 'Vegetarian', exact: true })
    .check();
  await submitButton(page).press('Enter');
}

export async function expectNoOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
}
