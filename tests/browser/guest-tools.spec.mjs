import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { installStudio, screen, eventId } from './fixture.mjs';

for (const width of [320, 390, 1440]) for (const tool of [
  { name: 'Attendee hub', screen: 'Attendee hub', section: 'hub', resource: 'engagement', refresh: 'Refresh hub', region: 'Attendee hub settings' },
  { name: 'Sessions & agendas', screen: 'Sessions and agenda', section: 'sessions', resource: 'sessions', refresh: 'Refresh sessions', region: 'Event sessions' },
]) test(`${tool.name} inline Manage screen keeps Refresh and Back separate at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await page.evaluate(async ({ eventId, resource }) => {
    const { engagementDraftSchema } = await import('/lib/event-engagement.ts');
    const { sessionsDraftSchema } = await import('/lib/event-sessions.ts');
    const draft = (resource === 'engagement' ? engagementDraftSchema : sessionsDraftSchema).parse({});
    const record = { eventId, revision: 0, publishedRevision: 0, draft, published: null,
      ...(resource === 'engagement' ? { rounds: [], selectedRound: 0, questions: [], responses: [], responseCount: 0, responsePage: 1, responsePages: 1 } : { counts: [] }) };
    window.__guestToolReads = 0;
    const fallback = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = new URL(typeof input === 'string' ? input : input.url, location.origin).pathname;
      if (path === `/api/events/${eventId}/${resource}`) {
        window.__guestToolReads++;
        return Response.json(record);
      }
      return fallback(input, init);
    };
  }, { eventId, resource: tool.resource });
  // Manage rows open their native tool as an inline screen; Back (the Manage link, or the phone header's Back) leaves it.
  await screen(page, '#event/' + eventId + '/manage/' + tool.section);
  const dialog = page.getByRole('region', { name: tool.screen, exact: true });
  await expect(dialog.getByRole('heading', { level: 1, name: tool.screen, exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: tool.region, exact: true })).toBeVisible();
  const refresh = dialog.getByRole('button', { name: tool.refresh, exact: true });
  await expect(refresh).toBeEnabled();
  const close = page.getByRole('link', { name: /^(Manage|Back)$/ }).filter({ visible: true });
  await expect(close).toHaveAttribute('href', '#event/' + eventId + '/manage');
  const a = await refresh.boundingBox(), b = await close.boundingBox();
  expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  const reads = await page.evaluate(() => window.__guestToolReads);
  await refresh.click();
  await expect.poll(() => page.evaluate(() => window.__guestToolReads)).toBeGreaterThan(reads);
  await expect(refresh).toBeEnabled();
  await expect(dialog).toBeVisible();
  expect((await new AxeBuilder({ page }).include('.event-manage-tool').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/manage$'));
  expect(await page.evaluate(() => window.__guestToolReads)).toBeGreaterThan(reads);
});
