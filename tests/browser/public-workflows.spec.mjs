import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import {
  publicDirectoryPage,
  publicEventId,
  publicQuestionId,
  publicOrderReceipt,
} from '../fixtures/public-attendee-browser.mjs';
import {
  capability,
  savedKey,
  secondPublicId,
  evidenceDirectory,
  installPublic,
  openEvent,
  registrationDetails,
  submitValidOrder,
  submitButton,
  expectNoOverflow,
} from './public-fixture.mjs';

async function saveEvidence(page, name, value = null) {
  await mkdir(evidenceDirectory, { recursive: true });
  await page.screenshot({
    path: `${evidenceDirectory}/${name}.png`,
    fullPage: !name.startsWith('contact-'),
  });
  if (value)
    await writeFile(
      `${evidenceDirectory}/${name}.json`,
      JSON.stringify(value, null, 2),
    );
}

async function accessibility(page, testInfo, selector) {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== 'running'),
  );
  const result = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  await testInfo.attach('axe-results', {
    body: JSON.stringify(result, null, 2),
    contentType: 'application/json',
  });
  expect(result.violations).toEqual([]);
  return result;
}

for (const width of [320, 390, 1440]) {
  test(`Required multiple choice blocks reservations and accepts any one option at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const observed = await installPublic(page);
    await openEvent(page);
    await expect(page.getByRole('region', { name: 'About' })).toContainText(
      'Share a meal and meet the people around you. Bring a favourite story and an appetite.',
    );
    await expect(page.locator('.ep-actions .ep-primary')).toHaveCount(1);
    await registrationDetails(page);
    await submitButton(page).press('Enter');
    const first = page.getByRole('checkbox', {
      name: 'No preference',
      exact: true,
    });
    const error = page.getByRole('alert').filter({
      hasText: 'Choose at least one option for Dietary preferences.',
    });
    await expect(error).toBeVisible();
    await expect(first).toBeFocused();
    expect(observed.reservations).toHaveLength(0);
    await expect(first).toHaveAttribute('aria-invalid', 'true');
    const errorId = await error.getAttribute('id');
    await expect(first).toHaveAttribute('aria-describedby', errorId);
    await expect(
      page.getByRole('group', { name: 'Dietary preferences *', exact: true }),
    ).toHaveAttribute('aria-describedby', errorId);
    expect(
      await page
        .getByRole('checkbox')
        .evaluateAll((inputs) => inputs.every((input) => !input.required)),
    ).toBe(true);
    await expectNoOverflow(page);
    const axe = await accessibility(page, testInfo, '.public-event-page');
    await saveEvidence(page, `required-choice-error-${width}`, {
      axeViolations: axe.violations,
    });
    await page
      .getByRole('checkbox', { name: 'Vegetarian', exact: true })
      .press('Space');
    await expect(error).toHaveCount(0);
    await submitButton(page).press('Enter');
    await expect(
      page.getByRole('heading', { name: 'You’re in.', exact: true }),
    ).toBeFocused();
    expect(observed.reservations).toHaveLength(1);
    expect(observed.reservations[0].items[0].answers[publicQuestionId]).toEqual(
      ['Vegetarian'],
    );
    expect(observed.blocked).toEqual([]);
  });
}

// [status, payment state, heading, card dialog name or false for an inline heading]
const receiptCases = [
  ['going', undefined, 'You’re in.', 'You’re in'],
  ['waitlist', undefined, 'You’re on the waitlist', 'You’re on the waitlist'],
  ['pending', 'open', 'Complete your payment.', false],
  ['pending', 'processing', 'Checking your payment.', false],
];
for (const [status, paymentState, title, card] of receiptCases) {
  test(`Accepted ${status}/${paymentState ?? 'free'} order focuses and announces its actual outcome`, async ({
    page,
  }, testInfo) => {
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const observed = await installPublic(page, {
      reserve: async () => {
        await pending;
        return publicOrderReceipt({ status, paymentState });
      },
    });
    await openEvent(page);
    await submitValidOrder(page);
    await expect.poll(() => observed.reservations.length).toBe(1);
    await expect(
      page.getByRole('button', { name: 'Reserving…', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: title, exact: true }),
    ).toHaveCount(0);
    await expect(
      page.locator('.public-order-checkout h2[aria-live]'),
    ).toHaveCount(0);
    release();
    const heading = page.getByRole('heading', { name: title, exact: true });
    await expect(heading).toBeFocused();
    if (card)
      await expect(
        page.getByRole('dialog', { name: card, exact: true }),
      ).toBeVisible();
    else await expect(heading).toHaveAttribute('aria-live', 'polite');
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() =>
        document.activeElement?.matches('a,button,input,select'),
      ),
    ).toBe(true);
    const axe = await accessibility(page, testInfo, '.public-event-page');
    await saveEvidence(page, `receipt-${status}-${paymentState ?? 'free'}`, {
      axeViolations: axe.violations,
    });
    expect(observed.blocked).toEqual([]);
  });
}

test('Past local payment deadline stays open until a verified server refresh says expired', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const receipt = publicOrderReceipt({
    status: 'pending',
    paymentState: 'open',
  });
  receipt.payment.expiresAt = '2000-01-02T03:04:00Z';
  receipt.payment.checkoutUrl = 'https://checkout.stripe.com/fixture-blocked';
  const observed = await installPublic(page, {
    receipt,
    manage: (body) =>
      body.action === 'refresh'
        ? {
            ...receipt,
            revision: 2,
            payment: {
              ...receipt.payment,
              state: 'expired',
              checkoutUrl: null,
            },
          }
        : receipt,
  });
  await openEvent(page, '#order=' + capability);
  await expect(
    page.getByRole('heading', { name: 'Complete your payment.', exact: true }),
  ).toBeFocused();
  const deadline = page.locator('.public-payment-deadline time');
  await expect(deadline).toHaveAttribute('datetime', '2000-01-02T03:04:00Z');
  await expect(deadline).toContainText('UTC');
  await expect(deadline).toContainText('2000');
  await expect(
    page.getByRole('link', { name: 'Continue to Stripe', exact: true }),
  ).toHaveAttribute('href', 'https://checkout.stripe.com/fixture-blocked');
  await expect(
    page.getByText('This checkout expired and its places were released.', {
      exact: true,
    }),
  ).toHaveCount(0);
  const axe = await accessibility(page, testInfo, '.public-event-page');
  await saveEvidence(page, 'payment-server-deadline-phone', {
    axeViolations: axe.violations,
  });
  await page
    .getByRole('button', { name: 'Check payment status', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('heading', {
      name: 'Your payment reservation expired.',
      exact: true,
    }),
  ).toBeFocused();
  await expect(
    page.getByText('This checkout expired and its places were released.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(deadline).toHaveCount(0);
  expect(observed.management.map((body) => body.action)).toEqual([
    'read',
    'refresh',
  ]);
  expect(observed.reservations).toHaveLength(0);
  expect(observed.external).toEqual([]);
});

for (const kind of ['order', 'confirmation']) {
  test(`A private ${kind} link survives closing and reopening its light-mode ticket`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    const observed = await installPublic(page, {
      rsvpReceipt: {
        status: 'going',
        name: 'Avery',
        partySize: 1,
        checkedIn: false,
        checkedInCount: 0,
        checkInCode: null,
        ticketName: 'General admission',
        confirmationMessage: '',
        onlineUrl: '',
        revision: 1,
      },
    });
    await openEvent(page, '#' + kind + '=' + capability);
    const ticket = page.getByRole('dialog', { name: 'My ticket', exact: true });
    await expect(ticket).toBeVisible();
    await expect(page.locator('.public-event-page')).toHaveCSS('color-scheme', 'light');
    await expect(page.locator('.public-event-page')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await ticket.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(ticket).toBeHidden();
    await page.getByRole('button', { name: 'My ticket', exact: true }).click();
    await expect(ticket).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#' + kind + '=' + capability);
    expect(observed.reservations).toEqual([]);
    await expectNoOverflow(page);
  });
}

test('Discovery URL, scrolled results, Back/Forward and event return restore the actual browser state', async ({
  page,
}, testInfo) => {
  const observed = await installPublic(page);
  await page.goto(
    '/events?q=dinner&location=Edmonton&category=Food+%26+drink&price=free&page=2',
  );
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'What are you looking for?' }),
  ).toHaveValue('dinner');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await expect(
    page.getByRole('textbox', { name: 'Location', exact: true }),
  ).toHaveValue('Edmonton');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('page')).toBeNull();
  expect(
    observed.discovery.map((query) => new URLSearchParams(query).get('page')),
  ).toEqual(['1', '2']);
  await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: 'What are you looking for?' })
    .fill('garden');
  await page
    .getByRole('button', { name: 'Find events', exact: true })
    .press('Enter');
  await expect
    .poll(() => new URL(page.url()).searchParams.get('q'))
    .toBe('garden');
  await page.goBack();
  await expect(
    page.getByRole('textbox', { name: 'What are you looking for?' }),
  ).toHaveValue('dinner');
  await page.goForward();
  await expect(
    page.getByRole('textbox', { name: 'What are you looking for?' }),
  ).toHaveValue('garden');
  await page.goBack();
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toBeVisible();
  await page.locator('.discovery-results').scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await page
    .getByRole('link', { name: 'Music in the garden', exact: true })
    .press('Enter');
  await expect(page).toHaveURL(/\/e\//);
  await expect(
    page.getByRole('heading', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('q')).toBe('dinner');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(before, 0);
  await accessibility(page, testInfo, '.discovery-page');
  await saveEvidence(page, 'discovery-scrolled-return', {
    requests: observed.discovery,
  });
  expect(observed.blocked).toEqual([]);
});

test('An aborted discovery scope cannot replace the current search results', async ({
  page,
}) => {
  let release;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  const observed = await installPublic(page, {
    directory: async (url) => {
      if (url.searchParams.get('q') === 'slow') {
        await wait;
        return publicDirectoryPage(1);
      }
      return publicDirectoryPage(
        url.searchParams.get('q') === 'current' ? 2 : 1,
      );
    },
  });
  await page.goto('/events');
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: 'What are you looking for?' })
    .fill('slow');
  await page
    .getByRole('button', { name: 'Find events', exact: true })
    .press('Enter');
  await expect
    .poll(() =>
      observed.discovery.some(
        (search) => new URLSearchParams(search).get('q') === 'slow',
      ),
    )
    .toBe(true);
  await page
    .getByRole('textbox', { name: 'What are you looking for?' })
    .fill('current');
  await page
    .getByRole('button', { name: 'Find events', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toBeVisible();
  release();
  await page.waitForTimeout(150);
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('q')).toBe('current');
});

test('Removing saved cards is immediate, later pages use the remaining exact IDs, and ends in the saved empty state', async ({
  page,
}, testInfo) => {
  const thirdId = 'a0000000-0000-4000-8000-000000000013';
  await page.addInitScript(
    ({ key, ids }) => localStorage.setItem(key, JSON.stringify(ids)),
    { key: savedKey, ids: [publicEventId, secondPublicId, thirdId] },
  );
  const cards = [
    publicDirectoryPage(1).events[0],
    publicDirectoryPage(2).events[0],
    {
      ...publicDirectoryPage(1).events[0],
      slug: thirdId,
      title: 'Neighbourhood workshop',
    },
  ];
  let release;
  const later = new Promise((resolve) => {
    release = resolve;
  });
  let queries = 0;
  const observed = await installPublic(page, {
    directory: async (url) => {
      queries++;
      if (queries === 2) await later;
      // Two cards per page, so the third saved card is on the next page.
      const ids = (url.searchParams.get('saved') ?? '').split(',');
      const matches = cards.filter((card) => ids.includes(card.slug));
      const start = url.searchParams.get('after') ? 2 : 0;
      return {
        events: matches.slice(start, start + 2),
        nextPage: start === 0 && matches.length > 2 ? 2 : null,
        nextCursor: start === 0 && matches.length > 2 ? 'second' : null,
      };
    },
  });
  await page.goto('/events?view=saved');
  await expect(
    page.getByRole('heading', { name: 'Your saved events', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Unsave Dinner with neighbours',
      exact: true,
    }),
  ).toBeVisible();
  await expect.poll(() => queries).toBe(2);
  await page
    .getByRole('button', { name: 'Unsave Dinner with neighbours', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toHaveCount(0);
  const next = new URLSearchParams(observed.discovery.at(-1));
  expect(next.get('after')).toBe('second');
  release();
  await expect(
    page.getByRole('link', { name: 'Neighbourhood workshop', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Unsave Music in the garden', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Unsave Neighbourhood workshop', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('heading', {
      name: 'A little space for future plans.',
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)),
      savedKey,
    ),
  ).toEqual([]);
  expect(new URL(page.url()).searchParams.get('view')).toBe('saved');
  await accessibility(page, testInfo, '.discovery-page');
  await saveEvidence(page, 'discovery-saved-empty', {
    requests: observed.discovery,
  });
});

test('Unsave in general discovery keeps its card and does not refetch', async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, id }) => localStorage.setItem(key, JSON.stringify([id])),
    { key: savedKey, id: publicEventId },
  );
  const observed = await installPublic(page);
  await page.goto('/events');
  await expect(
    page.getByRole('button', {
      name: 'Unsave Dinner with neighbours',
      exact: true,
    }),
  ).toBeVisible();
  const count = observed.discovery.length;
  await page
    .getByRole('button', { name: 'Unsave Dinner with neighbours', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('button', {
      name: 'Save Dinner with neighbours',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(150);
  expect(observed.discovery).toHaveLength(count);
});

for (const width of [390, 1440]) {
  test(`Real landing offers discovery and an honest contact email handoff at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const observed = await installPublic(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (value) => {
            window.__copiedEmail = value;
          },
        },
      });
    });
    await page.goto('/');
    const explore =
      width < 700
        ? page
            .locator('footer')
            .getByRole('link', { name: 'Explore events', exact: true })
        : page
            .locator('header')
            .getByRole('link', { name: 'Explore events', exact: true });
    await expect(explore).toBeVisible();
    await explore.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Explore events', exact: true }),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/events');
    await page.goto('/');
    await page
      .getByRole('link', { name: 'Talk to the team', exact: true })
      .first()
      .press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Talk to the team', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.landing-contact-page')).toBeFocused();
    expect(new URL(page.url()).pathname).toBe('/contact');
    await expect(
      page.getByText('Tell us about your event or ask about access to Irsal.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText(/The link opens your email app\./)).toHaveCount(
      0,
    );
    await expect(
      page
        .locator('.landing-contact-page')
        .getByRole('link', { name: 'team@irsal.ai', exact: true }),
    ).toHaveAttribute('href', 'mailto:team@irsal.ai');
    await page
      .getByRole('button', { name: 'Copy email', exact: true })
      .press('Enter');
    await expect(
      page.getByText('Email address copied.', { exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.__copiedEmail)).toBe(
      'team@irsal.ai',
    );
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {
        throw new DOMException('Denied', 'NotAllowedError');
      };
    });
    await page
      .getByRole('button', { name: 'Copy email', exact: true })
      .press('Enter');
    await expect(
      page.getByText(
        'Could not copy. Select team@irsal.ai to copy the address.',
        { exact: true },
      ),
    ).toBeVisible();
    await expectNoOverflow(page);
    await accessibility(page, testInfo, '.landing-contact-page');
    await saveEvidence(page, `contact-copy-failure-${width}`, {
      blocked: observed.blocked,
    });
    expect(observed.reservations).toHaveLength(0);
  });
}

