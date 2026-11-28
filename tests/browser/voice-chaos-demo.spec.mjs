import { mkdir, copyFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { call, qa, say, start, userBubbles } from './voice-chaos-fixture.mjs';

// A paced recording of a chaotic voice session against the simulated Grok
// socket: a quick ask, a second ask mid-task, "cancel that", a fresh ask
// that completes, and a goodbye.
const evidence = 'work/voice-chaos/evidence';
test.use({ video: { mode: 'on', size: { width: 1280, height: 800 } } });
test('records a chaotic voice session', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await start(page, 1280);
  await page.setViewportSize({ width: 1280, height: 800 });
  await qa(page, () => window.__voiceChaos.holds.set('run of show', null));
  await page.waitForTimeout(800);
  await say(page, 'Make a run of show for the evening.');
  await call(page, 'queue_native_task', 'show', 'r1');
  await page.waitForTimeout(1500);
  await say(page, 'Also draft a welcome email for guests.');
  await call(page, 'queue_native_task', 'email', 'r2');
  await page.waitForTimeout(1500);
  await say(page, 'Actually, cancel that. Stop everything.');
  await call(page, 'stop_native_task', 'stop', 'r3');
  // A real Stop aborts the dispatcher request; the fixture settles it here.
  await qa(page, () => window.__voiceChaos.holds.get('run of show')?.());
  await page.waitForTimeout(1800);
  await say(page, 'Add a task to confirm catering.');
  await call(page, 'queue_native_task', 'catering', 'r4');
  await expect(userBubbles(page)).toHaveCount(4);
  await expect(page.getByText('Done: Add a task to confirm catering.')).toBeAttached();
  await page.waitForTimeout(2000);
  await say(page, 'Thanks, that is all. Bye!');
  await qa(page, () => {
    const grok = window.__grokQA;
    grok.emit({ type: 'response.created', response: { id: 'bye' } });
    grok.emit({ type: 'response.function_call_arguments.done', name: 'end_call', call_id: 'end', response_id: 'bye', arguments: '{}' });
    grok.emit({ type: 'response.done', response: { id: 'bye' } });
  });
  await expect(page.getByRole('button', { name: 'Start voice conversation' })).toBeVisible();
  await page.waitForTimeout(1200);
  const video = page.video();
  await page.close();
  if (video) {
    await mkdir(evidence, { recursive: true });
    await copyFile(await video.path(), `${evidence}/voice-chaos-demo.webm`);
    testInfo.attachments.push({ name: 'demo', path: `${evidence}/voice-chaos-demo.webm`, contentType: 'video/webm' });
  }
});
