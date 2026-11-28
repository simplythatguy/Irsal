import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { checkPage } from 'lintapple';
import { installStudio, eventId, screen } from './fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';

const evidence = process.env.IRSAL_STUDIO_HOVER_EVIDENCE || 'work/studio-hover-2026-10-12/verified';
const geometry = (locator) => locator.evaluate((element) => {
  const rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
});

for (const width of [320, 390, 1440]) for (const theme of ['light', 'dark']) {
  test(`Studio image hovers and event page spacing at ${width}px ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await installStudio(page);
    await page.evaluate((id) => {
      const event = window.__eventQA.events.get(id);
      event.attachments = [{ url: event.document.layers.find((layer) => layer.type === 'image').src, name: 'Dinner reference.png' }];
      event.event.description = '';
      window.__operationsQA.plans.get(id).plan.goal = '';
    }, eventId);
    await mkdir(evidence, { recursive: true });
    const reports = [];
    const capture = async (state) => {
      const report = await checkPage(page, studioUiPolicy(width));
      reports.push({ state, ...report });
      await page.screenshot({ path: `${evidence}/${state}-${width}-${theme}.png` });
      // Keep the complete report. Assert typography, target size and overflow
      // only within this change; existing global findings have their own matrix.
      const rules = new Set(['font-size', 'font-family', 'control-size', 'horizontal-overflow', 'viewport-bounds', 'accessible-name', 'form-label', 'aria-reference']);
      const scoped = await page.evaluate((findings) => findings.filter((finding) => document.querySelector(finding.selector)?.closest('.studio-home-row, .ep-facts, .ep-status, .ep-stats, .ep-actions, .chat-composer-images')), report.findings);
      expect(scoped.filter((finding) => rules.has(finding.rule))).toEqual([]);
    };

    await screen(page, '#events');
    const row = page.locator('.studio-home-row').first();
    await expect(row).toBeVisible();
    const resting = await geometry(row);
    await row.hover();
    expect(await geometry(row)).toEqual(resting);
    for (const item of await page.locator('.studio-home-row:visible').all()) {
      const bounds = await geometry(item);
      const thumb = await geometry(item.locator('.studio-home-thumb'));
      expect(thumb.x - bounds.x).toBeGreaterThanOrEqual(8);
      expect(thumb.y - bounds.y).toBeGreaterThanOrEqual(8);
      expect(bounds.bottom - thumb.bottom).toBeGreaterThanOrEqual(8);
    }
    await capture('home-hover');
    await row.focus();
    await expect(row).toBeFocused();
    await expect(row).not.toHaveCSS('outline-style', 'none');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'The Long Table', exact: true })).toBeVisible();
    const facts = await geometry(page.locator('.ep-facts'));
    const status = await geometry(page.locator('.ep-status, .ep-stats'));
    const actions = await geometry(page.locator('.ep-actions'));
    expect(status.y - facts.bottom).toBeGreaterThanOrEqual(16);
    expect(actions.y - status.bottom).toBeGreaterThanOrEqual(16);
    const date = await geometry(page.locator('.ep-facts > p').first());
    const place = await geometry(page.locator('.ep-facts > p').last());
    expect(place.y - date.bottom).toBe(4);
    await capture('event-page');

    const preview = page.getByRole('button', { name: 'Preview Dinner reference.png', exact: true });
    const remove = page.getByRole('button', { name: 'Remove Dinner reference.png', exact: true });
    await preview.hover();
    await expect.poll(() => preview.evaluate((element) => getComputedStyle(element, '::after').opacity)).toBe('0.1');
    await expect(preview).toHaveCSS('transform', 'none');
    await capture('attachment-hover');
    // Clicking the image centre must preview it; the larger dismiss target must
    // not steal that pointer action. Dismissal remains a separate action.
    await preview.click();
    await expect(page.locator('.chat-image-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.chat-image-dialog')).toBeHidden();
    await page.keyboard.press('Tab');
    await remove.focus();
    await expect(page.getByRole('tooltip', { name: 'Remove image', exact: true })).toBeVisible();
    const target = await geometry(remove);
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(width <= 640 ? 44 : 36);
    await remove.hover();
    await capture('attachment-remove-hover');
    await remove.click();
    await expect(preview).toHaveCount(0);
    await expect(page.locator('.chat-image-dialog')).toHaveCount(0);
    await writeFile(`${evidence}/reports-${width}-${theme}.json`, JSON.stringify(reports, null, 2));
    await testInfo.attach('hover-ui-reports', { body: JSON.stringify(reports), contentType: 'application/json' });
  });
}
