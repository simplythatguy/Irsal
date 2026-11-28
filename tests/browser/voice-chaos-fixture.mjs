import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

export async function start(
  page,
  width = 1440,
  { simulated = true, prepare } = {},
) {
  await page.setViewportSize({ width, height: 900 });
  await installStudio(page);
  for (const file of ['studio-agent-browser.js', 'studio-grok-browser.js'])
    await page.evaluate(
      await readFile(new URL('../fixtures/' + file, import.meta.url), 'utf8'),
    );
  if (simulated) await page.evaluate(() => {
    const chaos = (window.__voiceChaos = { starts: [], holds: new Map() });
    // Each native request completes with a short summary unless held.
    window.__agentFixtureCall = async ({ input, event }) => {
      if (input.kind !== 'start') throw Error('Unexpected chaos fixture call.');
      const text = event.messages.find(
        (message) => message.id === input.userMessageId,
      ).text;
      chaos.starts.push(text);
      const hold = [...chaos.holds.keys()].find((pattern) =>
        text.toLowerCase().includes(pattern),
      );
      if (hold)
        await new Promise((resolve) => chaos.holds.set(hold, resolve));
      return {
        status: 'completed',
        text: 'Done: ' + text.replace(/[.?!]+$/, '') + '.',
        canvasIds: [],
        backgroundWork: false,
      };
    };
  });
  if (prepare) await prepare();
  await screen(page, '#chat/' + eventId);
  await openVoice(page);
}
// Starts voice and waits for Irsal's tools; answers spoken-result requests
// like the provider unless a test sets __voiceChaos.manualResults.
export async function openVoice(page) {
  const before = await page.evaluate(() => window.__grokQA.sent.length);
  await page.getByRole('button', { name: 'Start voice conversation' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        (before) =>
          window.__grokQA.sent.slice(before).some((event) =>
            event.session?.tools?.some?.(
              (tool) => tool.name === 'queue_native_task',
            ),
          ),
        before,
      ),
    )
    .toBe(true);
  await page.evaluate(() => {
    // A realistic provider answers each spoken-result request.
    const qa = window.__grokQA;
    const send = qa.socket.send.bind(qa.socket);
    let responses = 0;
    qa.socket.send = (raw) => {
      send(raw);
      const event = JSON.parse(raw);
      if (
        !window.__voiceChaos?.manualResults &&
        event.type === 'response.create' &&
        event.response?.instructions?.startsWith('Tell the organizer')
      ) {
        const id = 'result-' + ++responses;
        setTimeout(() => {
          qa.emit({ type: 'response.created', response: { id } });
          qa.emit({ type: 'response.done', response: { id } });
        }, 250);
      }
    };
  });
}
export const qa = (page, script, ...args) =>
  page.evaluate(script, ...args);
export const say = (page, text) =>
  qa(page, (text) => {
    window.__grokQA.emit({ type: 'input_audio_buffer.speech_started' });
    window.__grokQA.emit({ type: 'input_audio_buffer.speech_stopped' });
    window.__grokQA.spoken(text);
  }, text);
export const call = (page, name, callId, responseId) =>
  qa(page, ({ name, callId, responseId }) => {
    const grok = window.__grokQA;
    grok.emit({ type: 'response.created', response: { id: responseId } });
    grok.emit({
      type: 'response.function_call_arguments.done',
      name,
      call_id: callId,
      response_id: responseId,
      arguments: JSON.stringify({ request: 'model wording is never used' }),
    });
    grok.emit({ type: 'response.done', response: { id: responseId } });
  }, { name, callId, responseId });
export const outputs = (page) =>
  qa(page, () =>
    Object.fromEntries(
      window.__grokQA.sent
        .filter((event) => event.item?.type === 'function_call_output')
        .map((event) => [event.item.call_id, JSON.parse(event.item.output)]),
    ),
  );
export const spoken = (page) =>
  qa(page, () =>
    window.__grokQA.sent
      .filter((event) =>
        event.response?.instructions?.startsWith('Tell the organizer'),
      )
      .map((event) => event.response.instructions.split('Result: ')[1]),
  );
// Only voice bubbles: the fixture event already has typed history.
export const userBubbles = (page) =>
  page
    .getByRole('region', { name: 'Event conversation' })
    .locator('.event-chat-message.user')
    .filter({ has: page.getByLabel('Voice message') });
