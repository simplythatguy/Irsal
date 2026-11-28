import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { moments, openHost } from './host-page-fixture.mjs';

const shots = 'work/h5/shots';
const main = (page) => page.locator('.ep-actions .ep-primary');
const status = (page) => page.locator('.ep-status');
// Live, event-day and settled pages show large counts; their full phrase is the announced output.
const counts = (page) => page.locator('.ep-stats output').first();
const statusOrCounts = (page) => page.locator('.ep-status, .ep-stats').first();

const stage = (page) => page.locator('.ep-stage');
const stageRows = (page) => stage(page).locator('.ep-stage-rows > li');
const row = (page, name) => stage(page).getByRole('button', { name });

test('Draft lists what is ready to publish and opens each tool; Publish opens the native review', async ({ page }) => {
  const host = await openHost(page, 'draft');
  await expect(status(page)).toHaveText('Draft · not public');
  await expect(main(page)).toHaveText('Publish');
  await main(page).click();
  await expect(stage(page).getByRole('heading', { name: 'Ready to publish · 3 of 4' })).toBeVisible();
  await expect(stageRows(page)).toHaveText([
    /^Tickets\s*Free · 150 spots$/,
    /^Questions\s*Name and email$/,
    /^Exact spot for directions\s*Add spot$/,
    /^Event page\s*Unlisted · .+\/e\/welcome-back$/,
  ]);
  await expect(stage(page).locator('[data-tone="ready"]')).toHaveCount(3);
  await expect(stage(page).locator('[data-tone="attention"]')).toHaveCount(1);
  await row(page, /Exact spot for directions/).click();
  await row(page, /Tickets/).click();
  await expect(page.locator('.ep-actions .ep-host-secondary')).toHaveText(['Invite']);
  await page.locator('.ep-actions').getByRole('button', { name: 'Invite', exact: true }).click();
  await stage(page).getByRole('button', { name: 'Manage', exact: true }).click();
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Message', exact: true }).click();
  await page.getByRole('button', { name: 'Open poster' }).click();
  expect(await host.calls()).toEqual([
    'publish', ['open', 'event.details'], ['open', 'guests.tickets'], ['open', 'invite'], ['open', 'manage'], ['open', 'message'], ['open', 'canvas'],
  ]);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openHost(page, 'draft', { spot: true });
  await expect(stage(page).locator('[data-tone="ready"]')).toHaveCount(4);
  await expect(stage(page).locator('[data-tone="attention"]')).toHaveCount(0);
  expect(host.blocked).toEqual([]);
});

test('Live shows real counts, this week rows and completes the next Plan task in place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const host = await openHost(page, 'live');
  await expect(counts(page)).toHaveText('42 going · 108 spots left · 3 posts live');
  await expect(main(page)).toHaveText('Share');
  await main(page).click();
  expect(await host.calls()).toEqual([['open', 'share']]);
  await expect(stage(page).getByRole('heading', { name: 'This week' })).toBeVisible();
  await expect(stageRows(page)).toHaveText([
    /^Message to 42 guests\s*\w{3} \d{1,2}:\d{2} [AP]M$/,
    /^Brief the door team\s*Get ready$/,
  ]);
  // What posts brought is a result, not this week's work: it reads under the counts.
  await expect(page.locator('.ep-attribution')).toHaveText(/^Your Instagram and X posts brought\s*24\u00a0guests$/);
  await expect(page.locator('.ep-attribution strong'), 'the count never breaks from its noun').toHaveText('24\u00a0guests');
  await page.getByRole('button', { name: 'Complete Brief the door team' }).click();
  await expect(page.locator('.ep-next-due')).toHaveText('4 of 9 done');
  await expect.poll(() => host.writes.length).toBe(1);
  expect(host.writes[0].revision).toBe(7);
  expect(host.writes[0].plan.tasks.find((task) => task.title === 'Brief the door team').done).toBe(true);
  await expect(page.getByRole('button', { name: 'Complete Print the run of show' })).toBeVisible({ timeout: 5000 });
  await page.locator('.ep-attribution').click();
  await expect(page.locator('.ep-actions .ep-host-secondary')).toHaveText(['Invite', 'Message']);
  expect((await host.calls()).slice(1)).toEqual([['open', 'monitoring.posts']]);
  expect(host.blocked).toEqual([]);
});

test('A stall nudge appears only when registrations have stopped and offers a discount for paid events', async ({ page }) => {
  let host = await openHost(page, 'live', { stalled: true });
  const nudge = row(page, /Registrations slowed since/);
  await expect(nudge).toContainText('Share again');
  await nudge.click();
  expect(await host.calls()).toEqual([['open', 'share']]);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  host = await openHost(page, 'live', { stalled: true, paid: true });
  await expect(nudge).toContainText('Offer a discount');
  await nudge.click();
  expect(await host.calls()).toEqual([['open', 'manage.discounts']]);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await openHost(page, 'live', { paid: true });
  await expect(stage(page).getByRole('heading', { name: 'This week' })).toBeVisible();
  await expect(row(page, /Registrations slowed/)).toHaveCount(0);
});

