import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

test('removing the last Share draft never announces a historical publication', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#publish/' + eventId);
  const account = page.getByRole('button', {
    name: 'Select Instagram account Northstar · Edmonton',
    exact: true,
  });
  await expect(account).toBeVisible();
  await account.click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const remove = page.getByRole('button', {
    name: 'Remove this account and post type',
  });
  await expect(remove).toBeVisible();
  for (let i = 0; i < 8 && (await remove.count()); i++) await remove.click();
  await expect(
    page.getByRole('heading', { name: 'No posts sent' }),
  ).toBeVisible();
  await expect(page.getByText('Live on every account')).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        window.__eventQA.writes.filter((x) => x.path === '/api/publish').length,
    ),
  ).toBe(0);
});

test.describe('touch account identity', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('duplicate-platform circles disclose identity before selection and restore focus', async ({
    page,
  }) => {
    await installStudio(page);
    await screen(page, '#publish/' + eventId);
    const account = page.getByRole('button', {
      name: 'Select Instagram account Northstar · Calgary',
      exact: true,
      includeHidden: true,
    });
    await expect(account).toHaveAttribute('aria-pressed', 'false');
    await account.tap();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: 'Northstar · Calgary' }),
    ).toBeVisible();
    await expect(account).toHaveAttribute('aria-pressed', 'false');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(account).toBeFocused();
    await expect(account).toHaveAttribute('aria-pressed', 'false');
    await account.tap();
    await dialog
      .getByRole('button', { name: 'Select account', exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(account).toHaveAttribute('aria-pressed', 'true');
  });
});

test('Monitoring requests event scope and a literal search in its cache URL', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#analytics/posts?event=' + eventId);
  const search = page.getByRole('textbox', { name: 'Search event posts' });
  await expect(search).toBeVisible();
  await search.fill('weekend_%');
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__eventQA.reads.filter((x) =>
          x.startsWith('/api/social/analytics'),
        ),
      ),
    )
    .toContainEqual(expect.stringContaining('event=' + eventId));
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__eventQA.reads.filter((x) =>
          x.startsWith('/api/social/analytics'),
        ),
      ),
    )
    .toContainEqual(expect.stringContaining('search=weekend_%25'));
});
