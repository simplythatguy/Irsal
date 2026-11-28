import { test, expect } from '@playwright/test';

for (const width of [320, 390, 768, 1440]) {
  test(`Explore navigation matches the public header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/events');
    const header = page.locator('.event-directory .public-event-brand');
    await expect(header.getByRole('link', { name: 'Irsal home', exact: true })).toBeVisible();
    await expect(header.getByRole('link')).toHaveCount(1);
    const geometry = await header.evaluate(element => {
      const brand = element.querySelector('a[aria-label="Irsal home"]');
      const title = document.querySelector('.discovery-intro h1');
      const controls = [...element.querySelectorAll('a')].map(a => a.getBoundingClientRect().toJSON()).filter(r => r.width && r.height);
      return {
        wordmarkSize: parseFloat(getComputedStyle(element.querySelector('.public-event-wordmark')).fontSize),
        leftDifference: Math.abs(brand.getBoundingClientRect().left - title.getBoundingClientRect().left),
        controls,
        viewport: innerWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(geometry.wordmarkSize).toBe(20);
    expect(geometry.leftDifference).toBeLessThan(1);
    expect(geometry.overflow).toBe(0);
    for (let index = 0; index < geometry.controls.length; index++) {
      const control = geometry.controls[index];
      expect(control.left).toBeGreaterThanOrEqual(0);
      expect(control.right).toBeLessThanOrEqual(geometry.viewport);
      expect(control.height).toBeGreaterThanOrEqual(44);
      if (index) expect(control.left).toBeGreaterThanOrEqual(geometry.controls[index - 1].right);
    }
  });
}
