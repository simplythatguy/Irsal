import { readFile, mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installStudio, screen } from './fixture.mjs';

const evidence = 'work/chat-poster-context-2026-10-14';
const finalRequest = 'Go ahead and generate the poster now.';

async function install(page) {
  await installStudio(page);
  return page.evaluate(
    await readFile(
      new URL('../fixtures/chat-poster-context-browser.js', import.meta.url),
      'utf8',
    ),
  );
}

async function waitForSavedPoster(page) {
  await expect(
    page.getByText('Your new poster is ready.', { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => [...window.__eventQA.jobs.values()][0]?.acknowledged),
    )
    .toBe(true);
  await expect(
    page.getByRole('textbox', { name: 'Message Irsal' }),
  ).toBeEnabled();
  await expect(page.locator('.image-chat-spinner')).toHaveCount(0);
  // Invalidating the index during an in-flight read re-reads it silently.
  // The superseded read settles shortly after the acknowledgement.
  await page.waitForTimeout(1000);
  await expect(page.getByText('This content changed. Try again.')).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: /Fixture · Conversation poster/ }).first(),
  ).toBeVisible();
}

for (const width of [1440, 390]) {
  test(`Chat preserves discussion and submits one native job without brand questions at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    const { eventId } = await install(page);
    await screen(page, '#chat/' + eventId);
    const composer = page.getByRole('textbox', { name: 'Message Irsal' });
    await composer.fill(finalRequest);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect
      .poll(() => page.evaluate(() => window.__eventQA.jobs.size))
      .toBe(1);
    const submitted = await page.evaluate(() => {
      const qa = window.__eventQA;
      const job = [...qa.jobs.values()][0];
      return {
        job,
        writes: qa.writes,
      };
    });
    const authorized = submitted.job.source.messages.find(
      (message) => message.id === submitted.job.operation.userMessageId,
    );
    expect(authorized.text).toBe(finalRequest);
    expect(
      submitted.job.source.messages.map((message) => message.text).join('\n'),
    ).toContain('Change the time to 6 PM instead.');
    expect(submitted.job.source.brandSelection).toEqual({
      colors: false,
      icon: false,
      logo: false,
      sponsorLogos: false,
    });
    expect(
      submitted.writes.filter((entry) => entry.path === '/api/generate'),
    ).toHaveLength(1);
    expect(
      submitted.writes.findIndex(
        (entry) =>
          entry.path.startsWith('/api/designs') && entry.method === 'PUT',
      ),
    ).toBeLessThan(
      submitted.writes.findIndex((entry) => entry.path === '/api/generate'),
    );
    await waitForSavedPoster(page);
    await expect(composer).toBeVisible();
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '.*chat=open'));
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/chat-${width}.png` });
  });
}

test('a failed poster has no Retry button and retries only after a new Chat message', async ({
  page,
}) => {
  const { eventId } = await install(page);
  const retry = 'Try generating that poster again.';
  await page.evaluate(
    ({ eventId, retry }) => {
      const qa = window.__eventQA;
      const event = qa.events.get(eventId);
      event.generation = {
        pipeline: 'image-chat-v1',
        timings: {},
        recovery: {
          kind: 'concept',
          brief: 'Go ahead and generate the poster now.',
          feedback: 'The previous generation failed.',
          reviewed: [],
          reflow: false,
        },
      };
      qa.nextAgent.args.instruction = retry;
    },
    { eventId, retry },
  );
  await screen(page, '#chat/' + eventId);
  await expect(
    page.getByRole('button', { name: /retry.*design/i }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => window.__eventQA.jobs.size)).toBe(0);
  await page.getByRole('textbox', { name: 'Message Irsal' }).fill(retry);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect
    .poll(() => page.evaluate(() => window.__eventQA.jobs.size))
    .toBe(1);
  const job = await page.evaluate(() => [...window.__eventQA.jobs.values()][0]);
  expect(
    job.source.messages.find(
      (message) => message.id === job.operation.userMessageId,
    ).text,
  ).toBe(retry);
  expect(
    job.source.messages.map((message) => message.text).join('\n'),
  ).toContain('The Long Table');
  await waitForSavedPoster(page);
  await page.screenshot({ path: `${evidence}/chat-retry.png` });
});
