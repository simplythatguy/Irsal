import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { installStudio, eventId } from './fixture.mjs';

const hash = process.env.IRSAL_D2_HARNESS
  ? '#guests/' + eventId + '?harness=message'
  : '#event/' + eventId + '/message';
const elsewhere = process.env.IRSAL_D2_HARNESS ? '#guests/' + eventId : '#event/' + eventId;
const shots = process.env.IRSAL_D2_SHOTS;

async function openMessage(page, setup = {}) {
  await installStudio(page);
  await page.evaluate(
    await readFile(new URL('../fixtures/event-outreach-browser.js', import.meta.url), 'utf8'),
  );
  await page.evaluate((options) => Object.assign(window.__outreachQA, options), setup);
  await page.evaluate((value) => { location.hash = value; }, hash);
  await expect(page.getByRole('heading', { level: 1, name: 'Message', exact: true })).toBeVisible();
}
const to = (page) => page.getByRole('combobox', { name: 'To' });
const text = (page) => page.getByRole('textbox', { name: 'Message', exact: true });
const dialog = (page) => page.getByRole('dialog');

async function chooseGroup(page, label) {
  await to(page).click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

async function sendAll(page) {
  await text(page).fill('Doors open at 6 PM. Bring a friend.');
  await page.getByRole('button', { name: 'Send to 42 guests', exact: true }).click();
  await expect(dialog(page).getByRole('heading', { name: 'To 42 guests' })).toBeVisible();
}

test('Message defaults to Going, follows the chosen group and sends the reviewed set', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMessage(page);
  await expect(to(page)).toHaveText(/Going · 42 guests/);
  const main = page.getByRole('button', { name: 'Send to 42 guests', exact: true });
  await expect(main).toBeDisabled();
  // Disabled filled actions are one neutral well with muted ink (docs/DESIGN-SYSTEM.md).
  const look = await main.evaluate((node) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--ds-ink-disabled)';
    node.append(probe);
    const muted = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(node);
    return { opacity: style.opacity, color: style.color, muted };
  });
  expect(look.opacity).toBe('1');
  expect(look.color).toBe(look.muted);
  await to(page).click();
  await expect(page.getByRole('option')).toHaveText([
    'Going · 42 guests', 'Checked in · 12 guests', 'Not checked in · 30 guests', 'Waitlist · 3 guests',
  ]);
  await page.getByRole('option', { name: 'Checked in · 12 guests' }).click();
  await expect(page.getByRole('button', { name: 'Send to 12 guests', exact: true })).toBeVisible();
  await chooseGroup(page, 'Going · 42 guests');
  expect((await new AxeBuilder({ page }).include('.event-product').analyze()).violations).toEqual([]);

  await sendAll(page);
  const review = dialog(page);
  await expect(review.getByText('Doors open at 6 PM. Bring a friend.')).toBeVisible();
  const people = review.getByRole('region', { name: 'Recipients' }).getByRole('listitem');
  await expect(people).toHaveCount(43);
  await expect(people.first()).toContainText('amara.g1@example.test');
  await expect(people.last()).toHaveText(/Walk-in guest\s*No email/);
  const confirmed = await page.evaluate(() => [...window.__outreachQA.batches.values()].at(-1).recipientCount);
  const confirm = review.getByRole('button', { name: 'Send to ' + confirmed + ' guests', exact: true });
  await expect(confirm).toBeEnabled();
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await confirm.click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Sent to 42 guests' })).toBeVisible();
  const status = page.locator('header p');
  await expect(status).toHaveText('42 waiting');
  await expect(status).toHaveText('41 delivered · 1 waiting', { timeout: 12_000 });
  await expect(page.locator('body')).not.toContainText(/\bread\b/i);
  await expect(text(page)).toHaveValue('');
});

test('Cancel closes the review and cancels it on the server', async ({ page }) => {
  await openMessage(page);
  await sendAll(page);
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => [...window.__outreachQA.batches.values()].at(-1).state)).toBe('cancelled');
  await expect(page.getByRole('heading', { level: 1, name: 'Message', exact: true })).toBeVisible();
  await expect(text(page)).toHaveValue('Doors open at 6 PM. Bring a friend.');
});

