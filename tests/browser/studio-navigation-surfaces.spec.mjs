import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installStudio, screen, eventId } from './fixture.mjs';

async function organizer(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => {
    window.__navigationSurfaceWrites = [];
    const fallback = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const method = init.method ?? (input instanceof Request ? input.method : 'GET');
      const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin).pathname;
      if (!['GET', 'HEAD'].includes(method)) window.__navigationSurfaceWrites.push({ path, method });
      if (path.endsWith('/finance')) return Response.json({
        summary: [], rows: [], page: 1, hasMore: false, total: 0, generatedAt: '2026-10-17T12:00:00.000Z',
      });
      return fallback(input, init);
    };
  });
}

async function noWrites(page) {
  expect(await page.evaluate(() => window.__navigationSurfaceWrites)).toEqual([]);
}

test('routed history closes cleanly and an explicit offline size action dismisses its routed dialog', async ({ page }) => {
  await organizer(page);
  await page.evaluate(() => {
    const fallback = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await fallback(input, init);
      const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.origin).pathname;
      return path === '/api/status' ? Response.json({ ...await response.json(), ai: false }) : response;
    };
  });
  await screen(page, '#design/' + eventId + '?panel=history');
  const history = page.getByRole('dialog', { name: 'Design history', exact: true });
  await expect(history).toBeVisible();
  await history.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/poster$'));
  await screen(page, '#design/' + eventId + '?panel=size');
  const size = page.getByRole('dialog', { name: 'Custom size', exact: true });
  await expect(size).toBeVisible();
  await size.getByRole('button', { name: 'Create new format', exact: true }).click();
  await expect(size).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/poster$'));
  expect(await page.evaluate(() => window.__navigationSurfaceWrites.filter((entry) => entry.path === '/api/generate'))).toEqual([]);
});

function hash(page) {
  return page.evaluate(() => location.hash);
}

test('registration subviews follow successive exact hashes, retain their draft and support Back', async ({ page }) => {
  await organizer(page);
  const title = (name) => page.getByRole('heading', { level: 1, name, exact: true });
  // Legacy Form & page hashes land on the split Manage screens.
  await screen(page, '#guests/' + eventId + '?view=form&section=questions');
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/questions');
  await expect(title('Questions')).toBeVisible();
  await screen(page, '#guests/' + eventId + '?view=form&section=page');
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/page');
  await expect(title('Event page')).toBeVisible();
  await page.getByRole('combobox', { name: 'Visibility', exact: true }).click();
  await page.getByRole('option', { name: 'Public directory', exact: true }).click();
  await screen(page, '#event/' + eventId + '/manage/tickets?section=registration');
  await expect(title('Tickets')).toBeVisible();
  await expect(page.getByText('Registration window', { exact: true })).toBeInViewport();
  await expect(page.getByLabel('Opens', { exact: true })).toBeVisible();
  await page.goBack();
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/page');
  await expect(title('Event page')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Visibility', exact: true })).toContainText('Public directory');
  await page.goBack();
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/questions');
  await expect(title('Questions')).toBeVisible();
  await noWrites(page);
});

test('reports navigate the requested attendance/payment subview despite the remembered tab', async ({ page }) => {
  await organizer(page);
  await screen(page, '#guests/' + eventId + '?view=reports&section=attendance');
  await expect(page.getByRole('tab', { name: 'Attendance', exact: true })).toHaveAttribute('aria-selected', 'true');
  await screen(page, '#guests/' + eventId + '?view=reports&section=payments');
  await expect(page.getByRole('tab', { name: 'Ticket payments', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('combobox', { name: 'Payments', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Attendance', exact: true }).click();
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/reports?section=attendance');
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Ticket payments', exact: true })).toHaveAttribute('aria-selected', 'true');
  await noWrites(page);
});

test('Share delivery history opens Manage > Posts and Back returns to the Share sheet', async ({ page }) => {
  await organizer(page);
  await screen(page, '#publish/' + eventId + '?view=compose&step=0');
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/share?step=0');
  await expect(page.locator('.share-review-page')).toBeVisible();
  await screen(page, '#publish/' + eventId + '?view=activity');
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/posts');
  await expect(page.getByRole('link', { name: 'Manage', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.share-review-page')).toBeVisible();
  await page.locator('.share-review-page').getByRole('link', { name: 'Posts', exact: true }).click();
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/posts');
  await expect(page.getByRole('textbox', { name: 'Search event posts', exact: true })).toBeVisible();
  await noWrites(page);
});

test('legacy event details panels open their Manage row screens and Back leaves without saving', async ({ page }) => {
  await organizer(page);
  await screen(page, '#plan/' + eventId + '?view=overview&section=details&panel=event-details');
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/details');
  const details = page.getByRole('region', { name: 'Details', exact: true });
  // The name saves itself on blur, so the unsaved draft lives in the place sheet, which saves only on Save.
  await details.locator('#event-place').click();
  const place = page.getByRole('dialog', { name: 'Place', exact: true });
  await place.getByRole('combobox', { name: 'Place', exact: true }).fill('Unsaved navigation draft');
  await place.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(place).toHaveCount(0);
  await page.getByRole('link', { name: 'Manage', exact: true }).click();
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage');
  await expect(details).toHaveCount(0);
  await screen(page, '#plan/' + eventId + '?view=overview&section=branding&panel=event-details');
  await expect.poll(() => hash(page)).toBe('#event/' + eventId + '/manage/branding');
  await expect(page.getByRole('region', { name: 'Branding', exact: true })).toBeVisible();
  await noWrites(page);
});

test('legacy organization links open section pages and retain drafts without saving on navigation', async ({ page }) => {
  await organizer(page);
  await screen(page, '#plan/' + eventId + '?view=overview&section=brand&panel=organization');
  const editor = page.locator('.event-settings');
  await expect(editor.getByRole('heading', { name: 'Brand', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await editor.getByRole('textbox', { name: 'Organization name', exact: true }).fill('Unsaved organization draft');
  await page.locator('.studio-back-row a').click();
  await editor.getByRole('link', { name: 'Teams', exact: true }).click();
  await expect.poll(() => hash(page)).toMatch(/^#settings\/organizations\/[^/]+\/teams$/);
  await expect(editor.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
  await page.goBack();
  await editor.getByRole('link', { name: 'Brand', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: 'Organization name', exact: true })).toHaveValue('Unsaved organization draft');
  await page.locator('.studio-back-row a').click();
  await expect.poll(() => hash(page)).toMatch(/^#settings\/organizations\/[^/]+$/);
  await noWrites(page);
});
