import { mkdir, copyFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { install, reply, send } from './chat-motion-fixture.mjs';

const evidence = 'work/chat-motion/evidence';
test.use({ video: { mode: 'on', size: { width: 1280, height: 800 } } });
test('records a smooth Chat session', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await install(page);
  const conversation = page.getByRole('region', {
    name: 'Event conversation',
  });
  for (let n = 1; n <= 4; n++) {
    await send(page, `Question ${n}`);
    await expect(conversation.getByText(reply(n).trim())).toBeVisible();
    await page.waitForTimeout(700);
  }
  await conversation.locator('.event-chat-scroll').hover();
  await page.mouse.wheel(0, -700);
  await page.waitForTimeout(700);
  await send(page, 'Question 5');
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Latest message' }).click();
  await page.waitForTimeout(1200);
  const video = page.video();
  await page.close();
  if (video) {
    await mkdir(evidence, { recursive: true });
    await copyFile(await video.path(), `${evidence}/chat-motion-demo.webm`);
    testInfo.attachments.push({
      name: 'demo',
      path: `${evidence}/chat-motion-demo.webm`,
      contentType: 'video/webm',
    });
  }
});