test('A changed guest list on confirm offers a fresh review', async ({ page }) => {
  await openMessage(page, { conflictOnConfirm: true });
  await sendAll(page);
  await dialog(page).getByRole('button', { name: 'Send to 42 guests' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'The guest list changed.' })).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Review again', exact: true }).click();
  await expect(dialog(page).getByRole('heading', { name: 'To 42 guests' })).toBeVisible();
  expect(await page.evaluate(() => [...window.__outreachQA.batches.values()].map((batch) => batch.state))).toEqual(['cancelled', 'review']);
  await dialog(page).getByRole('button', { name: 'Send to 42 guests' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sent to 42 guests' })).toBeVisible();
});

test('Message says first that email is off and offers no message it cannot send', async ({ page }) => {
  await openMessage(page, { configured: false });
  const off = page.getByRole('button', { name: 'Email Off', exact: true });
  await expect(off).toBeVisible();
  await off.click();
  await expect(page.getByText(/^Messages send once the email sender is verified\./)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Post an update', exact: true })).toHaveAttribute('href', /\/share$/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Send to/ })).toHaveCount(0);
  // The host still writes the message and copies it to send elsewhere.
  await expect(page.getByRole('button', { name: 'Copy message', exact: true })).toBeDisabled();
  await text(page).fill('Doors open at seven.');
  await expect(page.getByRole('button', { name: 'Copy message', exact: true })).toBeEnabled();
  expect((await new AxeBuilder({ page }).include('.event-product').analyze()).violations).toEqual([]);
});

test('While the message field is on screen the composer folds to its conversation button', async ({ page }) => {
  await openMessage(page);
  await expect(text(page)).toBeVisible();
  const row = page.locator('.studio-composer-row');
  await expect(row.getByRole('textbox')).toBeHidden();
  const conversation = row.getByRole('button', { name: /^Conversation/ });
  await expect(conversation).toBeVisible();
  const box = await conversation.boundingBox();
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([52, 52]);
  await page.evaluate((value) => { location.hash = value; }, elsewhere);
  await expect(page.locator('.studio-composer-row').getByRole('textbox')).toBeVisible();
});

for (const [place, away] of [['the event page', elsewhere], ['Home', '#events']])
  test(`An unsent draft survives going to ${place} and back`, async ({ page }) => {
    await openMessage(page);
    await chooseGroup(page, 'Waitlist · 3 guests');
    await text(page).fill('A spot may open up soon.');
    await page.evaluate((value) => { location.hash = value; }, away);
    await expect(page.getByRole('heading', { level: 1, name: 'Message', exact: true })).toBeHidden();
    await page.evaluate((value) => { location.hash = value; }, hash);
    await expect(text(page)).toHaveValue('A spot may open up soon.');
    await expect(to(page)).toHaveText(/Waitlist · 3 guests/);
  });

test('A send that finishes after leaving shows as sent on return', async ({ page }) => {
  await openMessage(page);
  await sendAll(page);
  await page.evaluate(() => {
    const inner = window.fetch;
    window.fetch = async (input, init) => {
      if ((typeof input === 'string' ? input : input.url).endsWith('/confirm')) await new Promise((resolve) => setTimeout(resolve, 600));
      return inner(input, init);
    };
  });
  await dialog(page).getByRole('button', { name: /^Send to \d+ guests$/ }).click();
  await page.evaluate(() => { location.hash = '#events'; });
  await expect(page.getByRole('heading', { level: 1, name: 'Message', exact: true })).toBeHidden();
  await expect.poll(() => page.evaluate(() => [...window.__outreachQA.batches.values()].at(-1).state)).toBe('confirmed');
  await page.evaluate((value) => { location.hash = value; }, hash);
  await expect(page.getByRole('heading', { level: 1, name: 'Sent to 42 guests' })).toBeVisible();
  await expect(text(page)).toHaveValue('');
});

for (const [width, height] of [[1440, 900], [390, 844]]) for (const theme of ['light', 'dark'])
  test(`Message screenshots ${width} ${theme}`, async ({ page }) => {
    test.skip(!shots, 'Set IRSAL_D2_SHOTS to a folder to capture screenshots.');
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    const name = (state) => `${shots}/message-${state}-${width}-${theme}.png`;
    const paint = (value) => page.evaluate((mode) => {
      document.documentElement.dataset.theme = mode;
      document.documentElement.classList.toggle('dark', mode === 'dark');
    }, value);
    await openMessage(page);
    await paint(theme);
    await page.screenshot({ path: name('default') });
    await sendAll(page);
    await page.screenshot({ path: name('review') });
    await dialog(page).getByRole('button', { name: 'Send to 42 guests' }).click();
    await expect(page.locator('header p')).toHaveText('41 delivered · 1 waiting', { timeout: 12_000 });
    await page.screenshot({ path: name('sent') });
  });

for (const [width, height] of [[1440, 900], [390, 844]]) for (const theme of ['light', 'dark'])
  test(`Message disabled sender screenshot ${width} ${theme}`, async ({ page }) => {
    test.skip(!shots, 'Set IRSAL_D2_SHOTS to a folder to capture screenshots.');
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openMessage(page, { configured: false });
    await page.evaluate((mode) => {
      document.documentElement.dataset.theme = mode;
      document.documentElement.classList.toggle('dark', mode === 'dark');
    }, theme);
    await text(page).fill('Doors open at 6 PM.');
    await page.screenshot({ path: `${shots}/message-disabled-${width}-${theme}.png` });
  });
