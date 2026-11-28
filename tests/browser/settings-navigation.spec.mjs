import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { installStudio, screen } from './fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';
import { measureStudioPlaceholders } from './studio-placeholder-contrast.mjs';

const organizationId = '10000000-0000-4000-8000-000000000001';
const organizationHash = '#settings/organizations/' + organizationId;
const evidence = 'work/settings-navigation';
const sections = [
  ['brand', 'Brand', '#organization-name'],
  ['teams', 'Teams', 'input[aria-label="New team name"]'],
  ['accounts', 'Default accounts', '.organization-account-choices'],
  ['public', 'Public page', '.organizer-profile-editor'],
  ['payments', 'Payments', '.organizer-payments'],
  ['places', 'Saved places', '.studio-location-picker'],
];

async function setup(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(async () => {
    const fallback = window.fetch.bind(window);
    const { organizerProfileSchema } = await import('/lib/event-discovery.ts');
    window.fetch = (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
      if (url.pathname === '/api/maps/config')
        return Promise.resolve(Response.json({ available: true }));
      if (/^\/api\/organizers\/[^/]+\/payments$/.test(url.pathname))
        return Promise.resolve(Response.json({ organizationId: url.pathname.split('/')[3], configured: false, checkoutEnabled: false, mode: 'test', revision: 0, accountId: null, label: '', state: 'unconnected', chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, country: '', currency: 'cad', checkedAt: null }));
      if (/^\/api\/organizers\/[^/]+$/.test(url.pathname))
        return Promise.resolve(Response.json({ organizationId: url.pathname.split('/')[3], revision: 0, slug: null, publicSlug: null, updatedAt: null, profile: organizerProfileSchema.parse({ name: 'Northstar', bio: '', slug: 'northstar-fixture' }) }));
      return fallback(input, init);
    };
  });
}

for (const width of [320, 390, 768, 1440])
  for (const colorScheme of ['light', 'dark'])
    test(`Settings opens directly and organization sections are pages at ${width}px ${colorScheme}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await setup(page);
      await screen(page, '#events');
      await page.getByRole('button', { name: /^Open settings for/ }).click();
      await expect(page).toHaveURL(/#settings$/);
      await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
      await page.getByRole('link', { name: /^Organizations/ }).click();
      await page.getByRole('link', { name: /^Northstar/ }).click();
      await expect(page).toHaveURL(new RegExp(organizationHash + '$'));
      await mkdir(evidence, { recursive: true });
      const reports = [];
      for (const [path, label, selector] of sections) {
        await page.getByRole('link', { name: label, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(organizationHash + '/' + path + '$'));
        await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
        if (path === 'public') await expect(page.getByLabel('Public name', { exact: true })).toBeVisible();
        else await expect(page.locator(selector)).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByRole('tablist')).toHaveCount(0);
        if (path === 'accounts') await expect(page.locator('.organization-connections')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const axe = await new AxeBuilder({ page }).include('.event-settings').analyze();
        expect(axe.violations, label).toEqual([]);
        const report = await checkPage(page, studioUiPolicy(width));
        const placeholders = await measureStudioPlaceholders(page);
        expect(placeholders.filter((measurement) => measurement.status === 'unsupported' || measurement.status === 'measured' && measurement.ratio < measurement.requiredRatio), label + ' placeholders').toEqual([]);
        reports.push({ path, report, placeholders });
        await page.screenshot({ path: `${evidence}/${width}-${colorScheme}-${path}.png`, fullPage: true });
        const back = width <= 640
          ? page.locator('.studio-header').getByRole('link', { name: 'Back', exact: true })
          : page.locator('.studio-back-row a');
        await back.click();
        await expect(page).toHaveURL(new RegExp(organizationHash + '$'));
      }
      await writeFile(`${evidence}/${width}-${colorScheme}-lintapple.json`, JSON.stringify(reports, null, 2));
      expect(reports.flatMap(({ path, report }) => report.findings.filter((finding) => !(finding.status === 'unresolved' && finding.rule === 'text-contrast' && finding.actual === 'contrast could not be measured: placeholder background needs review')).map((finding) => ({ path, ...finding })))).toEqual([]);
    });

test('organization drafts keep their original revision across pages and clear after save or discard', async ({ page }) => {
  await setup(page);
  await screen(page, organizationHash + '/brand');
  await page.getByLabel('Organization name', { exact: true }).fill('Northstar Arts');
  await page.locator('.studio-back-row a').click();
  await page.getByRole('link', { name: 'Teams', exact: true }).click();
  await page.goBack();
  await page.getByRole('link', { name: 'Brand', exact: true }).click();
  await expect(page.getByLabel('Organization name', { exact: true })).toHaveValue('Northstar Arts');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__eventQA.groups.find((group) => group.id === '10000000-0000-4000-8000-000000000001').name)).toBe('Northstar Arts');
  await page.getByLabel('Organization name', { exact: true }).fill('Discard this edit');
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByLabel('Organization name', { exact: true })).toHaveValue('Northstar Arts');
  await screen(page, organizationHash + '/accounts');
  const choice = page.locator('.organization-account-choice').first();
  await choice.click();
  await expect(choice).toHaveAttribute('data-selected', 'true');
  await page.locator('.studio-back-row a').click();
  await page.getByRole('link', { name: 'Default accounts', exact: true }).click();
  await expect(page.locator('.organization-account-choice').first()).toHaveAttribute('data-selected', 'true');
  await page.getByRole('button', { name: 'Save defaults', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__eventQA.writes.filter((write) => write.path === '/api/organization-defaults').length)).toBe(1);
});

test('team saved places name the team and return to Teams', async ({ page }) => {
  await setup(page);
  await screen(page, organizationHash + '/teams');
  await page.getByRole('button', { name: 'Saved places', exact: true }).first().click();
  await expect(page).toHaveURL(/\/places\?team=/);
  await expect(page.locator('.settings-context')).toHaveText(/Northstar · Edmonton/);
  await page.locator('.studio-back-row a').click();
  await expect(page).toHaveURL(new RegExp(organizationHash + '/teams$'));
});

test('creating an organization from Settings stays in Settings without creating an event', async ({ page }) => {
  await setup(page);
  await screen(page, '#settings/organizations');
  await page.getByRole('button', { name: 'New organization', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New organization', exact: true });
  await dialog.getByLabel('Organization name', { exact: true }).fill('River Arts');
  await dialog.getByRole('button', { name: 'Create organization', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#settings\/organizations\/[^/]+$/);
  await expect(page.getByRole('heading', { name: 'River Arts', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__eventQA.writes.filter((write) => write.path === '/api/campaigns'))).toEqual([]);
});
