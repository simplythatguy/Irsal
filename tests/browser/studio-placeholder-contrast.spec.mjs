import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';
import { measureStudioPlaceholders } from './studio-placeholder-contrast.mjs';

for (const theme of ['light', 'dark']) {
  test(`Studio placeholder contrast on solid surfaces in ${theme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await installStudio(page);
    for (const [hash, ready] of [
      ['#event/' + eventId + '/plan?view=checklist', '.event-product'],
      ['#settings/archived', '.event-settings'],
    ]) {
      await screen(page, hash);
      await expect(page.locator(ready).first()).toBeVisible();
      const samples = await measureStudioPlaceholders(page);
      expect(samples.filter((field) => field.status === 'unsupported')).toEqual(
        [],
      );
      const measured = samples.filter((field) => field.status === 'measured');
      expect(measured.length).toBeGreaterThan(0);
      for (const field of measured)
        expect(
          field.ratio,
          `${theme} ${hash}: ${field.placeholder}`,
        ).toBeGreaterThanOrEqual(4.5);
    }
  });
}

// An off switch is a control, not decoration: its ring reaches 3:1 against the surface (WCAG 1.4.11).
for (const theme of ['light', 'dark']) {
  test(`An off switch reaches 3:1 against its surface in ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
    await installStudio(page);
    await screen(page, '#settings/appearance');
    const off = page.locator('[data-slot="switch"][data-unchecked]').first();
    await expect(off).toBeVisible();
    const ratio = await off.evaluate((node) => {
      const rgb = (value) => {
        const probe = document.createElement('canvas').getContext('2d');
        probe.fillStyle = value;
        probe.fillRect(0, 0, 1, 1);
        return [...probe.getImageData(0, 0, 1, 1).data];
      };
      let surface = node.parentElement;
      while (surface && rgb(getComputedStyle(surface).backgroundColor)[3] === 0) surface = surface.parentElement;
      const back = rgb(getComputedStyle(surface ?? document.body).backgroundColor);
      const front = rgb(getComputedStyle(node).borderTopColor);
      const over = front.slice(0, 3).map((channel, i) => (channel * front[3] + back[i] * (255 - front[3])) / 255);
      const luminance = (color) =>
        color
          .map((channel) => channel / 255)
          .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const [a, b] = [luminance(over), luminance(back.slice(0, 3))].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(3);
  });
}
