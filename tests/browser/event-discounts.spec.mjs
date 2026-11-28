import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { studioUiPolicy } from './studio-ui-policy.mjs';
import {
  installPublic,
  openEvent,
  openRegister,
  submitButton,
  expectNoOverflow,
} from './public-fixture.mjs';
import {
  publicAttendeeEvent,
  publicOrderReceipt,
} from '../fixtures/public-attendee-browser.mjs';
import { eventId, installStudio, screen } from './fixture.mjs';
const evidence = 'work/feature-program/regressions/event-discounts';
const offerId = 'a0000000-0000-4000-8000-000000000081';
const quoted = (body, discount = 1000) => ({
  id: crypto.randomUUID(),
  subtotal: body.items.reduce((n, i) => n + i.quantity * 2500, 0),
  discount,
  total: body.items.reduce((n, i) => n + i.quantity * 2500, 0) - discount,
  currency: 'cad',
  offerId,
  label: 'Community offer',
  code: body.discountCode,
  ticketingRevision: 1,
  discountRevision: 1,
  expiresAt: new Date(Date.now() + 600000).toISOString(),
});
for (const width of [390, 1440]) {
  test(`discounted checkout reviews and preserves gross, discount and net at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    const event = structuredClone(publicAttendeeEvent);
    Object.assign(event.ticketing.tickets[0], { price: 2500 });
    Object.assign(event.ticketing, { questions: [], paymentsAvailable: true });
    let accepted;
    const receipt = publicOrderReceipt({
      status: 'pending',
      paymentState: 'open',
    });
    receipt.payment.amount = 4000;
    receipt.payment.items = [
      { name: 'General admission', quantity: 2, price: 2500 },
    ];
    receipt.items = [];
    const observed = await installPublic(page, {
      event,
      quote: (body) => {
        accepted = quoted(body);
        return accepted;
      },
      reserve: () => ({
        ...receipt,
        pricing: accepted,
        payment: { ...receipt.payment, pricing: accepted },
      }),
    });
    await openEvent(page);
    await openRegister(page);
    await page
      .getByRole('combobox', { name: 'General admission quantity' })
      .selectOption('2');
    await page.getByLabel('Discount code', { exact: true }).fill('COMMUNITY');
    await page.getByRole('button', { name: 'Apply code', exact: true }).click();
    await expect(page.getByLabel('Order pricing')).toContainText('CAD 50.00');
    await expect(page.getByLabel('Order pricing')).toContainText('−CAD 10.00');
    await expect(page.getByLabel('Order pricing')).toContainText('CAD 40.00');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Your name', { exact: true }).fill('Avery');
    await page
      .getByLabel('Email address', { exact: true })
      .fill('avery@example.test');
    await mkdir(evidence, { recursive: true });
    await expectNoOverflow(page);
    await page.screenshot({
      path: `${evidence}/checkout-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    });
    await page
      .getByRole('button', { name: 'Continue to payment', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Complete your payment.' }),
    ).toBeVisible();
    expect(observed.reservations[0]).toMatchObject({
      quoteId: accepted.id,
      acceptedTotal: 4000,
      acceptedCurrency: 'cad',
      discountCode: 'COMMUNITY',
    });
    await expect(page.getByLabel('Order pricing')).toContainText('CAD 50.00');
    await expect(page.getByLabel('Order pricing')).toContainText('−CAD 10.00');
    await expectNoOverflow(page);
    await page.screenshot({
      path: `${evidence}/receipt-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    });
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByLabel('Order pricing')).toBeVisible();
    expect(observed.blocked).toEqual([]);
  });
}

test('full discount reserves a payment-blocked ticket without Stripe and retains pricing on its receipt and print view', async ({
  page,
}) => {
  const event = structuredClone(publicAttendeeEvent);
  Object.assign(event.ticketing.tickets[0], {
    price: 2500,
    available: false,
    unavailableReason: 'payment',
  });
  Object.assign(event.ticketing, { questions: [], paymentsAvailable: false });
  const receipt = publicOrderReceipt();
  let price;
  const observed = await installPublic(page, {
    event,
    quote: (body) => {
      price = quoted(body, 2500);
      return price;
    },
    reserve: () => ({ ...receipt, pricing: price }),
  });
  await openEvent(page);
  await openRegister(page);
  await expect(
    page.getByText('Card checkout unavailable; full discount required', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'General admission quantity' }),
  ).toBeEnabled();
  await page
    .getByRole('combobox', { name: 'General admission quantity' })
    .selectOption('1');
  await page.getByLabel('Discount code', { exact: true }).fill('FREE');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Order pricing')).toContainText('CAD 0.00');
  await page.getByLabel('Your name', { exact: true }).fill('Avery');
  await page
    .getByLabel('Email address', { exact: true })
    .fill('avery@example.test');
  await submitButton(page).click();
  await page
    .getByRole('dialog', { name: 'You’re in', exact: true })
    .getByRole('button', { name: 'View ticket', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Your tickets are ready.' }),
  ).toBeFocused();
  await expect(page.getByLabel('Order pricing')).toContainText('−CAD 25.00');
  expect(observed.reservations).toHaveLength(1);
  expect(observed.reservations[0]).toMatchObject({
    quoteId: price.id,
    discountCode: 'FREE',
    acceptedTotal: 0,
    acceptedCurrency: 'cad',
    items: [{ ticketId: event.ticketing.tickets[0].id, quantity: 1 }],
  });
  expect(observed.blocked).toEqual([]);
  expect(observed.external.filter((origin) => /stripe/i.test(origin))).toEqual(
    [],
  );
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByLabel('Order pricing')).toBeVisible();
  await mkdir(evidence, { recursive: true });
  await writeFile(
    evidence + '/zero-total-checkout.json',
    JSON.stringify(
      {
        quote: price,
        receiptSummary: await page.getByLabel('Order pricing').innerText(),
        observed,
      },
      null,
      2,
    ),
  );
});

test('a partial discount cannot advance a payment-blocked ticket to buyer details', async ({
  page,
}) => {
  const event = structuredClone(publicAttendeeEvent);
  Object.assign(event.ticketing.tickets[0], {
    price: 2500,
    available: false,
    unavailableReason: 'payment',
  });
  Object.assign(event.ticketing, { questions: [], paymentsAvailable: false });
  const observed = await installPublic(page, {
    event,
    quote: (body) => quoted(body, 1000),
  });
  await openEvent(page);
  await openRegister(page);
  await page
    .getByRole('combobox', { name: 'General admission quantity' })
    .selectOption('1');
  await page.getByLabel('Discount code', { exact: true }).fill('PARTIAL');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'A discount covering the full total is required',
  );
  await expect(page.getByLabel('Order pricing')).toContainText('CAD 15.00');
  await expect(
    page.getByRole('combobox', { name: 'General admission quantity' }),
  ).toHaveValue('1');
  await expect(page.getByLabel('Your name', { exact: true })).toHaveCount(0);
  expect(observed.reservations).toEqual([]);
});

for (const unavailableReason of ['capacity', 'sales_window']) {
  test(`a full discount does not enable tickets blocked by ${unavailableReason}`, async ({
    page,
  }) => {
    const event = structuredClone(publicAttendeeEvent);
    Object.assign(event.ticketing.tickets[0], {
      price: 2500,
      available: false,
      unavailableReason,
      full: unavailableReason === 'capacity',
    });
    event.ticketing.tickets.push({
      ...event.ticketing.tickets[0],
      id: 'a0000000-0000-4000-8000-000000000022',
      name: 'Open admission',
      full: false,
      unavailableReason: 'payment',
    });
    Object.assign(event.ticketing, { questions: [], paymentsAvailable: false });
    let quotes = 0;
    const observed = await installPublic(page, {
      event,
      quote: (body) => {
        quotes++;
        return quoted(body, 2500);
      },
    });
    await openEvent(page);
    await openRegister(page);
    await expect(
      page.getByRole('combobox', { name: 'General admission quantity' }),
    ).toBeDisabled();
    await page
      .getByRole('combobox', { name: 'Open admission quantity' })
      .selectOption('1');
    await page.getByLabel('Discount code', { exact: true }).fill('FREE');
    await page.getByRole('button', { name: 'Apply code', exact: true }).click();
    await expect(page.getByLabel('Order pricing')).toContainText('CAD 0.00');
    await expect(
      page.getByRole('combobox', { name: 'General admission quantity' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('combobox', { name: 'Open admission quantity' }),
    ).toHaveValue('1');
    await expect(
      page.getByRole('heading', { name: 'Choose your tickets', exact: true }),
    ).toBeVisible();
    expect(quotes).toBe(1);
    expect(observed.reservations).toEqual([]);
  });
}

for (const width of [390, 1440]) {
  test(`native discount editor retains draft and saves after the exact price review at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    await installStudio(page);
    await page.evaluate(
      await readFile(
        new URL('../fixtures/organizer-ui-browser.js', import.meta.url),
        'utf8',
      ),
    );
    await screen(page, '#event/' + eventId + '/manage/discounts');
    await page
      .getByRole('button', { name: 'Add discount', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Offer name', { exact: true })
      .fill('Community offer');
    await dialog.getByLabel('Code', { exact: true }).fill('COMMUNITY');
    await dialog.getByLabel('Percent off', { exact: true }).fill('20');
    await dialog
      .getByLabel('Maximum orders (optional)', { exact: true })
      .fill('50');
    await dialog
      .getByRole('button', { name: 'Keep discount', exact: true })
      .click();
    await expect(
      page.getByText('Community offer', { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() =>
        window.__organizerQA.calls.filter(
          (c) => c.path.endsWith('/discounts') && c.method === 'PUT',
        ),
      ),
    ).toHaveLength(0);
    // Leaving for another Manage screen and returning keeps the unsaved discount draft.
    await screen(page, '#event/' + eventId + '/manage/tickets');
    await screen(page, '#event/' + eventId + '/manage/discounts');
    await expect(
      page.getByText('Community offer', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Review discounts', exact: true })
      .click();
    await expect(page.getByRole('alertdialog')).toContainText(
      'Existing orders keep their original prices',
    );
    await page
      .getByRole('button', { name: 'Save discounts', exact: true })
      .click();
    await expect(
      page.getByText('Discount settings saved.', { exact: true }),
    ).toBeVisible();
    const saved = await page.evaluate(() =>
      window.__organizerQA.calls.filter(
        (c) => c.path.endsWith('/discounts') && c.method === 'PUT',
      ),
    );
    expect(saved).toHaveLength(1);
    expect(saved[0].body).toMatchObject({
      revision: 0,
      confirmed: true,
      settings: {
        offers: [
          {
            name: 'Community offer',
            maxUses: 50,
            reduction: { kind: 'percent', basisPoints: 2000 },
          },
        ],
      },
    });
    await mkdir(evidence, { recursive: true });
    await page
      .getByRole('button', { name: 'Edit', exact: true })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
    const axe = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const policy = studioUiPolicy(width);
    const rendered = await checkPage(page, policy);
    await writeFile(
      `${evidence}/ui-check-${width}.json`,
      JSON.stringify({ axe: axe.violations, rendered }, null, 2),
    );
    expect(axe.violations).toEqual([]);
    await page.screenshot({
      path: `${evidence}/native-editor-${width}.png`,
      fullPage: true,
      animations: 'disabled',
    });
    await expectNoOverflow(page);
  });
}

for (const withFixedOffer of [false, true]) {
  test(`currency-only discount change requires review with ${withFixedOffer ? 'a fixed offer' : 'no offers'}`, async ({
    page,
  }) => {
    await installStudio(page);
    await page.evaluate(
      await readFile(
        new URL('../fixtures/organizer-ui-browser.js', import.meta.url),
        'utf8',
      ),
    );
    const offers = withFixedOffer
      ? [
          {
            id: offerId,
            kind: 'code',
            name: 'Community offer',
            code: 'COMMUNITY',
            enabled: true,
            reduction: { kind: 'fixed', amount: 1000 },
            ticketIds: [],
            opensAt: null,
            closesAt: null,
            maxUses: null,
          },
        ]
      : [];
    await page.evaluate(
      ({ eventId, offers }) => {
        const state = window.__organizerQA;
        state.ticketing.get(eventId).settings.currency = 'usd';
        state.discounts.set(eventId, {
          eventId,
          revision: 4,
          settings: { currency: 'cad', offers },
          uses: {},
        });
      },
      { eventId, offers },
    );
    await screen(page, '#event/' + eventId + '/manage/discounts');
    await expect(
      page.getByRole('alert').filter({ hasText: 'Ticket currency changed.' }),
    ).toContainText('Review fixed amounts before saving discounts in USD.');
    if (withFixedOffer)
      await expect(page.getByText(/CAD\s+10\.00/)).toBeVisible();
    else
      await expect(
        page.getByText('No discounts', { exact: true }),
      ).toBeVisible();
    await page
      .getByRole('button', { name: 'Review discounts', exact: true })
      .click();
    const review = page.getByRole('alertdialog', {
      name: 'Save discount settings?',
    });
    await expect(review).toContainText(
      'new buyers in USD. Existing orders keep their original prices.',
    );
    expect(
      await page.evaluate(() =>
        window.__organizerQA.calls.filter(
          (call) => call.path.endsWith('/discounts') && call.method === 'PUT',
        ),
      ),
    ).toEqual([]);
    await review
      .getByRole('button', { name: 'Save discounts', exact: true })
      .click();
    await expect(
      page.getByText('Discount settings saved.', { exact: true }),
    ).toBeVisible();
    const saved = await page.evaluate(
      (id) => ({
        calls: window.__organizerQA.calls.filter(
          (call) => call.path.endsWith('/discounts') && call.method === 'PUT',
        ),
        record: window.__organizerQA.discounts.get(id),
      }),
      eventId,
    );
    expect(saved.calls).toHaveLength(1);
    expect(saved.calls[0].body).toEqual({
      revision: 4,
      confirmed: true,
      settings: { currency: 'usd', offers },
    });
    expect(saved.record).toEqual({
      eventId,
      revision: 5,
      settings: { currency: 'usd', offers },
      uses: {},
    });
    await expect(
      page.getByRole('button', { name: 'Review discounts', exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByText('Ticket currency changed.', { exact: false }),
    ).toHaveCount(0);
    if (withFixedOffer)
      await expect(page.getByText(/USD\s+10\.00/)).toBeVisible();
    await mkdir(evidence, { recursive: true });
    await writeFile(
      evidence +
        '/currency-only-' +
        (withFixedOffer ? 'fixed' : 'empty') +
        '.json',
      JSON.stringify(saved, null, 2),
    );
  });
}
