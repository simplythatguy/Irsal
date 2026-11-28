import { test, expect } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import { installPublicRoutes } from './public-route-fixture.mjs';

const evidence = 'work/rsvp-audit/public';
test.setTimeout(60_000);
async function details(
  page,
  quantity = '1',
  name = 'Avery',
  email = 'avery@example.test',
) {
  await page
    .locator('.ep-actions')
    .getByRole('button', { name: /^(Register|Join waitlist)$/ })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Register', exact: true });
  await expect(sheet).toBeVisible();
  for (let n = 1; n < Number(quantity); n++)
    await sheet.getByRole('button', { name: 'Add a ticket', exact: true }).click();
  await sheet.getByRole('textbox', { name: 'Your name', exact: true }).fill(name);
  await sheet
    .getByRole('textbox', { name: 'Email address', exact: true })
    .fill(email);
  await sheet.getByRole('checkbox', { name: 'Vegetarian', exact: true }).check();
}

const submit = (page) =>
  page
    .getByRole('dialog', { name: 'Register', exact: true })
    .getByRole('button', { name: 'Register', exact: true });

test('Public invitation reserves through actual routes, reloads, edits, downloads calendar and cancels persisted tickets', async ({
  page,
}) => {
  const fixture = await installPublicRoutes(page);
  try {
    await page.goto('/e/' + fixture.event.publicSlug);
    await expect(
      page.getByRole('heading', {
        name: 'Dinner with neighbours',
        exact: true,
      }),
    ).toBeVisible();
    await details(page, '2');
    await submit(page).click();
    await expect(
      page.getByRole('heading', { name: 'You’re in.', exact: true }),
    ).toBeFocused();
    await expect(page.locator('.ep-status')).toHaveText('You’re going');
    await expect(page).toHaveURL(/#order=[a-f0-9]{64}$/);
    const privateUrl = page.url();
    let persisted = await fixture.api({ operation: 'inspect' });
    expect(persisted.registered).toBe(2);
    expect(persisted.guests).toHaveLength(1);
    expect(persisted.guests[0]).toMatchObject({
      name: 'Avery',
      party_size: 2,
      status: 'going',
    });
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Your tickets are ready.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Ticket options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit attendee details' }).click();
    await page
      .getByRole('textbox', { name: 'Attendee name', exact: true })
      .first()
      .fill('Avery Updated');
    await page.getByRole('button', { name: 'Save attendee details' }).click();
    await expect(page.getByText('Attendee details saved.')).toBeVisible();
    await page.reload();
    await expect(
      page.getByText('Avery Updated · General admission', { exact: true }),
    ).toBeVisible();
    const calendar = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Add to calendar' }).click();
    const download = await calendar;
    const bytes = await readFile(await download.path(), 'utf8');
    expect(bytes).toContain('DTSTART:20361025T000000Z');
    expect(bytes).toContain('DTEND:20361025T030000Z');
    expect(bytes).toContain('SUMMARY:Dinner with neighbours');
    expect(bytes.replace(/\r\n /g, '')).toContain(
      'URL:' + new URL(page.url()).origin + '/e/' + fixture.event.publicSlug,
    );
    await fixture.api({ operation: 'alias', slug: 'dinner-new-link' });
    await page.goto(
      privateUrl.replace(fixture.event.publicSlug, 'dinner-new-link'),
    );
    await expect(
      page.getByRole('heading', { name: 'Your tickets are ready.' }),
    ).toBeVisible();
    await mkdir(evidence, { recursive: true });
    await page.screenshot({
      path: evidence + '/persisted-confirmation.png',
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Ticket options', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Cancel order', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Cancel all tickets', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Order cancelled', exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.locator('.ep-actions').getByRole('button', { name: 'Register', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.ep-status')).not.toHaveText('You’re going');
    persisted = await fixture.api({ operation: 'inspect' });
    expect(persisted.registered).toBe(0);
    expect(persisted.guests[0].status).toBe('cancelled');
    expect(fixture.blocked).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test('Actual public routes enforce required answers, capacity waitlist, alias continuity and closed registration', async ({
  page,
}) => {
  const fixture = await installPublicRoutes(page);
  try {
    const path = '/api/events/public/' + fixture.event.publicSlug;
    const input = {
      requestId: crypto.randomUUID(),
      manageToken: 'a'.repeat(64),
      name: 'First',
      email: 'first@example.test',
      website: '',
      items: [
        {
          ticketId: fixture.event.ticketId,
          quantity: 2,
          answers: {},
          attendees: [],
        },
      ],
    };
    const invalid = await fixture.api({
      path: path + '/orders',
      method: 'POST',
      body: JSON.stringify(input),
    });
    expect(invalid.status).toBe(400);
    expect((await fixture.api({ operation: 'inspect' })).guests).toHaveLength(
      0,
    );
    input.items[0].answers[fixture.event.questionId] = ['Vegetarian'];
    expect(
      (
        await fixture.api({
          path: path + '/orders',
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).status,
    ).toBe(201);
    await page.goto('/e/' + fixture.event.publicSlug);
    await details(page, '1', 'Waitlisted', 'waitlist@example.test');
    await submit(page).click();
    await expect(
      page.getByRole('heading', { name: 'You’re on the waitlist', exact: true }),
    ).toBeVisible();
    expect(await fixture.api({ operation: 'inspect' })).toMatchObject({
      registered: 2,
      waitlisted: 1,
    });
    await fixture.api({ operation: 'alias', slug: 'dinner-current-link' });
    for (const slug of [
      fixture.event.slug,
      fixture.event.publicSlug,
      'dinner-current-link',
    ]) {
      const response = await fixture.api({
        path: '/api/events/public/' + slug,
      });
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body).canonicalSlug).toBe(
        'dinner-current-link',
      );
    }
    await fixture.api({ operation: 'close' });
    await page.goto('/e/dinner-current-link');
    await expect(page.locator('.ep-status')).toHaveText('Registration closed');
    await expect(page.locator('.ep-actions .ep-primary')).toHaveCount(0);
    const closed = await fixture.api({
      path: '/api/events/public/dinner-current-link/orders',
      method: 'POST',
      body: JSON.stringify({
        ...input,
        requestId: crypto.randomUUID(),
        manageToken: 'b'.repeat(64),
        email: 'closed@example.test',
      }),
    });
    expect(closed.status).toBe(409);
    const replay = await fixture.api({
      path: path + '/orders',
      method: 'POST',
      body: JSON.stringify(input),
    });
    expect(replay.status).toBe(201);
    expect((await fixture.api({ operation: 'inspect' })).guests).toHaveLength(
      2,
    );
    expect(fixture.blocked).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test('A lost reservation acknowledgement reloads and replays the identical request without reserving twice', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await installPublicRoutes(page, {
    loseFirstReservation: true,
  });
  try {
    await page.goto('/e/' + fixture.event.publicSlug);
    await details(page);
    await submit(page).click();
    await expect(
      page.getByRole('button', { name: 'Retry my order', exact: true }),
    ).toBeEnabled();
    expect(await fixture.api({ operation: 'inspect' })).toMatchObject({
      registered: 1,
    });
    await page.reload();
    await expect(
      page.getByRole('textbox', { name: 'Your name', exact: true }),
    ).toHaveValue('Avery');
    await page
      .getByRole('button', { name: 'Retry my order', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'You’re in.', exact: true }),
    ).toBeFocused();
    const writes = fixture.calls.filter(
      (call) => call.method === 'POST' && call.path.endsWith('/orders'),
    );
    expect(writes).toHaveLength(2);
    expect(writes[1].body).toBe(writes[0].body);
    const persisted = await fixture.api({ operation: 'inspect' });
    expect(persisted.registered).toBe(1);
    expect(persisted.guests).toHaveLength(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(fixture.blocked).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test('Original RSVP confirmation links reload and cancel through the actual legacy management route', async ({
  page,
}) => {
  const fixture = await installPublicRoutes(page);
  try {
    const manageToken = 'd'.repeat(64);
    const accepted = await fixture.api({
      path: '/api/events/public/' + fixture.event.slug,
      method: 'POST',
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        manageToken,
        name: 'Legacy guest',
        email: 'legacy@example.test',
        partySize: 1,
        website: '',
        ticketId: fixture.event.ticketId,
        answers: { [fixture.event.questionId]: ['Vegetarian'] },
      }),
    });
    expect(accepted.status).toBe(201);
    await page.goto(
      '/e/' + fixture.event.publicSlug + '#confirmation=' + manageToken,
    );
    await expect(
      page.getByRole('heading', { name: 'You’re on the list.' }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'You’re on the list.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Ticket options', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Cancel registration', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Cancel my RSVP', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'RSVP cancelled', exact: true }),
    ).toBeVisible();
    expect(await fixture.api({ operation: 'inspect' })).toMatchObject({
      registered: 0,
    });
    expect(fixture.blocked).toEqual([]);
  } finally {
    await fixture.close();
  }
});
