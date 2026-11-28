import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';
import { prepareShareMedia } from './studio-share-fixture.mjs';

// The Share review is one focused task: one centred column with one left edge, the post as one
// card, and one action row whose only button is Share. Every API call is served by the in-memory
// fixtures.
const X = 'Select X (Twitter) account Northstar · x';
const INSTAGRAM = 'Select Instagram account Northstar · Edmonton';

async function openReview(page, { width, height, accounts = [X] }) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await page.addStyleTag({ content: '#studio-fixture-label{display:none!important}' });
  await prepareShareMedia(page);
  await screen(page, '#publish/' + eventId);
  for (const name of accounts) await page.getByRole('button', { name, exact: true, includeHidden: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const review = page.locator('.share-current-review');
  const types = page.getByRole('region', { name: 'Post types' });
  await expect(review.or(types)).toBeVisible();
  if (await types.isVisible()) await types.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(review).toBeVisible();
  await expect(review.getByRole('textbox', { name: /caption$/ })).not.toHaveValue('');
  await page.mouse.move(0, height - 1);
  return review;
}

const rect = (page, selector) =>
  page.locator(selector).first().evaluate((element) => {
    const r = element.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, centre: r.top + r.height / 2 };
  });

// Space from the top bar to the title row, and from the step's last row to the composer's field.
async function margins(page, last) {
  const [scroll, head, end, field] = await Promise.all([
    rect(page, '.studio-share-sheet > .zen-page-scroll'),
    rect(page, '.share-review-toolbar'),
    rect(page, last),
    rect(page, '.studio-composer-row .image-chat-composer'),
  ]);
  return { above: head.top - scroll.top, below: field.top - end.bottom };
}

for (const height of [900, 800])
  test(`the review and its receipt sit centred between the top bar and the composer at 1440x${height}`, async ({ page }) => {
    await openReview(page, { width: 1440, height });
    const review = await margins(page, '.share-review-actions');
    expect(review.above, 'the composition does not hug the top bar').toBeGreaterThan(40);
    expect(Math.abs(review.above - review.below), `above ${review.above} vs below ${review.below}`).toBeLessThanOrEqual(3);
    await page.getByRole('button', { name: 'Share this post' }).click();
    await expect(page.locator('.share-result-actions')).toBeVisible();
    const receipt = await margins(page, '.share-result-actions');
    const scrolls = await page.locator('.studio-share-sheet > .zen-page-scroll').evaluate((s) => s.scrollHeight > s.clientHeight + 1);
    if (scrolls) expect(receipt.above, 'a receipt taller than the window starts at the top').toBeLessThanOrEqual(41);
    else expect(Math.abs(receipt.above - receipt.below), `receipt above ${receipt.above} vs below ${receipt.below}`).toBeLessThanOrEqual(3);
  });

test('a short window keeps the title at the top and scrolls', async ({ page }) => {
  await openReview(page, { width: 1440, height: 560 });
  const { above } = await margins(page, '.share-review-actions');
  expect(above).toBeLessThanOrEqual(41);
});

for (const [width, height] of [[1440, 900], [390, 844]])
  for (const accounts of [[X], [X, INSTAGRAM]])
    test(`every row starts on one left edge and the post is one card (${accounts.length} account${accounts.length > 1 ? 's' : ''}, ${width}px)`, async ({ page }) => {
      await openReview(page, { width, height, accounts });
      const [title, avatar, card, field, poster, rewrite, count, skip, schedule, publish] = await Promise.all(
        ['.share-review-toolbar .ds-screen-title', '.share-review-head .share-account-avatar', '.share-review-card', '.share-caption-field textarea', '.share-review-poster', '.share-caption-tools [data-slot=button]', '.share-caption-tools > span', '.share-skip', '.share-schedule', '.share-publish'].map((s) => rect(page, s)),
      );
      const inner = await page.locator('.share-review-card').evaluate((c) => {
        const style = getComputedStyle(c);
        const r = c.getBoundingClientRect();
        return { left: r.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft), right: r.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight) };
      });
      for (const [name, box] of [['the account', avatar], ['the card', card], ['Skip', skip]])
        expect(Math.abs(box.left - title.left), `${name} starts on the title's edge`).toBeLessThanOrEqual(1);
      for (const [name, box] of [['the caption', field], ['the poster', poster], ['Rewrite', rewrite]])
        expect(Math.abs(box.left - inner.left), `${name} starts on the card's inner edge`).toBeLessThanOrEqual(1);
      expect(Math.abs(count.right - inner.right), "the count ends on the card's inner edge").toBeLessThanOrEqual(1);
      expect(Math.abs(publish.right - card.right), 'Share ends on the card edge').toBeLessThanOrEqual(1);
      expect(poster.top, 'the poster follows the caption, as the post will appear').toBeGreaterThan(field.bottom);
      expect(rewrite.top, "the caption's tools are the card's footer").toBeGreaterThan(poster.bottom);
      expect(card.bottom).toBeGreaterThan(rewrite.bottom);
      // The fixture's poster is a 9:16 story, the narrowest format; a feed poster is wider.
      expect(poster.width, 'the poster is large enough to read').toBeGreaterThanOrEqual(180);
      for (const [name, box] of [['Skip', skip], ['Schedule', schedule], ['Share', publish]]) {
        expect(Math.round(box.bottom - box.top), `${name} is 48px tall`).toBe(48);
        expect(Math.abs(box.centre - publish.centre), `${name} on one baseline`).toBeLessThanOrEqual(1);
      }
      expect(publish.width, 'Share takes the rest of the row').toBeGreaterThan(card.width / 2);
      if (accounts.length > 1) {
        const [pager, last] = await Promise.all([rect(page, '.share-review-sequence'), rect(page, '.share-review-sequence [aria-label="Next draft"] svg path')]);
        expect(Math.abs(pager.centre - avatar.centre), 'the pager ends the account row').toBeLessThanOrEqual(1);
        expect(Math.abs(last.right - card.right), "the pager's last arrow ends on the column's edge").toBeLessThanOrEqual(1);
        await expect(page.locator('.share-review-sequence > span')).toHaveText('1 of 2');
        // Paging shows exactly one post, and it belongs to the account the row names.
        for (const [direction, position] of [['Next draft', '2 of 2'], ['Previous draft', '1 of 2']]) {
          await page.getByRole('button', { name: direction }).click();
          await expect(page.locator('.share-review-sequence > span')).toHaveText(position);
          await expect(page.locator('.share-review-card')).toHaveCount(1);
          const name = await page.locator('.share-review-name').textContent();
          await expect(page.locator('.share-review-card').getByRole('textbox')).toHaveAttribute('aria-label', new RegExp(`^${name} `));
        }
      }
    });