test('Public form remains usable in a 200 percent zoom-equivalent viewport and reduced motion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installPublic(page);
  await openEvent(page);
  await registrationDetails(page);
  await page.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
  await submitButton(page).scrollIntoViewIfNeeded();
  await expect(submitButton(page)).toBeInViewport();
  await expectNoOverflow(page);
  const report = await checkPage(page, {
    fonts: [
      'Inter',
      'Inter Variable',
      'sans-serif',
      'Instrument Serif',
      'Georgia',
      'serif',
    ],
    fontSizes: [11, 12, 14, 16, 18, 20, 24, 28, 32, 44, 46, 48, 72, 90],
    typeRules: [
      {
        selector: '.public-event-rsvp input, .public-event-rsvp select',
        sizes: [16],
      },
    ],
    minControlSize: 24,
    exceptions: [
      {
        selector: '.public-event-honeypot input, .public-event-honeypot label',
        rules: ['content-clipping', 'form-label', 'font-size'],
        reason:
          'Noninteractive visually hidden spam trap is explicitly outside attendee flow.',
      },
    ],
  });
  await mkdir(evidenceDirectory, { recursive: true });
  await writeFile(
    `${evidenceDirectory}/public-form-rendered-policy.json`,
    JSON.stringify(report, null, 2),
  );
  expect(
    report.findings.filter(
      (finding) =>
        [
          'horizontal-overflow',
          'accessible-name',
          'form-label',
          'aria-reference',
          'text-contrast',
        ].includes(finding.rule) && finding.status !== 'unresolved',
    ),
  ).toEqual([]);
});

