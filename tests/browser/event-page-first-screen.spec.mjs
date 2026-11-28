import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const evidence = 'work/k1/shots/first-screen';
const hour = 3600000;

// Each moment's lifecycle, page state and plan; the main action is what the host came to press.
const moments = {
  draft: { start: 72, end: 75, state: 'draft', main: 'Publish' },
  live: { start: 72, end: 75, state: 'open', main: 'Share' },
  'all-done': { start: 72, end: 75, state: 'open', main: 'Share', allDone: true },
  'event-day': { start: -1, end: 2, state: 'open', main: 'Check in' },
  after: { start: -30, end: -27, state: 'closed', settlement: 'settled', main: 'Run it again' },
};

for (const scheme of ['light', 'dark'])
  for (const [moment, setup] of Object.entries(moments))
    test(`the ${moment} event page keeps its main action above the composer at 390x844 in ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await installStudio(page);
      await page.evaluate(
        async ({ id, setup, hour }) => {
          const { imageDocument } = await import('/lib/image-design.ts');
          const event = window.__eventQA.events.get(id);
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#1d2a4a"/><circle cx="700" cy="420" r="260" fill="#f2c14e"/></svg>';
          const poster = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
          const generation = { pipeline: 'image-chat-v1', timings: {}, completedAt: '2026-10-13T13:00:00.000Z' };
          event.document = imageDocument(poster, 'portrait');
          event.generation = generation;
          event.activeCanvasId = 'poster';
          event.canvases = [{ id: 'poster', name: 'Poster', format: 'portrait', document: event.document, generation }];
          const startsAt = new Date(Date.now() + setup.start * hour).toISOString();
          event.lifecycle = { ...event.lifecycle, startsAt, endsAt: new Date(Date.now() + setup.end * hour).toISOString(), timeZone: 'UTC', settlement: setup.settlement ?? 'auto' };
          const qa = window.__operationsQA;
          qa.registrations.set(id, {
            eventId: id, revision: 1, slug: 'long-table', publicSlug: null, state: setup.state, capacity: null, registered: 3,
            snapshot: setup.state === 'draft' ? null : { title: event.name, startsAt, timeZone: 'UTC' },
            designRevision: event.revision, updatedAt: startsAt,
          });
          if (setup.allDone) {
            const record = qa.plans.get(id);
            record.plan.tasks.forEach((task) => Object.assign(task, { done: true, status: 'done' }));
          }
        },
        { id: eventId, setup, hour },
      );
      await screen(page, '#event/' + eventId);
      const main = page.locator('.ep-actions .ep-primary');
      await expect(main).toHaveText(setup.main);
      await page.locator('.ep-poster img').evaluate((image) => image.decode());
      await page.waitForTimeout(300);
      const rects = await page.evaluate(() => {
        const box = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
        return {
          title: box('.ep-title'),
          facts: box('.ep-facts'),
          status: box('.ep-stats') ?? box('.ep-status'),
          main: box('.ep-actions .ep-primary'),
          quiet: box('.ep-quiet-actions'),
          row: box('.studio-composer-row'),
          composer: box('.event-composer .image-chat-composer'),
          fade: parseFloat(getComputedStyle(document.querySelector('.studio-composer-row'), '::before').top),
        };
      });
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/event-${moment}-390-${scheme}.png` });
      // The composer's fade starts above its row; everything the host needs rests clear of it.
      const clear = rects.row.top + rects.fade;
      expect(rects.main.bottom, 'main action sits above the composer').toBeLessThanOrEqual(rects.composer.top);
      for (const part of ['title', 'facts', 'status', 'main', 'quiet'])
        expect(rects[part].bottom, `${part} rests above the composer's fade`).toBeLessThanOrEqual(clear + 0.5);
      // The moment's quieter actions are outlined buttons, as on desktop, never loose text.
      const quiet = await page.locator('.ep-quiet-actions > button').evaluateAll((buttons) =>
        buttons.map((button) => ({ height: button.getBoundingClientRect().height, border: parseFloat(getComputedStyle(button).borderTopWidth) })),
      );
      for (const button of quiet) {
        expect(button.height, 'a 44px phone target').toBeGreaterThanOrEqual(44);
        expect(button.border, 'an outlined button').toBeGreaterThan(0);
      }
    });
