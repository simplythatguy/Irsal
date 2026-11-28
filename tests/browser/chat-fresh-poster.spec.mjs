import { test, expect } from '@playwright/test';
import { installStudio, screen, eventId } from './fixture.mjs';

const request = 'This is not working. Take it somewhere else and surprise me.';

for (const [width, mode] of [
  [1440, 'new_idea'],
  [390, 'new'],
]) {
  test(`Chat submits an independent ${mode} without prior poster uploads at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await installStudio(page);
    const original = await page.evaluate(
      ({ eventId, request, mode }) => {
        const qa = window.__eventQA;
        const event = qa.events.get(eventId);
        event.name = 'Fixture · Fresh poster';
        event.canvases = [event.canvases[0]];
        event.carouselGroups = [];
        event.messages.push({
          id: crypto.randomUUID(),
          role: 'user',
          text: 'The current poster uses the earlier terracotta illustration. Keep the event title and details for the next concept.',
        });
        qa.generationDelay = 100;
        qa.nextAgent = {
          tool: 'generate_poster',
          args: {
            mode,
            instruction: request,
            sourceCanvasId: null,
            format: null,
          },
        };
        return {
          id: event.canvases[0].id,
          document: event.canvases[0].document,
        };
      },
      { eventId, request, mode },
    );
    await screen(page, '#chat/' + eventId);
    await page.getByRole('textbox', { name: 'Message Irsal' }).fill(request);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect
      .poll(() => page.evaluate(() => window.__eventQA.jobs.size))
      .toBe(1);
    const submitted = await page.evaluate(
      () =>
        window.__eventQA.writes.find((entry) => entry.path === '/api/generate')
          .body,
    );
    expect(submitted.newIdea).toBe(true);
    expect(submitted.brief).toBe(request);
    expect(submitted.sourceUrl).toBeUndefined();
    expect(submitted.annotatedUrl).toBeUndefined();
    expect(submitted.comments).toEqual([]);
    expect(submitted.assets).toEqual([]);
    await expect(
      page.getByText('Your new poster is ready.', { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => [...window.__eventQA.jobs.values()][0]?.acknowledged,
        ),
      )
      .toBe(true);
    const saved = await page.evaluate(
      ({ eventId, originalId }) => {
        const qa = window.__eventQA;
        const event = qa.events.get(eventId);
        return {
          count: event.canvases.length,
          original: event.canvases.find((poster) => poster.id === originalId),
          uploads: qa.writes.filter((entry) => entry.path === '/api/assets'),
          generations: qa.writes.filter(
            (entry) => entry.path === '/api/generate',
          ),
        };
      },
      { eventId, originalId: original.id },
    );
    expect(saved.original.document).toEqual(original.document);
    expect(saved.count).toBe(2);
    expect(saved.uploads).toHaveLength(0);
    expect(saved.generations).toHaveLength(1);
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '.*chat=open'));
    await expect(
      page.getByRole('textbox', { name: 'Message Irsal' }),
    ).toBeEnabled();
  });
}