test('View as guest shows only the reviewed snapshot', async ({ page }) => {
  const host = await openHost(page, 'live');
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'View as guest', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome Back Night', level: 1 })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Event name' })).toHaveCount(0);
  await expect(main(page)).toHaveText('Register');
  await expect(main(page)).toBeEnabled();
  await expect(main(page)).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: /host view/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Invite', exact: true })).toHaveCount(0);
  await expect(stage(page)).toHaveCount(0);
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Find my ticket', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'View as guest', exact: true })).toHaveCount(0);
  expect(host.blocked).toEqual([]);
});

test('View as guest keeps the phone poster at the host page size and place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHost(page, 'live');
  const poster = page.locator('.ep-poster img');
  await poster.evaluate((image) => image.decode());
  const host = await poster.evaluate((image) => image.getBoundingClientRect().toJSON());
  // Phones carry this More in the Studio header, which the harness does not render.
  await page.setViewportSize({ width: 1440, height: 844 });
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'View as guest', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(main(page)).toHaveText('Register');
  await poster.evaluate((image) => image.decode());
  const guest = await poster.evaluate((image) => image.getBoundingClientRect().toJSON());
  expect(host.width, 'the phone poster gives up width for the first screen').toBeLessThan(350);
  for (const edge of ['x', 'y', 'width', 'height']) expect(guest[edge], 'guest view poster ' + edge).toBeCloseTo(host[edge], 0);
});

test('Event day leads with check-ins, Message everyone, the run of show and walk-ins', async ({ page }) => {
  const host = await openHost(page, 'event-day');
  await expect(counts(page)).toHaveText('28 of 42 checked in');
  await expect(page.locator('.ep-stats .ds-track > span')).toHaveAttribute('style', /--ds-track-ratio: 0\.66/);
  await main(page).click();
  await expect(page.locator('.ep-actions .ep-host-secondary')).toHaveText(['Message everyone']);
  await page.locator('.ep-actions').getByRole('button', { name: 'Message everyone' }).click();
  await expect(stage(page).getByRole('heading', { name: 'Run of show' })).toBeVisible();
  await expect(stageRows(page)).toHaveText([
    /^Now · Doors open\s*12:00 AM$/,
    /^Walk-in guest\s*Add guest$/,
    /^Message to 42 guests\s*.+$/,
  ]);
  await row(page, /Now · Doors open/).click();
  await row(page, /Walk-in guest/).click();
  expect(await host.calls()).toEqual([
    ['open', 'guests.check-in'], ['open', 'message'], ['open', 'plan.run-of-show'], ['open', 'guests.list'],
  ]);
});

test('After shows the recap, where guests came from, the report, Thank guests and Run it again', async ({ page }) => {
  const host = await openHost(page, 'settled');
  await expect(counts(page)).toHaveText('38 came, of 42 going');
  await expect(page.locator('.ep-recap-line')).toHaveText('of 42 going · 90%');
  await expect(main(page)).toHaveText('Run it again');
  await main(page).click();
  await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Reopen', exact: true }).click();
  await expect(stage(page).getByRole('heading', { name: 'Where they came from' })).toBeVisible();
  await expect(stage(page).getByRole('heading', { name: 'Wrap up' })).toBeVisible();
  await expect(stageRows(page)).toHaveText([
    /^Instagram · @northgatesu\s*17 guests$/,
    /^LinkedIn · Northgate SU\s*9 guests$/,
    /^Report\s*$/,
    /^Write what worked\s*Notes$/,
  ]);
  await row(page, /Report/).click();
  await page.locator('.ep-actions').getByRole('button', { name: 'Thank guests' }).click();
  expect(await host.calls()).toEqual(['copy', 'reopen', ['open', 'guests.reports'], ['open', 'message']]);
});

for (const width of [1440, 390])
  for (const scheme of ['light', 'dark'])
    test(`Host states render at ${width}px in ${scheme}`, async ({ page }) => {
      await mkdir(shots, { recursive: true });
      // Tall enough that each shot holds the whole stage panel.
      await page.setViewportSize({ width, height: width > 640 ? 1000 : 1700 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      for (const moment of Object.keys(moments)) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await openHost(page, moment, { dark: scheme === 'dark' });
        await expect(statusOrCounts(page)).not.toHaveText('');
        await page.locator('.ep-poster img').evaluate((image) => image.decode());
        await page.screenshot({ path: `${shots}/stage-${moment}-${width}-${scheme}.png` });
        if (moment !== 'live') continue;
        // Phones carry this More in the Studio header, which the harness does not render.
        if (width <= 640) await page.setViewportSize({ width: 1440, height: 1000 });
        await page.locator('.ep-actions').getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('menuitem', { name: 'View as guest', exact: true }).click();
        if (width <= 640) await page.setViewportSize({ width, height: 1700 });
        await expect(main(page)).toHaveText('Register');
        await page.locator('.ep-poster img').evaluate((image) => image.decode());
        await page.screenshot({ path: `${shots}/guest-${moment}-${width}-${scheme}.png` });
      }
    });
