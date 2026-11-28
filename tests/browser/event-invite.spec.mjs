import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { installStudio, eventId } from './fixture.mjs';

const hash = process.env.IRSAL_D2_HARNESS
  ? '#guests/' + eventId + '?harness=invite'
  : '#event/' + eventId + '/invite';
const shots = process.env.IRSAL_D2_SHOTS;

async function openInvite(page, setup = {}) {
  await installStudio(page);
  await page.evaluate(
    await readFile(new URL('../fixtures/event-outreach-browser.js', import.meta.url), 'utf8'),
  );
  await page.evaluate((options) => Object.assign(window.__outreachQA, options), setup);
  await page.evaluate((value) => { location.hash = value; }, hash);
  await expect(page.getByRole('heading', { level: 1, name: 'Invite', exact: true })).toBeVisible();
}
const people = (page) => page.getByRole('list', { name: 'People' });
const field = (page) => page.getByRole('textbox', { name: 'Search or paste emails' });
const dialog = (page) => page.getByRole('dialog');
const todayAt = (page, hours, minutes) => page.evaluate(([h, m]) => {
  const date = new Date();
  date.setHours(h, m, 0, 0);
  return 'Today, ' + date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}, [hours, minutes]);

test('Invite counts the selection, mutes invited people and adds pasted emails', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openInvite(page);
  const main = page.getByRole('button', { name: 'Invite people', exact: true });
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
  const priya = people(page).getByRole('listitem').filter({ hasText: 'Priya Shah' });
  await expect(priya).toHaveText('PS' + 'Priya Shah' + 'Invited · ' + (await todayAt(page, 0, 16)));
  await expect(priya.getByRole('checkbox')).toHaveCount(0);
  await expect(people(page).getByRole('checkbox')).toHaveCount(4);

  await page.getByRole('checkbox', { name: /Marco Ruiz/ }).check();
  await expect(page.getByRole('button', { name: 'Invite 1 person', exact: true })).toBeEnabled();
  await page.getByRole('checkbox', { name: /Tomas Berg/ }).check();
  await expect(page.getByRole('button', { name: 'Invite 2 people', exact: true })).toBeEnabled();

  await field(page).fill('new.friend@example.test, Second@Example.test\npriya.shah@example.test');
  await field(page).press('Enter');
  await expect(field(page)).toHaveValue('');
  await expect(page.getByRole('checkbox', { name: 'new.friend@example.test' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'second@example.test' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Invite 4 people', exact: true })).toBeEnabled();

  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'third@example.test\nfourth@example.test');
    document.querySelector('input[aria-label="Search or paste emails"]')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('button', { name: 'Invite 6 people', exact: true })).toBeEnabled();
  await page.getByRole('checkbox', { name: 'fourth@example.test' }).click();
  await expect(page.getByRole('checkbox', { name: 'fourth@example.test' })).toHaveCount(0);

  await field(page).fill('lena');
  await expect(people(page).getByRole('checkbox', { checked: false })).toHaveCount(1);
  await field(page).fill('');
  expect((await new AxeBuilder({ page }).include('.event-product').analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Invite 5 people', exact: true }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Invite 5 people?' })).toBeVisible();
  const reviewed = dialog(page).getByRole('region', { name: 'Recipients' }).getByRole('listitem');
  await expect(reviewed).toHaveCount(5);
  await expect(reviewed.filter({ hasText: 'Marco Ruiz' })).toContainText('marco.ruiz@example.test');
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Invite 5 people', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: '5 invitations are on their way.' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Marco Ruiz/ })).toHaveCount(0);
  await expect(people(page).getByRole('listitem').filter({ hasText: 'Marco Ruiz' })).toContainText('Invited · Today,');
  await expect(page.getByRole('button', { name: 'Invite people', exact: true })).toBeDisabled();
});

test('One invitation uses the singular success line', async ({ page }) => {
  await openInvite(page);
  await page.getByRole('checkbox', { name: /Aisha Bello/ }).check();
  await page.getByRole('button', { name: 'Invite 1 person', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Invite 1 person', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '1 invitation is on its way.' })).toBeVisible();
});

test('A changed guest list on confirm offers a fresh invitation review', async ({ page }) => {
  await openInvite(page, { conflictOnConfirm: true });
  await page.getByRole('checkbox', { name: /Lena Fischer/ }).check();
  await page.getByRole('button', { name: 'Invite 1 person', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Invite 1 person', exact: true }).click();
  await expect(dialog(page).getByRole('heading', { name: 'The guest list changed.' })).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Review again', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Invite 1 person', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '1 invitation is on its way.' })).toBeVisible();
});

test('Invite says first that email is off and offers no invitation it cannot send', async ({ page }) => {
  await openInvite(page, { configured: false });
  await page.getByRole('button', { name: 'Email Off', exact: true }).click();
  await expect(page.getByText(/^Invitations send once the email sender is verified\./)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Invite/ })).toHaveCount(0);
  // The picker still works: the host picks people and copies their addresses to write to them.
  await expect(page.getByRole('button', { name: 'Copy emails', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Marco Ruiz/ }).check();
  await expect(page.getByRole('button', { name: 'Copy 1 email', exact: true })).toBeEnabled();
});

for (const [width, height] of [[1440, 900], [390, 844]]) for (const theme of ['light', 'dark'])
  test(`Invite screenshots ${width} ${theme}`, async ({ page }) => {
    test.skip(!shots, 'Set IRSAL_D2_SHOTS to a folder to capture screenshots.');
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await openInvite(page);
    await page.evaluate((mode) => {
      document.documentElement.dataset.theme = mode;
      document.documentElement.classList.toggle('dark', mode === 'dark');
    }, theme);
    await page.getByRole('checkbox', { name: /Marco Ruiz/ }).check();
    await page.getByRole('checkbox', { name: /Tomas Berg/ }).check();
    await field(page).fill('new.friend@example.test');
    await field(page).press('Enter');
    await page.screenshot({ path: `${shots}/invite-picker-${width}-${theme}.png` });
    await page.getByRole('button', { name: 'Invite 3 people', exact: true }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Invite 3 people?' })).toBeVisible();
    await page.screenshot({ path: `${shots}/invite-review-${width}-${theme}.png` });
    await dialog(page).getByRole('button', { name: 'Invite 3 people', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: '3 invitations are on their way.' })).toBeVisible();
    await page.screenshot({ path: `${shots}/invite-sent-${width}-${theme}.png` });
  });
