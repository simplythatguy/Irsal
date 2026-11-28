import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']]) {
  test(`voice prepares cold subviews without flashing loading screens at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await page.emulateMedia({ colorScheme });
    await installStudio(page);
    for (const name of ['organizer-ui-browser.js', 'studio-agent-browser.js'])
      await page.evaluate(await readFile(new URL('../fixtures/' + name, import.meta.url), 'utf8'));
    await screen(page, '#chat/' + eventId);
    await page.getByRole('button', { name: 'Start voice conversation' }).click();
    const voice = page.getByRole('toolbar', { name: 'Voice conversation' });
    await expect(voice).toHaveAttribute('data-state', 'listening');
    await page.evaluate(() => {
      const request = window.fetch;
      window.fetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        if (/\/api\/events\/[^/]+\/(plan|registration|guests|ticketing)(\?|$)/.test(url) && (!init.method || init.method === 'GET'))
          await new Promise(resolve => setTimeout(resolve, 350));
        return request(input, init);
      };
      window.__voiceNavigationFixtureCall = ({ input }) => ({ destination: input.text.includes('outline') ? 'plan.run-of-show' : input.text.includes('notes') ? 'plan.notes' : 'guests.form.questions' });
      window.__originalVoiceControls = document.querySelector('[aria-label="Voice conversation"]');
      window.__loadingFrames = [];
      window.__recordLoading = true;
      const frame = () => {
        if (!window.__recordLoading) return;
        const visible = [...document.querySelectorAll('.event-product-scroll [data-loading-spinner]')]
          .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
          .map(el => el.getAttribute('aria-label'));
        if (visible.length) window.__loadingFrames.push({ hash: location.hash, visible });
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    for (const [text, place, action] of [['Take me to the outline of the event', page.getByRole('tab', { name: 'Run of show', exact: true }), 'Add item'], ['Open event notes', page.getByRole('tab', { name: 'Notes', exact: true }), page.getByRole('textbox', { name: 'Event notes and reflection', exact: true })], ['Open the RSVP form settings', page.getByRole('heading', { name: 'Questions', level: 1, exact: true }), 'Add question']]) {
      await page.evaluate(text => window.__agentQA.transcript(text), text);
      if (action === 'Add question') await expect(place).toBeVisible();
      else await expect(place).toHaveAttribute('aria-selected', 'true');
      await expect(typeof action === 'string' ? page.getByRole('button', { name: action, exact: true }) : action).toBeVisible();
      await expect(voice).toHaveAttribute('data-state', 'listening');
    }
    const result = await page.evaluate(() => {
      window.__recordLoading = false;
      return {
        loadingFrames: window.__loadingFrames,
        sameControls: document.querySelector('[aria-label="Voice conversation"]') === window.__originalVoiceControls,
        microphone: window.__agentQA.voiceStream.getAudioTracks()[0].readyState,
      };
    });
    expect(result.loadingFrames).toEqual([]);
    expect(result.sameControls).toBe(true);
    expect(result.microphone).toBe('live');
    await voice.getByRole('button', { name: 'Close voice and return to typing' }).click();
  });
}
