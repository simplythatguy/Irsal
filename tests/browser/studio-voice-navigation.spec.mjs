import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

async function installNavigation(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(await readFile(new URL('../fixtures/studio-agent-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => {
    window.__voiceNavigationFixtureCall = ({ input }) => ({ destination: ({
      'Take me to the outline of the event': 'plan.run-of-show',
      'Open the budget screen': 'plan.budget',
      'Open the RSVP form': 'guests.form',
      'Open check-in': 'guests.check-in',
      'Take me to Overview': 'overview',
    })[input.text] ?? 'none' });
  });
}

for (const width of [1440, 390]) {
  test(`voice opens exact Plan and Guests subviews while native work continues at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await installNavigation(page);
    await screen(page, '#chat/' + eventId);
    await page.getByRole('button', { name: 'Start voice conversation' }).click();
    const voice = page.getByRole('toolbar', { name: 'Voice conversation' });
    await expect(voice).toHaveAttribute('data-state', 'listening');
    await page.evaluate(() => window.__agentQA.transcript('Review the plan and guest list'));
    await expect.poll(() => page.evaluate(() => window.__agentQA.requests.some(r => r.kind === 'child_start'))).toBe(true);
    await screen(page, '#event/' + eventId + '/plan?view=checklist');
    await expect(page.getByRole('tab', { name: 'Checklist', exact: true })).toHaveAttribute('aria-selected', 'true');
    const nativeStarts = await page.evaluate(() => window.__agentQA.requests.filter(r => r.kind === 'start').length);
    await page.evaluate(() => window.__agentQA.transcript('Take me to the outline of the event'));
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/plan\\?view=run-of-show$'));
    await expect(page.getByRole('tab', { name: 'Run of show', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(voice).toHaveAttribute('data-state', 'listening');
    await page.evaluate(() => window.__agentQA.transcript('Open the budget screen'));
    await expect(page.getByRole('tab', { name: 'Budget', exact: true })).toHaveAttribute('aria-selected', 'true');
    await screen(page, '#event/' + eventId + '/plan');
    await expect(page.getByRole('tab', { name: 'Budget', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page.getByRole('tab', { name: 'Budget', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page.getByRole('tab', { name: 'Run of show', exact: true })).toHaveAttribute('aria-selected', 'true');
    const eventPageSettings = page.getByRole('heading', { name: 'Event page', level: 1, exact: true });
    await page.evaluate(() => window.__agentQA.transcript('Open the RSVP form'));
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/manage/page$'));
    await expect(eventPageSettings).toBeVisible();
    await page.evaluate(() => window.__agentQA.transcript('Open check-in'));
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '/guests\\?mode=scan$'));
    await expect(page.getByRole('group', { name: 'Guests view' }).getByRole('button', { name: 'Scan', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: 'Scan tickets' }).getByRole('button', { name: 'Start camera', exact: true })).toBeVisible();
    await page.goBack();
    await expect(eventPageSettings).toBeVisible();
    await page.evaluate(() => window.__agentQA.transcript('Take me to Overview'));
    await expect(page).toHaveURL(/#events$/);
    await expect(voice).toBeVisible();
    await expect(voice.getByRole('button', { name: 'Close voice and return to typing' })).toBeVisible();
    const state = await page.evaluate(() => ({ track: window.__agentQA.voiceStream.getAudioTracks()[0].readyState, starts: window.__agentQA.requests.filter(r => r.kind === 'start').length, navigation: window.__agentQA.navigationRequests.map(r => r.text) }));
    expect(state.track).toBe('live');
    expect(state.starts).toBe(nativeStarts);
    expect(state.navigation).toContain('Take me to the outline of the event');
    expect(errors).toEqual([]);
    await voice.getByRole('button', { name: 'Close voice and return to typing' }).click();
    await expect(voice).toHaveCount(0);
  });
}
