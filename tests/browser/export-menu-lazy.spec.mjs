import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { test, expect } from '@playwright/test';
import { installStudio, screen, eventId } from './fixture.mjs';

test('download options load on intent while the mounted trigger and popup keep focus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let imports = 0;
  await page.route('**/components/studio/export-menu-content.tsx*', async route => {
    imports++;
    await pending;
    await route.continue();
  });
  await screen(page, '#design/' + eventId);
  const trigger = page.getByRole('button', { name: 'Download design', exact: true });
  await expect(trigger).toBeVisible();
  expect(imports).toBe(0);
  await trigger.evaluate(node => { window.__originalDownloadTrigger = node; });
  await trigger.hover();
  await expect.poll(() => imports).toBe(1);
  await expect(page.getByRole('tooltip', { name: 'Download design', exact: true })).toBeVisible();
  await expect(trigger).not.toHaveAttribute('title');
  await trigger.click();
  const popup = page.locator('.export-popover');
  await expect(popup).toBeVisible();
  await expect(popup.getByRole('status', { name: 'Opening download options' })).toBeVisible();
  await expect(popup.getByText('Download your design', { exact: true })).toBeVisible();
  release();
  await expect(popup.getByRole('combobox', { name: 'Export scope', exact: true })).toBeVisible();
  expect(await trigger.evaluate(node => node === window.__originalDownloadTrigger)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('export choices survive dismissal and a busy two-poster download keeps the popup open', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await screen(page, '#design/' + eventId);
  const trigger = page.getByRole('button', { name: 'Download design', exact: true });
  await trigger.focus();
  await expect(page.getByRole('tooltip', { name: 'Download design', exact: true })).toBeVisible();
  await trigger.click();
  const popup = page.locator('.export-popover');
  await popup.getByRole('combobox', { name: 'Export scope', exact: true }).click();
  await page.getByRole('option', { name: 'Choose designs…', exact: true }).click();
  const choices = popup.getByRole('checkbox', { name: /Include .* in download/ });
  await expect(choices).toHaveCount(4);
  await choices.nth(1).check();
  await expect(popup.getByRole('button', { name: 'Download 2 as ZIP', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await trigger.click();
  await expect(popup.getByRole('combobox', { name: 'Export scope', exact: true })).toContainText('Choose designs');
  await expect(choices.nth(0)).toBeChecked();
  await expect(choices.nth(1)).toBeChecked();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/lib/export.ts*', async route => {
    await pending;
    await route.continue();
  });
  const downloaded = page.waitForEvent('download');
  await popup.getByRole('button', { name: 'Download 2 as ZIP', exact: true }).click();
  await expect(popup.getByRole('button', { name: 'Preparing download…', exact: true })).toBeDisabled();
  await trigger.click();
  await expect(popup).toBeVisible();
  release();
  const download = await downloaded;
  const files = unzipSync(await readFile(await download.path()));
  expect(Object.keys(files)).toHaveLength(2);
  for (const [name, bytes] of Object.entries(files)) {
    expect(name).toMatch(/\.png$/);
    expect(bytes.slice(0, 8)).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  await expect(popup).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
