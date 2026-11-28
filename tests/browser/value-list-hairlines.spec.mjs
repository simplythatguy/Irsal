import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// One hairline rule for every value list (docs/DESIGN-SYSTEM.md): each row after the first draws
// its line from its own label's left edge, and every label in a list sits on one of two edges
// (the column edge, or after a 16px icon).
const screens = [
  `#event/${eventId}/manage`,
  `#event/${eventId}/manage/tickets`,
  `#event/${eventId}/manage/details`,
  '#settings',
  '#settings/account',
  '#settings/organizations',
  '#settings/accounts',
];

for (const width of [1440, 390])
  test(`value list hairlines start at each row's text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installStudio(page);
    await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
    await screen(page, `#event/${eventId}`);
    for (const hash of screens) {
      await page.evaluate((value) => {
        location.hash = value;
      }, hash);
      await expect(page.locator('.ds-value-list .ds-value-row:visible').first()).toBeVisible();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(200);
      const faults = await page.evaluate(() =>
        [...document.querySelectorAll('.ds-value-list, .studio-value-list')]
          .filter((list) => list.checkVisibility())
          .flatMap((list) => {
            const rows = [...list.querySelectorAll('.ds-value-row')].filter((row) => row.checkVisibility() && row.closest('.ds-value-list, .studio-value-list') === list);
            const listLeft = list.getBoundingClientRect().left;
            return rows.flatMap((row, index) => {
              const box = row.getBoundingClientRect();
              const label = (row.querySelector(':scope > .ds-value-row-label') ?? row.firstElementChild).getBoundingClientRect();
              const icon = row.querySelector(':scope > .ds-value-row-icon');
              const name = row.textContent.trim().slice(0, 24);
              const faults = [];
              const edge = Math.round(label.left - listLeft);
              const expected = icon ? [40] : [12];
              if (!expected.includes(edge)) faults.push(`${name}: label ${edge}px into the list, expected ${expected[0]}`);
              const line = getComputedStyle(row, '::before');
              const drawn = line.content !== 'none' && line.borderTopStyle !== 'none' && line.opacity !== '0';
              if (index > 0 && !drawn) faults.push(`${name}: no hairline above`);
              if (index > 0 && drawn && Math.abs(box.left + parseFloat(line.left) - label.left) > 1)
                faults.push(`${name}: hairline at ${Math.round(box.left + parseFloat(line.left))}, text at ${Math.round(label.left)}`);
              return faults;
            });
          }),
      );
      expect(faults, hash).toEqual([]);
    }
  });
