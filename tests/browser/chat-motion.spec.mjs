import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { distance, install, reply, send } from './chat-motion-fixture.mjs';

const evidence = 'work/chat-motion/evidence';
for (const width of [1440, 390])
  test(`Chat follows new rows smoothly, respects reading history and returns with Latest at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    await install(page);
    const conversation = page.getByRole('region', {
      name: 'Event conversation',
    });
    // Rows restored with the conversation do not animate in.
    await expect(conversation.locator('.event-chat-transcript')).toBeVisible();
    expect(
      await conversation.locator('.event-chat-transcript > [data-enter]').count(),
    ).toBe(0);

    for (let n = 1; n <= 5; n++) {
      await send(page, `Question ${n}`);
      await expect(conversation.getByText(reply(n).trim())).toBeVisible();
    }
    // New rows ease in, then the pinned transcript glides to the end.
    await expect(
      conversation.locator('.event-chat-turn.user[data-enter]'),
    ).toHaveCount(5);
    expect(
      await conversation
        .locator('.event-chat-turn.user[data-enter]')
        .first()
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toMatch(/^0\.3s, 0\.3s$/);
    await expect.poll(() => distance(page)).toBeLessThanOrEqual(2);
    const latest = page.getByRole('button', {
      name: 'Latest message',
      includeHidden: true,
    });
    await expect(latest).toHaveAttribute('data-visible', 'false');

    // Reading history: a wheel up unpins, and new content never yanks it back.
    await conversation.locator('.event-chat-scroll').hover();
    await page.mouse.wheel(0, -900);
    await expect.poll(() => distance(page)).toBeGreaterThan(300);
    const reading = await page.evaluate(
      () => document.querySelector('.event-chat-scroll').scrollTop,
    );
    await send(page, 'Question 6');
    await expect(conversation.getByText(reply(6).trim())).toBeAttached();
    await page.waitForTimeout(400);
    expect(
      await page.evaluate(
        () => document.querySelector('.event-chat-scroll').scrollTop,
      ),
    ).toBeCloseTo(reading, -1);
    await expect(latest).toHaveAttribute('data-visible', 'true');
    await expect(latest).toBeVisible();
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/reading-history-${width}.png` });

    // Latest glides back to the end and pins again.
    await latest.click();
    await expect.poll(() => distance(page)).toBeLessThanOrEqual(2);
    await expect(latest).toHaveAttribute('data-visible', 'false');
    await page.evaluate(() => {
      // Sample every frame: a glide passes through intermediate positions
      // instead of jumping straight to the end.
      const node = document.querySelector('.event-chat-scroll');
      const samples = (window.__scrollSamples = []);
      const sample = () => {
        samples.push(node.scrollTop);
        if (samples.length < 240) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await send(page, 'Question 7');
    await expect(conversation.getByText(reply(7).trim())).toBeVisible();
    await expect.poll(() => distance(page)).toBeLessThanOrEqual(2);
    const positions = await page.evaluate(() => [
      ...new Set(window.__scrollSamples),
    ]);
    expect(positions.length).toBeGreaterThan(4);
    await page.screenshot({ path: `${evidence}/following-${width}.png` });
  });

test('a running tool keeps one spinner, shimmers its label and settles without layout jumps', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await install(page);
  await page.evaluate(() => {
    window.__chatMotionHold = true;
  });
  await send(page, 'Question held');
  const conversation = page.getByRole('region', { name: 'Event conversation' });
  const heading = conversation.locator('.agent-run-heading');
  await expect(heading).toBeVisible();
  await expect(heading.locator('.agent-shimmer')).toHaveText('Working');
  await expect(conversation.locator('.animate-spin')).toHaveCount(1);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/working-1440.png` });
  await page.evaluate(() => window.__chatMotionRelease());
  await expect(conversation.locator('.animate-spin')).toHaveCount(0);
  await expect(conversation.locator('.agent-shimmer')).toHaveCount(0);
});

test('reduced motion removes entrances, shimmer and glides', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await install(page);
  const conversation = page.getByRole('region', { name: 'Event conversation' });
  for (let n = 1; n <= 3; n++) {
    await send(page, `Question ${n}`);
    await expect(conversation.getByText(reply(n).trim())).toBeVisible();
  }
  const turn = conversation.locator('.event-chat-turn.user[data-enter]').last();
  expect(
    await turn.evaluate((node) => getComputedStyle(node).transitionDuration),
  ).toMatch(/^0s/);
  await expect.poll(() => distance(page)).toBeLessThanOrEqual(2);
});
