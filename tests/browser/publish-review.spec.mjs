import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const evidence = process.env.IRSAL_SHOTS_DIR;

async function openReview(page, { venue = 'Garden Hall' } = {}) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(
    ({ id, venue }) => {
      const event = window.__eventQA.events.get(id);
      event.event = { ...event.event, venue };
      window.__operationsQA.registrations.set(id, {
        eventId: id, revision: 1, slug: 'long-table', publicSlug: null, state: 'draft', capacity: null, registered: 0,
        snapshot: null, designRevision: event.revision, updatedAt: new Date().toISOString(),
      });
    },
    { id: eventId, venue },
  );
  await screen(page, '#event/' + eventId);
  await page.locator('.ep-actions .ep-primary', { hasText: 'Publish' }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('#event-publish-consent') });
  await expect(dialog).toBeVisible();
  return dialog;
}

// Read in the same task as the tick, so a fade from the disabled colour cannot pass for solid.
const publishLook = (button) =>
  button.evaluate((element) => {
    const style = getComputedStyle(element);
    const probe = document.createElement('span');
    probe.style.color = 'var(--studio-brand-fill)';
    element.append(probe);
    const brand = getComputedStyle(probe).color;
    probe.remove();
    return { disabled: element.disabled, background: style.backgroundColor, image: style.backgroundImage, opacity: style.opacity, brand };
  });

for (const scheme of ['light', 'dark'])
  for (const width of [1440, 390])
    test(`Publish is solid blue the moment consent is ticked (${width}, ${scheme})`, async ({ page }) => {
      await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
      await page.emulateMedia({ colorScheme: scheme });
      const dialog = await openReview(page);
      const publish = dialog.getByRole('button', { name: 'Publish', exact: true });
      await expect(publish).toBeDisabled();
      await dialog.getByRole('checkbox', { name: /reviewed these details/ }).check();
      const look = await publishLook(publish);
      expect(look.disabled, 'enabled at once').toBe(false);
      expect(look.background, 'filled with --studio-brand-fill').toBe(look.brand);
      expect(look.image, 'no disabled layer left over').toBe('none');
      expect(look.opacity, 'fully opaque, not fading up').toBe('1');
      if (!evidence) return;
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/publish-review-${width}-${scheme}.png` });
    });

test('When the event cannot publish, the footer says why and Publish stays disabled after consent', async ({ page }) => {
  const dialog = await openReview(page, { venue: '' });
  await dialog.getByRole('checkbox', { name: /reviewed these details/ }).check();
  await expect(dialog.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('status')).toHaveText('Add a place to publish.');
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/publish-review-blocked-1440-light.png` });
});