test('An old saved-view page link loads from the first page, and unsaving keeps the other cards without refetching', async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, ids }) => localStorage.setItem(key, JSON.stringify(ids)),
    { key: savedKey, ids: [publicEventId, secondPublicId] },
  );
  const observed = await installPublic(page, {
    directory: (url) => {
      const ids = (url.searchParams.get('saved') ?? '').split(',');
      if (url.searchParams.get('page') === '2')
        return {
          events: ids.includes(secondPublicId)
            ? publicDirectoryPage(2).events
            : [],
          nextPage: null,
        };
      return {
        events: ids.includes(publicEventId)
          ? publicDirectoryPage(1).events
          : [],
        nextPage: 2,
        nextCursor: 'second',
      };
    },
  });
  await page.goto('/events?view=saved&page=2');
  await expect(
    page.getByRole('button', {
      name: 'Unsave Music in the garden',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('page')).toBeNull();
  const reads = observed.discovery.length;
  await page
    .getByRole('button', { name: 'Unsave Music in the garden', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('link', { name: 'Music in the garden', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Dinner with neighbours', exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('view')).toBe('saved');
  await page.waitForTimeout(150);
  expect(observed.discovery).toHaveLength(reads);
  expect(
    observed.discovery.map((query) => new URLSearchParams(query).get('page')),
  ).toEqual(['1', '2']);
  expect(new URLSearchParams(observed.discovery[0]).get('saved')).toBe(
    publicEventId + ',' + secondPublicId,
  );
});
