import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// Owner catches that keep coming back: nested corners that are not concentric, controls that
// overhang their container, and a sticky poster that moves on scroll.
const shots = process.env.IRSAL_ROUND_SHOTS;

/** For each selected or child element, its radius against the container's radius minus its inset. */
const nesting = (container, selector) =>
  container.evaluate((element, selector) => {
    const radius = (el) => {
      const box = el.getBoundingClientRect();
      const raw = getComputedStyle(el).borderTopLeftRadius;
      const r = raw.endsWith('%') ? (parseFloat(raw) / 100) * Math.min(box.width, box.height) : parseFloat(raw);
      return Math.min(r, box.width / 2, box.height / 2);
    };
    const outer = element.getBoundingClientRect();
    return [...element.querySelectorAll(selector)].map((child) => {
      const inner = child.getBoundingClientRect();
      const insets = [inner.top - outer.top, outer.bottom - inner.bottom];
      return {
        name: child.getAttribute('aria-label') ?? child.textContent.trim().slice(0, 24),
        outer: radius(element),
        inner: radius(child),
        insets,
        inside: inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5 && inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5,
      };
    });
  }, selector);

function expectConcentric(rows) {
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.inside, `${row.name} stays inside its container`).toBe(true);
    expect(Math.abs(row.insets[0] - row.insets[1]), `${row.name}: even inset ${row.insets}`).toBeLessThanOrEqual(1);
    expect(Math.abs(row.inner - (row.outer - row.insets[0])), `${row.name}: ${row.inner} vs ${row.outer} - ${row.insets[0]}`).toBeLessThanOrEqual(1);
  }
}

for (const width of [1440, 390])
  test(`segmented controls nest their selected segment at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await installStudio(page);
    const selected = ':scope > :is([aria-pressed="true"], [aria-current="page"], [aria-selected="true"], [data-active])';
    for (const hash of ['#inbox?view=activity', '#settings', '#event/' + eventId + '/plan', '#event/' + eventId + '/guests']) {
      await screen(page, hash);
      const controls = page.locator('main :is(.ds-segmented, .studio-segmented, [data-slot="tabs-list"][data-variant="default"])');
      await expect(controls.first(), hash).toBeVisible();
      for (const control of await controls.all()) if (await control.isVisible()) expectConcentric(await nesting(control, selected));
    }
    await screen(page, '#analytics/posts?event=' + eventId + '&post=00000000-0000-4000-8000-000000000003');
    const views = page.getByRole('dialog').getByRole('group', { name: 'Post views' });
    await expect(views).toBeVisible();
    if (shots)
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme });
        await views.screenshot({ path: `${shots}/post-views-${width}-${scheme}.png` });
      }
    expectConcentric(await nesting(views, selected));
    await views.getByRole('button', { name: 'Comments', exact: true }).click();
    expectConcentric(await nesting(views, selected));
  });

for (const width of [1440, 390])
  test(`the Filter events close button sits inside the field at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await installStudio(page);
    await screen(page, '#events');
    await page.getByRole('button', { name: /^Filter events/ }).first().click();
    // The fixture has several organizations, so the name filter ends the organization menu.
    await page.getByRole('menuitem', { name: 'Filter by name' }).click();
    await page.getByRole('textbox', { name: 'Filter events' }).fill('a');
    const field = page.locator('.studio-home-search');
    const geometry = await field.evaluate((element) => {
      const input = element.querySelector('input').getBoundingClientRect();
      const close = element.querySelector('button').getBoundingClientRect();
      const icon = element.querySelector(':scope > svg').getBoundingClientRect();
      const glyph = element.querySelector('button svg').getBoundingClientRect();
      const radius = (el) => parseFloat(getComputedStyle(el).borderTopLeftRadius);
      return {
        insets: [close.top - input.top, input.right - close.right, input.bottom - close.bottom],
        radii: [radius(element.querySelector('input')), radius(element.querySelector('button'))],
        glyphInsets: [icon.left - input.left, input.right - glyph.right],
      };
    });
    const [top, right, bottom] = geometry.insets;
    expect(Math.min(top, right, bottom), 'inside the field').toBeGreaterThanOrEqual(0);
    expect(Math.max(top, right, bottom) - Math.min(top, right, bottom), 'even inset').toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.radii[1] - (geometry.radii[0] - top)), 'concentric corner').toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.glyphInsets[0] - geometry.glyphInsets[1]), 'icons share an inset').toBeLessThanOrEqual(1.5);
  });

test('the event poster keeps its top while the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await installStudio(page);
  await screen(page, '#event/' + eventId);
  const poster = page.locator('.ep-poster').first();
  await expect(poster).toBeVisible();
  const scrollBy = (y) =>
    poster.evaluate((element, y) => {
      let node = element.parentElement;
      while (node && !/(auto|scroll)/.test(getComputedStyle(node).overflowY)) node = node.parentElement;
      node.scrollTop = y;
      return node.scrollHeight - node.clientHeight;
    }, y);
  const rest = (await poster.boundingBox()).y;
  expect(await scrollBy(0), 'the page has room to scroll').toBeGreaterThan(40);
  // The old sticky offset slid the poster up 24px before it held.
  for (const y of [8, 16, 24, 32]) {
    await scrollBy(y);
    expect(Math.abs((await poster.boundingBox()).y - rest), `still at ${y}px`).toBeLessThanOrEqual(0.5);
  }
});

for (const width of [1440, 390])
  test(`an empty guest list leads with Invite and spaces its actions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await installStudio(page);
    await page.evaluate(() => {
      const prior = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        return /^\/api\/events\/[^/]+\/guests$/.test(url.pathname)
          ? Promise.resolve(
              Response.json({
                guests: [],
                summary: { going: 0, waitlist: 0, cancelled: 0, checkedIn: 0, total: 0 },
                limit: 100,
                truncated: false,
                nextCursor: null,
              }),
            )
          : prior(input, init);
      };
    });
    await screen(page, '#event/' + eventId + '/guests');
    const empty = page.locator('.event-product-empty').filter({ hasText: 'No guests yet' });
    await expect(empty).toBeVisible();
    const title = await empty.getByRole('heading').boundingBox();
    const invite = empty.getByRole('button', { name: 'Invite guests' });
    const importCsv = empty.getByRole('button', { name: 'Import CSV' });
    const lead = await invite.boundingBox();
    expect(lead.y - (title.y + title.height), 'a real gap under the title').toBeGreaterThanOrEqual(12);
    expect((await importCsv.boundingBox()).x, 'Import CSV follows Invite').toBeGreaterThan(lead.x);
    expect(await importCsv.getAttribute('data-variant'), 'Import CSV stays quiet').toBe('ghost');
    await invite.click();
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/invite'));
  });
