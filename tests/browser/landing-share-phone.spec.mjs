import { test, expect } from '@playwright/test';

for (const width of [320, 360, 375, 390, 430]) {
  test(`Share card shows all eight platforms whole at ${width}px`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    try {
      const page = await context.newPage();
      await page.goto('/');
      const card = page.locator('#results');
      await card.scrollIntoViewIfNeeded();
      const row = card.getByRole('list', { name: 'Choose example accounts' });
      await expect(row.getByRole('button')).toHaveCount(8);
      await row
        .locator('img')
        .evaluateAll((images) =>
          Promise.all(images.map((image) => image.decode())),
        );
      const geometry = await row.evaluate((list) => {
        const box = (element) => element.getBoundingClientRect();
        const window = box(list.closest('[class*="share"]'));
        const media = box(list.closest('[class*="media"]'));
        const visible = {
          left: Math.max(window.left, media.left),
          right: Math.min(window.right, media.right),
          top: Math.max(window.top, media.top),
          bottom: Math.min(window.bottom, media.bottom),
        };
        return {
          scrolls: list.scrollWidth > list.clientWidth,
          clipped: [...list.querySelectorAll('button')]
            .map((button) => [button.getAttribute('aria-label'), box(button)])
            .filter(
              ([, icon]) =>
                icon.left < visible.left - 0.5 ||
                icon.right > visible.right + 0.5 ||
                icon.top < visible.top - 0.5 ||
                icon.bottom > visible.bottom + 0.5,
            )
            .map(([name]) => name),
        };
      });
      expect(geometry.clipped, 'platforms cut by the card').toEqual([]);
      expect(geometry.scrolls, 'row scrolls sideways').toBe(false);
    } finally {
      await context.close();
    }
  });
}

test('Share review on a phone reads as one post on one left edge', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await page.goto('/', { waitUntil: 'networkidle' });
    const hero = page.locator('[data-studio-demo]').first();
    await hero.getByRole('button', { name: 'Back', exact: true }).click();
    await hero
      .getByRole('button', { name: /Championship Watch Party/ })
      .click();
    await hero.getByRole('button', { name: 'Share', exact: true }).click();
    await hero.getByRole('button', { name: 'Continue', exact: true }).click();

    const pager = hero.getByRole('group', { name: 'Posts' });
    const card = hero.locator('article');
    await expect(pager).toContainText('1 of 2');
    await expect(card).toContainText('can’t hold a clickable link');
    await card
      .locator('img')
      .evaluate((image) => (image.complete ? null : image.decode()));

    const layout = await hero.evaluate((demo) => {
      const box = (element) => element.getBoundingClientRect();
      const card = demo.querySelector('article');
      const actions = [...demo.querySelectorAll('[aria-hidden="true"]')].find(
        (element) => element.textContent?.startsWith('Skip'),
      );
      const who = demo.querySelector('fieldset').parentElement;
      return {
        lefts: [who, card, actions].map((element) => box(element).left),
        poster: box(card.querySelector('img')).width / box(card).width,
      };
    });
    const [account, post, actions] = layout.lefts;
    expect(
      Math.abs(post - account),
      'card on the account row edge',
    ).toBeLessThan(1);
    expect(
      Math.abs(actions - account),
      'actions on the same edge',
    ).toBeLessThan(1);
    expect(layout.poster, 'poster is not a stamp').toBeGreaterThan(0.55);

    await hero.getByRole('button', { name: 'Next post' }).click();
    await expect(pager).toContainText('2 of 2');
    await expect(hero.getByText('X · Post')).toBeVisible();
    await expect(card).toContainText('northgate.example/e/watch-party?via=');
  } finally {
    await context.close();
  }
});