for (const width of [1440, 390])
  test(`only Share is drawn as a button at ${width}px`, async ({ page }) => {
    await openReview(page, { width, height: width > 640 ? 900 : 844 });
    // On a phone the actions are the sheet's footer, outside the post itself.
    const review = page.locator('.studio-share-sheet');
    const chrome = () =>
      review.locator('button:visible').evaluateAll((buttons) =>
        buttons
          .filter((button) => {
            const style = getComputedStyle(button);
            const transparent = (colour) => colour === 'transparent' || /rgba\(.*,\s*0\)$/.test(colour);
            return (parseFloat(style.borderTopWidth) > 0 && !transparent(style.borderTopColor)) || !transparent(style.backgroundColor);
          })
          .map((button) => button.getAttribute('aria-label') || button.textContent.trim()),
      );
    // The account mark is an identity, not an action; it keeps its own disc. The poster's own
    // actions sit on the artwork, on a scrim so they read on any poster, and are checked below.
    const onPoster = ['Replace poster', 'Download poster'];
    expect((await chrome()).filter((name) => !name.includes('account') && !onPoster.includes(name))).toEqual(['Share this post']);
    for (const name of ['Remove this account and post type', 'Schedule this post', 'Rewrite caption', 'Copy caption']) {
      await review.getByRole('button', { name }).hover();
      expect(await chrome(), `${name} stays quiet on hover`).not.toContain(name);
    }
    for (const name of ['Remove this account and post type', 'Schedule this post'])
      expect((await review.getByRole('button', { name }).boundingBox()).height).toBeGreaterThanOrEqual(44);
    const poster = await review.locator('.share-review-poster').boundingBox();
    const corner = await review.locator('.share-poster-actions').boundingBox();
    expect(corner.y - poster.y, "the poster's actions sit on its top edge").toBeLessThanOrEqual(4);
    expect(poster.x + poster.width - (corner.x + corner.width), "the poster's actions end on its right edge").toBeLessThanOrEqual(4);
    for (const name of onPoster) {
      const button = review.getByRole('button', { name });
      const box = await button.boundingBox();
      expect(box.width, `${name} keeps a 44px target`).toBeGreaterThanOrEqual(44);
      expect(await button.evaluate((b) => getComputedStyle(b, '::before').width), `${name} is drawn as a 32px circle`).toBe('32px');
      expect(box.x, `${name} sits in the poster's corner`).toBeGreaterThanOrEqual(corner.x);
    }
  });

