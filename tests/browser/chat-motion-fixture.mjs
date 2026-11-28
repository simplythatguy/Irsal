import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

export const reply = (n) =>
  `Reply ${n}. ` +
  'Here is a longer answer so the conversation grows past the viewport. '.repeat(
    4,
  );

export async function install(page) {
  await installStudio(page);
  await page.evaluate(
    await readFile(
      new URL('../fixtures/studio-agent-browser.js', import.meta.url),
      'utf8',
    ),
  );
  await page.evaluate(() => {
    let count = 0;
    window.__chatMotionHold = null;
    window.__agentFixtureCall = async ({ input }) => {
      if (input.kind !== 'start') throw Error('Unexpected motion fixture call.');
      count++;
      if (window.__chatMotionHold)
        await new Promise((resolve) => {
          window.__chatMotionRelease = resolve;
        });
      return {
        status: 'completed',
        text:
          `Reply ${count}. ` +
          'Here is a longer answer so the conversation grows past the viewport. '.repeat(
            4,
          ),
        canvasIds: [],
        backgroundWork: false,
      };
    };
  });
  await screen(page, '#chat/' + eventId);
}
export async function send(page, text) {
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  const button = page.getByRole('button', { name: 'Send message', exact: true });
  await composer.fill(text);
  await expect(button).toBeEnabled();
  await button.click();
}
export const distance = (page) =>
  page.evaluate(() => {
    const node = document.querySelector('.event-chat-scroll');
    return node.scrollHeight - node.scrollTop - node.clientHeight;
  });
