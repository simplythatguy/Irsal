import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

async function expectKeyboardTooltip(page, control, label) {
  await expect(control).toBeVisible();
  await page.keyboard.press('Tab');
  await control.focus();
  await expect(control).toBeFocused();
  const tooltip = page.getByRole('tooltip', { name: label, exact: true });
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveAttribute(
    'id',
    await control.getAttribute('data-ui-tooltip'),
  );
}

test('Event page short link is a named row that opens the link editor from the keyboard', async ({ page }) => {
  await installStudio(page);
  await page.evaluate((id) => {
    window.__operationsQA.registrations.set(id, {
      eventId: id,
      revision: 1,
      slug: 'long-table',
      state: 'open',
      capacity: null,
      registered: 0,
      snapshot: { title: 'The Long Table' },
      designRevision: null,
      updatedAt: new Date().toISOString(),
    });
  }, eventId);
  await screen(page, '#guests/' + eventId + '?view=form');
  // The link editor is a labelled value row, so it needs no icon tooltip.
  const link = page.getByRole('button', { name: /^Short link/ });
  await expect(link).toBeEnabled();
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Canvas utilities and format tabs retain keyboard behavior with tooltips', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#design/' + eventId);
  for (const name of [
    'Next poster',
    'Add comment point',
    'Select rectangle to comment',
    'View poster full screen',
  ]) {
    const control = page.getByRole('button', { name, exact: true });
    await expectKeyboardTooltip(page, control, name);
    await expect(control).toHaveAttribute('data-slot', 'button');
  }
  const rectangle = page.getByRole('button', {
    name: 'Select rectangle to comment',
    exact: true,
  });
  await rectangle.focus();
  await page.keyboard.press('Enter');
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'New size', exact: true }).click();
  const instagram = page.getByRole('tab', { name: 'Instagram', exact: true });
  await expectKeyboardTooltip(page, instagram, 'Instagram');
  await expect(instagram).toHaveAttribute('data-slot', 'tabs-trigger');
  await page.keyboard.press('ArrowRight');
  const whatsapp = page.getByRole('tab', { name: 'WhatsApp', exact: true });
  await expect(whatsapp).toBeFocused();
  await expect(
    page.getByRole('tooltip', { name: 'WhatsApp', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(whatsapp).toHaveAttribute('aria-selected', 'true');
});

test('Saved pin utilities expose labels and preserve their nested popup actions', async ({
  page,
}) => {
  await installStudio(page);
  await page.evaluate(() => {
    window.__eventQA.savedPins.push({
      id: '10000000-0000-4000-8000-000000000080',
      organizationId: '10000000-0000-4000-8000-000000000001',
      teamId: null,
      label: 'Garden Hall',
      address: { label: 'Garden Hall, Edmonton', lat: 53.54, lng: -113.49 },
      lat: 53.54,
      lng: -113.49,
      revision: 1,
      updatedAt: new Date().toISOString(),
    });
  });
  await screen(page, '#settings/organizations/10000000-0000-4000-8000-000000000001/brand');
  await page.getByRole('button', { name: 'Saved places', exact: true }).click();
  const saved = page.getByRole('button', { name: 'Saved pins', exact: true });
  await expectKeyboardTooltip(page, saved, 'Saved pins');
  await page.keyboard.press('Enter');
  const edit = page.getByRole('button', {
    name: 'Edit saved pin Garden Hall',
    exact: true,
  });
  await expectKeyboardTooltip(page, edit, 'Edit saved pin Garden Hall');
  await expect(edit).toHaveAttribute('data-slot', 'button');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog', { name: 'Edit saved pin', exact: true }),
  ).toBeVisible();
});

test('Fullscreen minimize tooltip stays inside the overlay and restores keyboard focus', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await screen(page, '#design/' + eventId);
  const expand = page.getByRole('button', {
    name: 'View poster full screen',
    exact: true,
  });
  await expand.focus();
  await page.keyboard.press('Enter');
  const fullscreen = page.getByRole('dialog', {
    name: 'Fullscreen poster',
    exact: true,
  });
  await expect(fullscreen).toBeVisible();
  const minimize = fullscreen.getByRole('button', {
    name: 'Minimize poster',
    exact: true,
  });
  await expect(minimize).toBeFocused();
  await expect(
    fullscreen.getByRole('tooltip', {
      name: 'Minimize poster · Escape',
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(fullscreen).toBeHidden();
  await expect(expand).toBeFocused();
});

test('A named select list keeps keyboard selection and returns focus', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#analytics/posts?event=' + eventId);
  const period = page.getByRole('combobox', {
    name: 'Post period',
    exact: true,
  });
  await period.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('listbox', { name: 'Post period', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(period).toBeFocused();
});

for (const width of [390, 1440]) {
  test(`Share's head names Posts in words, with no receipt circles beside the selection, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    await installStudio(page);
    await screen(page, '#publish/' + eventId);
    // Earlier posts live in Manage → Posts; the head carries one labelled link to them, so no
    // status tick sits beside the account choice.
    const posts = page.locator('.share-review-toolbar').getByRole('link', { name: 'Posts', exact: true });
    await expect(posts).toBeVisible();
    await expect(posts).toHaveAttribute('href', /\/manage\/posts/);
    await expect(page.locator('.share-review-toolbar .share-receipt')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Share', exact: true })).toBeVisible();
  });
}