test('on a phone Skip, Schedule and Share are one row on the column, and nothing covers the caption', async ({ page }) => {
  await openReview(page, { width: 390, height: 844 });
  const [card, tools, publish, skip, schedule] = await Promise.all(
    ['.share-review-card', '.share-caption-tools', '.share-publish', '.share-skip', '.share-schedule'].map((s) => rect(page, s)),
  );
  expect(Math.abs(skip.left - card.left), 'Skip starts on the card edge').toBeLessThanOrEqual(1);
  expect(Math.abs(publish.right - card.right), 'Share ends on the card edge').toBeLessThanOrEqual(1);
  expect(Math.abs(skip.top - schedule.top), 'one row').toBeLessThanOrEqual(1);
  expect(Math.abs(schedule.top - publish.top), 'one row').toBeLessThanOrEqual(1);
  expect(schedule.left).toBeGreaterThan(skip.right);
  expect(publish.left).toBeGreaterThan(schedule.right);
  expect(publish.top, 'the caption tools clear the actions').toBeGreaterThanOrEqual(tools.bottom + 8);
  const covered = await page.evaluate(() => {
    const field = document.querySelector('.share-caption-field textarea').getBoundingClientRect();
    const hit = document.elementFromPoint(field.left + field.width / 2, field.bottom - 2);
    return !hit?.closest('.share-caption-field');
  });
  expect(covered, "the field's bottom edge is not under the actions").toBe(false);
});

// The pinned row reserves its own space: the post scrolls in the area above it, so no control of
// the review is ever underneath it, and each one scrolls fully into view above it.
for (const [width, height] of [[390, 844], [320, 568]])
  for (const theme of ['light', 'dark'])
    for (const accounts of [[X], [X, INSTAGRAM]])
      test(`no control of the review sits under the pinned actions (${accounts.length} account${accounts.length > 1 ? 's' : ''}, ${width}x${height}, ${theme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        const review = await openReview(page, { width, height, accounts });
        if (accounts.includes(INSTAGRAM)) await expect(review.locator('summary', { hasText: 'Post options' })).toBeAttached();
        const overlaps = () =>
          page.evaluate(() => {
            const row = document.querySelector('.share-review-actions').getBoundingClientRect();
            const controls = [...document.querySelectorAll('.share-current-review :is(button, summary, a[href], input, textarea, select, [tabindex="0"])')].filter(
              (control) => !control.closest('.share-review-actions') && control.checkVisibility(),
            );
            const scroll = document.querySelector('.studio-share-sheet > .zen-page-scroll').getBoundingClientRect();
            return controls.flatMap((control) => {
              // What can be seen of a control is its box cut by Share's scroll area and the window.
              const box = control.getBoundingClientRect();
              const top = Math.max(box.top, scroll.top, 0);
              const bottom = Math.min(box.bottom, scroll.bottom, innerHeight);
              const left = Math.max(box.left, scroll.left, 0);
              const right = Math.min(box.right, scroll.right, innerWidth);
              const seen = bottom > top && right > left;
              const under = seen && top < row.bottom && bottom > row.top && left < row.right && right > row.left;
              return under ? [control.getAttribute('aria-label') || control.textContent.trim() || control.tagName] : [];
            });
          });
        expect(await overlaps(), 'at rest').toEqual([]);
        await page.locator('.studio-share-sheet > .zen-page-scroll').evaluate((scroll) => (scroll.scrollTop = scroll.scrollHeight));
        expect(await overlaps(), 'scrolled to the end').toEqual([]);
        const unreachable = await page.evaluate(() => {
          const row = document.querySelector('.share-review-actions').getBoundingClientRect();
          const scroll = document.querySelector('.studio-share-sheet > .zen-page-scroll').getBoundingClientRect();
          return [...document.querySelectorAll('.share-current-review :is(button, summary, a[href], input, textarea, select, [tabindex="0"])')]
            .filter((control) => !control.closest('.share-review-actions') && control.checkVisibility())
            .flatMap((control) => {
              control.scrollIntoView({ block: 'nearest' });
              const box = control.getBoundingClientRect();
              const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
              // A disabled button lets the pointer through to its parent.
              const clear = box.bottom <= row.top && box.top >= scroll.top && (control.disabled || control.contains(hit));
              return clear ? [] : [control.getAttribute('aria-label') || control.textContent.trim() || control.tagName];
            });
        });
        expect(unreachable, 'every control scrolls fully into view above the actions').toEqual([]);
      });

// Eight platforms never fit a phone: at rest a circle crosses the screen's right edge, so the row
// shows that it scrolls, and scrolled to the end the last circle ends on the column edge.
for (const width of [390, 320])
  test(`the phone platform row shows that it scrolls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await installStudio(page);
    await prepareShareMedia(page);
    await screen(page, '#publish/' + eventId);
    const row = page.locator('.share-accounts-row');
    await expect(row).toBeVisible();
    const circles = () => row.locator(':scope > *').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
    const rest = await circles();
    expect(rest.length).toBeGreaterThan(1);
    const crossing = rest.find((c) => c.left < width && c.right > width);
    expect(crossing, 'a circle crosses the right edge').toBeTruthy();
    expect(Math.min(crossing.right - width, width - crossing.left), 'at least 12px of it on each side').toBeGreaterThanOrEqual(12);
    await page.locator('.share-accounts-scroll').evaluate((scroll) => (scroll.scrollLeft = scroll.scrollWidth));
    const end = await circles();
    expect(Math.abs(end.at(-1).right - (width - 20)), 'the last circle ends on the column edge').toBeLessThanOrEqual(1);
  });
