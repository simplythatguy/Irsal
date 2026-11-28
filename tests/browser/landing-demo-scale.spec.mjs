import { test, expect } from '@playwright/test';

for (const width of [834, 1024, 1200, 1279]) {
  test(`The tablet landing demo stays proportional without enlarging its UI at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const demo = page.locator('#try [data-studio-demo]');
    const geometry = await demo.evaluate(root => {
      const frame = root.firstElementChild;
      const box = root.getBoundingClientRect();
      const poster = root.querySelector('[aria-label="Open poster"]').getBoundingClientRect();
      const dock = root.querySelector('[class*="dock_"]').getBoundingClientRect();
      return { ratio: box.width / box.height, scale: frame.getBoundingClientRect().width / frame.offsetWidth,
        posterShare: poster.width / box.width, posterBottom: poster.bottom, dockTop: dock.top };
    });
    expect(geometry.ratio).toBeCloseTo(1.6, 2);
    expect(geometry.scale).toBeLessThanOrEqual(1.001);
    expect(geometry.posterShare).toBeLessThan(0.36);
    expect(geometry.posterBottom).toBeLessThanOrEqual(geometry.dockTop + 1);

    await demo.getByRole('button', { name: 'Open poster', exact: true }).click();
    const canvas = await demo.locator('[data-screen="poster"]').evaluate(content => {
      const image = content.querySelector('figure img').getBoundingClientRect();
      const dock = content.querySelector('[class*="dock_"]').getBoundingClientRect();
      const pane = content.getBoundingClientRect();
      return { imageTop: image.top, imageBottom: image.bottom, paneTop: pane.top, dockTop: dock.top };
    });
    expect(canvas.imageTop).toBeGreaterThanOrEqual(canvas.paneTop);
    expect(canvas.imageBottom).toBeLessThanOrEqual(canvas.dockTop + 1);
  });
}
