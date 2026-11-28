import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { runStudioAgent } from '../../lib/studio-agent.ts';
import { canvasesFor } from '../../lib/canvases.ts';
import { eventId, installStudio, screen } from './fixture.mjs';

const phrase = 'No, just think of a whole new idea and make it';
const evidenceDirectory = process.env.IRSAL_NEW_IDEA_EVIDENCE ? resolve(process.env.IRSAL_NEW_IDEA_EVIDENCE) : null;
const evidenceWidth = process.env.IRSAL_NEW_IDEA_EVIDENCE_WIDTH === '390' ? 390 : 1440;
test.use({ video: evidenceDirectory ? { mode: 'on', size: { width: evidenceWidth, height: evidenceWidth === 390 ? 844 : 960 } } : 'off' });
const response = text => Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }] });

async function installNewIdea(page, blank) {
  await installStudio(page);
  await page.exposeFunction('__newIdeaNativeBridge', async ({ input, event }) => runStudioAgent(input, {
    ownerId: 'fixture-only', event,
    env: { OPENAI_API_KEY: 'fixture-only', WORKOS_COOKIE_PASSWORD: 'fixture-only-signing-secret-longer-than-32-characters' },
    request: async (url, init) => {
      expect(url).toBe('https://api.openai.com/v1/responses');
      const body = JSON.parse(init.body);
      const outputs = body.input.filter(item => item.type === 'function_call_output');
      if (outputs.length) {
        const result = JSON.parse(outputs.at(-1).output);
        return response(result.status === 'accepted' ? 'The new idea was accepted for generation.' : 'The native operation returned: ' + result.summary);
      }
      return Response.json({ status: 'completed', output: [{ type: 'function_call', name: 'generate_poster', call_id: 'fixture-new-idea', arguments: JSON.stringify({ mode: 'new_idea', instruction: phrase, sourceCanvasId: null, format: null }) }] });
    },
  }));
  await page.evaluate(await readFile(new URL('../fixtures/studio-agent-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(blank => { window.__newIdeaFixtureBlank = blank; }, blank);
  await page.evaluate(await readFile(new URL('../fixtures/studio-new-idea-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => window.__newIdeaFixtureReady);
}

for (const width of [1440, 390]) {
  test.describe(`${width}px viewport`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 960 } });
  for (const blank of [true, false]) {
    for (const source of ['typed', 'voice']) {
      test(`exact new-idea request generates from ${blank ? 'blank' : 'existing'} posters through ${source} at ${width}px`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
        await installNewIdea(page, blank);
        await screen(page, '#chat/' + eventId);
        const initial = await page.evaluate(eventId => structuredClone(window.__eventQA.events.get(eventId)), eventId);
        if (source === 'voice') {
          await page.getByRole('button', { name: 'Start voice conversation' }).click();
          await expect(page.getByRole('toolbar', { name: 'Voice conversation' })).toHaveAttribute('data-state', 'listening');
          await page.evaluate(phrase => window.__agentQA.transcript(phrase), phrase);
        } else {
          await page.getByRole('textbox', { name: 'Message Irsal' }).fill(phrase);
          await page.getByRole('button', { name: 'Send message', exact: true }).click();
        }
        await expect.poll(() => page.evaluate(() => window.__newIdeaQA.generationBodies.length)).toBe(1);
        await expect.poll(() => page.evaluate(() => window.__newIdeaQA.nativeResults.some(result => result.status === 'accepted'))).toBe(true);
        const submitted = await page.evaluate(() => ({ bodies: window.__newIdeaQA.generationBodies, commands: window.__newIdeaQA.commands, results: window.__newIdeaQA.nativeResults, bridge: window.__newIdeaQA.modelBridge }));
        expect(submitted.bridge).toBe(true);
        expect(submitted.bodies).toHaveLength(1);
        expect(submitted.bodies[0]).toMatchObject({ brief: phrase, newIdea: true });
        expect(submitted.commands).toHaveLength(1);
        expect(submitted.commands[0].args).toEqual({ mode: 'new_idea', instruction: phrase, sourceCanvasId: null, format: null });
        const accepted = submitted.results.find(result => result.status === 'accepted');
        expect(accepted.receiptIds).toEqual([submitted.bodies[0].job.requestId]);
        await expect(page.getByRole('log', { name: 'Conversation' })).toContainText(phrase);
        await expect(page.getByRole('log', { name: 'Conversation' })).not.toContainText(/choose the source poster|selected source poster|pick a source poster/i);
        await expect.poll(() => page.evaluate(() => [...window.__eventQA.jobs.values()].filter(job => job.acknowledged).length), { timeout: 15000 }).toBe(1);
        const completed = await page.evaluate(eventId => ({ event: window.__eventQA.events.get(eventId), jobs: [...window.__eventQA.jobs.values()] }), eventId);
        expect(completed.jobs).toHaveLength(1);
        expect(completed.jobs[0].status).toBe('succeeded');
        const completedPosters = canvasesFor(completed.event);
        expect(completedPosters).toHaveLength(blank ? 1 : initial.canvases.length + 1);
        const finished = completedPosters.find(canvas => canvas.id === (completed.event.activeCanvasId ?? 'main'));
        expect(finished.document.layers.some(layer => layer.type === 'image')).toBe(true);
        if (!blank) {
          for (const original of initial.canvases) expect(completed.event.canvases.find(canvas => canvas.id === original.id)).toEqual(original);
        }
        expect(completed.event.messages.filter(message => message.role === 'user' && message.text === phrase)).toHaveLength(1);
        await expect(page).toHaveURL(new RegExp('#event/' + eventId + '\\?chat=open$'));
        if (evidenceDirectory && source === 'voice' && !blank) {
          const spoken = 'I’ve started a whole new idea for this event.';
          await page.evaluate(spoken => window.__agentQA.channel.onmessage({ data: JSON.stringify({ type: 'session.output_transcript.delta', event_id: crypto.randomUUID(), delta: spoken, start_ms: 6000, end_ms: 6800 }) }), spoken);
          const conversation = page.getByRole('log', { name: 'Conversation' });
          await expect(conversation.locator('.event-chat-message.assistant').filter({ hasText: spoken })).toHaveCount(1);
          const taskResult = page.locator('details.agent-tool').filter({ has: page.locator('summary', { hasText: 'Task result' }) });
          await expect(taskResult).toHaveCount(1);
          await expect(taskResult).not.toHaveAttribute('open');
          await expect(conversation).toContainText(phrase);
          await expect(page.getByRole('toolbar', { name: 'Voice conversation' })).toBeVisible();
          await mkdir(evidenceDirectory, { recursive: true });
          if (width === 390) await page.screenshot({ path: resolve(evidenceDirectory, 'new-idea-voice-390-output.png') });
          await conversation.locator('.event-chat-message.user').filter({ hasText: phrase }).evaluate(element => element.scrollIntoView({ block: 'start' }));
          await page.screenshot({ path: resolve(evidenceDirectory, `new-idea-voice-${width}.png`) });
        }
        expect(errors).toEqual([]);
        if (source === 'voice') await page.getByRole('button', { name: 'Close voice and return to typing' }).click();
        if (evidenceDirectory && source === 'voice' && !blank) {
          const video = page.video();
          await page.close();
          await video.saveAs(resolve(evidenceDirectory, `new-idea-voice-${width}.webm`));
        }
      });
    }
  }
  });
}
