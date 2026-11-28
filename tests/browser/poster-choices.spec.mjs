import { test, expect } from '@playwright/test';
import { installStudio, eventId, screen } from './fixture.mjs';

for (const width of [390, 1440])
  test(`Overview shows the posters to choose from side by side, and Use this makes one the event poster at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installStudio(page);
    await page.evaluate(async (id) => {
      const { imageDocument } = await import('/lib/image-design.ts');
      const qa = window.__eventQA;
      const event = qa.events.get(id);
      const art = (color) =>
        URL.createObjectURL(
          new Blob(
            [`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="${color}"/></svg>`],
            { type: 'image/svg+xml' },
          ),
        );
      const poster = (canvasId, color, completedAt) => ({
        id: canvasId,
        name: 'Poster ' + canvasId,
        format: 'portrait',
        document: imageDocument(art(color), 'portrait'),
        generation: { pipeline: 'image-chat-v1', timings: {}, completedAt },
      });
      const main = poster('main', '#444444', '2026-11-02T10:00:00.000Z');
      const choiceId = 'choice:fixture';
      Object.assign(event, {
        name: 'Live Music Night',
        canvases: [
          main,
          poster('c1', '#962420', '2026-11-02T11:01:00.000Z'),
          poster('c2', '#165434', '2026-11-02T11:02:00.000Z'),
        ],
        activeCanvasId: 'main',
        document: main.document,
        posterChoice: { id: choiceId, canvasIds: ['c1', 'c2'], createdAt: '2026-11-02T11:00:00.000Z' },
        messages: [
          ...(event.messages ?? []),
          { id: choiceId, role: 'assistant', text: '', posterChoice: true, canvasIds: ['c1', 'c2'] },
        ],
      });
    }, eventId);
    await screen(page, '#event/' + eventId);
    const choices = page.locator('.ep .poster-choices .poster-choice');
    await expect(choices).toHaveCount(2);
    await expect(page.locator('.ep .poster-choice-use')).toHaveCount(2);
    const [first, second] = await Promise.all(
      [0, 1].map((index) => choices.nth(index).locator('.poster-choice-art').boundingBox()),
    );
    expect(Math.abs(first.y - second.y)).toBeLessThan(1);
    expect(Math.abs(first.height - second.height)).toBeLessThan(1);
    expect(Math.abs(first.width - second.width)).toBeLessThan(1);

    const pending = await page.locator('.ep .poster-choices-frame').boundingBox();
    await page.locator('.ep .poster-choice-use').nth(1).click();
    await expect(page.locator('.ep .poster-choices')).toHaveCount(0);
    await expect(page.locator('.ep .ep-poster img').first()).toBeVisible();
    const chosen = await page.locator('.ep .ep-poster').boundingBox();
    for (const side of ['x', 'y', 'width', 'height'])
      expect(Math.abs(chosen[side] - pending[side]), `the poster's frame keeps its ${side}`).toBeLessThan(2);
    await expect
      .poll(() => page.evaluate((id) => window.__eventQA.events.get(id).poster?.canvasId, eventId))
      .toBe('c2');
    expect(
      await page.evaluate((id) => window.__eventQA.events.get(id).canvases.map((canvas) => canvas.id), eventId),
    ).toEqual(['main', 'c1', 'c2']);
  });
