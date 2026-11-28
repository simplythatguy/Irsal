import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { checkPage } from 'lintapple';
import { eventId, installStudio, screen } from './fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';

const evidence = 'work/grok-tool-activity/evidence';
async function install(page) {
  await installStudio(page);
  for (const file of ['studio-agent-browser.js', 'studio-grok-browser.js'])
    await page.evaluate(await readFile(new URL('../fixtures/' + file, import.meta.url), 'utf8'));
  await screen(page, '#chat/' + eventId);
}

for (const width of [1440, 390]) {
 for (const theme of ['light', 'dark']) {
  test(`typed web research sources and reviewed support call stay in Chat at ${width}px ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ colorScheme: theme });
    await install(page);
    await page.evaluate(theme => document.documentElement.classList.toggle('dark', theme === 'dark'), theme);
    const composer = page.locator('#direction-prompt');
    await composer.fill('Search the web for an event planning guide.');
    await composer.press('Enter');
    const reply = page.locator('.event-chat-message.assistant').filter({ hasText: 'The event guide covers planning permits' });
    await expect(reply).toBeVisible();
    await expect(reply.getByRole('link', { name: 'Event planning guide' })).toHaveAttribute('href', 'https://example.test/event-guide');
    const search = page.locator('details.agent-tool').filter({ has: page.locator('summary', { hasText: 'Searching the web' }) });
    await search.locator('summary').click();
    await expect(search.getByRole('link', { name: 'Event planning guide' })).toBeVisible();
    expect(await page.evaluate(() => window.__grokQA.searches.length)).toBe(1);
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/typed-search-${width}-${theme}.png` });
    await composer.fill('Call team support.');
    await composer.press('Enter');
    const review = page.getByRole('region', { name: 'Review assistant action' });
    await expect(review.getByText(/Open the device's calling app/)).toBeVisible();
    await expect(review.getByText(/\+15551234567/)).toBeVisible();
    const report = await checkPage(page, studioUiPolicy(width));
    const relevant = await page.evaluate(findings => findings.filter(finding => document.querySelector(finding.selector)?.closest('.agent-tool, [aria-label="Review assistant action"]')), report.findings);
    await writeFile(`${evidence}/lintapple-${width}-${theme}.json`, JSON.stringify({ relevant, report }, null, 2));
    expect(relevant.filter(finding => ['accessible-name', 'aria-reference', 'control-size', 'viewport-bounds', 'horizontal-overflow', 'text-contrast', 'control-overlap'].includes(finding.rule))).toEqual([]);
    await page.screenshot({ path: `${evidence}/call-review-${width}-${theme}.png` });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByText('The call was cancelled. No calling app was opened.', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__grokQA.calls.length)).toBe(0);
  });
 }
}

test('configured voice search requests run native research and persist visible sources', async ({ page }) => {
  await install(page);
  await page.getByRole('button', { name: 'Start voice conversation' }).click();
  await expect.poll(() => page.evaluate(() => !!window.__grokQA.socket)).toBe(true);
  await page.evaluate(() => {
    window.__grokQA.spoken('Search the web for an event planning guide.');
    window.__grokQA.tool('web_search', { query: 'This argument does not replace the spoken user request.' }, 'search-voice-one');
  });
  await expect(page.getByText(/Web search requested/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__grokQA.searches.length)).toBe(1);
  await expect(page.locator('summary', { hasText: 'Task result' })).toHaveCount(1);
  await page.locator('summary', { hasText: 'Task result' }).click();
  await expect(page.getByRole('link', { name: 'Event planning guide' }).first()).toBeVisible();
  expect(await page.evaluate(() => window.__grokQA.searches[0].query)).toBe('Search the web for an event planning guide.');
  await page.getByRole('button', { name: 'Close voice and return to typing' }).click();
  await expect(page.getByText(/Web search requested/)).toBeVisible();
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/voice-search.png` });
});

test('a spoken human request opens the exact support call review without trusting provider destinations', async ({ page }) => {
  await install(page);
  await page.getByRole('button', { name: 'Start voice conversation' }).click();
  await expect.poll(() => page.evaluate(() => !!window.__grokQA.socket)).toBe(true);
  await page.evaluate(() => {
    window.__grokQA.spoken('Call team support.');
    window.__grokQA.tool('transfer_call', { destination: '+19999999999' }, 'transfer-voice-one');
  });
  const review = page.getByRole('region', { name: 'Review assistant action' });
  await expect(review.getByText(/Team support.*\+15551234567/)).toBeVisible();
  await expect(review.getByText(/\+19999999999/)).toHaveCount(0);
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__grokQA.sent.filter(event => event.item?.type === 'function_call_output' && event.item.call_id === 'transfer-voice-one').map(event => JSON.parse(event.item.output).status))).toEqual(['result_received']);
  expect(await page.evaluate(() => window.__grokQA.calls.length)).toBe(0);
  await page.getByRole('button', { name: 'Close voice and return to typing' }).click();
});
