import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { checkPage } from 'lintapple';
import { eventId, installStudio, screen, expectInViewport } from './fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';

const evidence = 'work/voice-orb';
async function installVoice(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/studio-agent-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => {
    const Peer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Peer {
      constructor(...args) { super(...args); window.__orbPeer = this; }
    };
    window.__orbContexts = [window.__agentQA.audioContext];
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(...args) { super(...args); window.__orbContexts.push(this); }
    };
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      constructor(...args) { super(...args); this.muted = true; }
    };
  });
  await screen(page, '#chat/' + eventId);
}
const appearance = (button) => button.evaluate((element) => {
  const style = getComputedStyle(element);
  return Object.fromEntries(['width', 'height', 'borderRadius', 'background', 'boxShadow', 'transform', 'filter', 'opacity'].map((key) => [key, style[key]]));
});

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    test(`fluid voice orb keeps circular controls and text-mode mic at ${width}px ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 960 });
      await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: theme });
      await installVoice(page);
      await page.evaluate((theme) => {
        document.documentElement.classList.toggle('dark', theme === 'dark');
        document.documentElement.dataset.reduceMotion = 'false';
      }, theme);
      const start = page.getByRole('button', { name: 'Start voice conversation' });
      await expect(start.locator('svg.lucide-mic')).toBeVisible();
      await expect(start.locator('canvas')).toHaveCount(0);
      await start.click();
      const voice = page.getByRole('toolbar', { name: 'Voice conversation' });
      const orb = voice.locator('.studio-voice-orb');
      const canvas = orb.locator('canvas');
      await expect(voice).toHaveAttribute('data-state', 'listening');
      await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
      await expect(orb.locator('svg.lucide-mic')).toHaveCount(0);
      await expectInViewport(orb);
      const normal = await appearance(orb);
      expect(normal.width).toBe(width === 390 ? '72px' : '88px');
      expect(normal.height).toBe(normal.width);
      expect(normal.borderRadius).toBe('50%');
      expect(normal.opacity).toBe('1');
      await orb.hover();
      expect(await appearance(orb)).toEqual(normal);
      await orb.focus();
      await page.keyboard.press('Space');
      await expect(orb).toHaveAttribute('aria-pressed', 'true');
      await expect(voice).toHaveAttribute('data-state', 'muted');
      expect(await page.evaluate(() => window.__agentQA.voiceStream.getAudioTracks()[0].enabled)).toBe(false);
      await page.keyboard.press('Space');
      await expect(voice).toHaveAttribute('data-state', 'listening');
      const report = await checkPage(page, studioUiPolicy(width));
      const relevant = await page.evaluate((findings) => findings.filter((finding) => document.querySelector(finding.selector)?.closest('.studio-voice')), report.findings);
      await mkdir(evidence, { recursive: true });
      await writeFile(`${evidence}/lintapple-${width}-${theme}.json`, JSON.stringify({ relevant, report }, null, 2));
      expect(relevant.filter((finding) => ['accessible-name','aria-reference','control-size','viewport-bounds','horizontal-overflow','text-contrast','control-overlap'].includes(finding.rule))).toEqual([]);
      await page.screenshot({ path: `${evidence}/voice-${width}-${theme}.png` });
      await page.keyboard.press('Escape');
      await expect(voice).toHaveCount(0);
      await expect(start.locator('svg.lucide-mic')).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Message Irsal' })).toBeFocused();
    });
  }
}

test('fluid changes with audio, freezes for both reduced-motion settings and survives graphics loss', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installVoice(page);
  await page.evaluate(() => { document.documentElement.dataset.reduceMotion = 'false'; });
  await page.getByRole('button', { name: 'Start voice conversation' }).click();
  const voice = page.getByRole('toolbar', { name: 'Voice conversation' });
  const canvas = voice.locator('canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  const initial = await canvas.screenshot();
  await page.waitForTimeout(450);
  expect((await canvas.screenshot()).equals(initial)).toBe(false);
  await page.evaluate(async () => {
    const context = window.__agentQA.audioContext;
    await Promise.all(window.__orbContexts.map((item) => item.resume()));
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const output = context.createMediaStreamDestination();
    oscillator.frequency.value = 220;
    gain.gain.value = 0.15;
    oscillator.connect(gain).connect(output);
    oscillator.start();
    window.__orbOutput = { oscillator, gain, output };
    window.__orbPeer.ontrack({ streams: [output.stream], track: output.stream.getAudioTracks()[0] });
  });
  await expect(voice).toHaveAttribute('data-state', 'speaking');
  const energy = () => page.evaluate(() => {
    const gl = document.querySelector('.voice-orb-artwork canvas').getContext('webgl');
    return gl.getUniform(gl.getParameter(gl.CURRENT_PROGRAM), gl.getUniformLocation(gl.getParameter(gl.CURRENT_PROGRAM), 'energy'));
  });
  await expect.poll(energy).toBeGreaterThan(0.2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const osStill = await canvas.screenshot();
  await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(osStill)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => { document.documentElement.dataset.reduceMotion = 'true'; });
  const appStill = await canvas.screenshot();
  await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(appStill)).toBe(true);
  await page.evaluate(() => {
    document.documentElement.dataset.reduceMotion = 'false';
    window.__orbOutput.oscillator.stop();
  });
  await expect(voice).toHaveAttribute('data-state', 'listening');
  await expect.poll(energy).toBeLessThan(0.01);
  await voice.getByRole('button', { name: 'Mute microphone', exact: true }).click();
  const mutedStill = await canvas.screenshot();
  await page.waitForTimeout(250);
  expect((await canvas.screenshot()).equals(mutedStill)).toBe(true);
  await page.evaluate(() => document.querySelector('.voice-orb-artwork canvas').getContext('webgl').getExtension('WEBGL_lose_context').loseContext());
  await expect(canvas).toHaveAttribute('data-renderer', 'fallback');
  await voice.getByRole('button', { name: 'Unmute microphone', exact: true }).click();
  await expect(voice).toHaveAttribute('data-state', 'listening');
  await page.keyboard.press('Escape');
  await expect(voice).toHaveCount(0);
  expect(await page.evaluate(() => window.__agentQA.voiceStream.getAudioTracks()[0].readyState)).toBe('ended');
});
