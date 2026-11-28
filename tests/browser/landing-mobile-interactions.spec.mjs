import { test, expect } from '@playwright/test';

for (const width of [320, 390, 430, 820]) {
  test(`Landing touch interactions release and scroll at ${width}px`, async ({
    browser,
    baseURL,
  }, testInfo) => {
    const height = width === 320 ? 640 : width === 820 ? 1180 : 844;
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
    });
    try {
      const page = await context.newPage();
      const requests = [];
      const errors = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/api/'))
          requests.push(request.url());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/');
      const hero = page.locator('#try [data-studio-demo]');
      await hero.scrollIntoViewIfNeeded();
      await expect(hero).toBeVisible();
      await hero
        .locator('img')
        .first()
        .evaluate((image) => image.decode());
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState('networkidle');
      // Phones use Studio's phone layout; tablets keep the desktop 16:10 frame.
      const phone = width < 700;
      const frame = await hero.boundingBox();
      expect(
        Math.abs(frame.width - frame.height * (phone ? 390 / 720 : 1.6)),
      ).toBeLessThan(1);
      await expect(hero.getByRole('navigation')).toHaveCount(0);
      const bar = hero.locator('[class*="topBar"]');
      const up = hero
        .getByRole('button', { name: /^(Home|Back)$/ })
        .locator('visible=true');
      const openEvent = async (title) => {
        const row = hero.getByRole('button', { name: new RegExp(title) });
        for (let i = 0; i < 3 && !(await row.count()); i++)
          await up.first().tap();
        await row.tap();
      };
      await hero.getByRole('button', { name: /Food trucks open/ }).tap();
      await expect(hero.locator('[data-screen]')).toHaveAttribute(
        'data-screen',
        'plan',
      );
      await hero.getByRole('button', { name: 'Checklist' }).tap();
      const board = hero.locator('[class*="board"]');
      const card = hero.locator('[data-task="reminder"]');
      const cdp = await context.newCDPSession(page);
      const touch = (type, x = 0, y = 0) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
        });
      const point = async (locator) => {
        await locator.evaluate((element) =>
          element.scrollIntoView({
            block: 'center',
            inline: 'nearest',
            behavior: 'instant',
          }),
        );
        const box = await locator.boundingBox();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      let from = await point(card);
      const beforeSwipe = await page.evaluate(() => scrollY);
      await cdp.send('Input.synthesizeScrollGesture', {
        x: Math.round(from.x),
        y: Math.round(from.y),
        yDistance: -160,
        gestureSourceType: 'touch',
        speed: 800,
      });
      await expect
        .poll(() => page.evaluate(() => scrollY))
        .toBeGreaterThan(beforeSwipe + 80);
      await expect(
        hero.locator('[data-column="todo"] [data-task="reminder"]'),
      ).toHaveCount(1);
      await expect(board).not.toHaveAttribute('data-dragging');

      // A tablet shows all three columns; a phone scrolls the board sideways.
      const fits = await board.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      );
      expect(fits).toBe(!phone);

      // A second drag proves that touchend released the remounted card.
      for (const destination of [phone ? 'doing' : 'done', 'todo']) {
        from = await point(card);
        const beforeDrag = await page.evaluate(() => scrollY);
        const column = await hero
          .locator(`[data-column="${destination}"]`)
          .boundingBox();
        const bounds = await board.boundingBox();
        const x = Math.min(
          column.x + column.width / 2,
          bounds.x + bounds.width - 24,
        );
        await touch('touchStart', from.x, from.y);
        await page.waitForTimeout(270);
        await expect(board).toHaveAttribute('data-dragging');
        for (let step = 1; step <= 12; step++) {
          await touch('touchMove', from.x + ((x - from.x) * step) / 12, from.y);
          await page.waitForTimeout(16);
        }
        await expect
          .poll(() =>
            hero
              .locator(`[data-column="${destination}"] [data-task="reminder"]`)
              .count(),
          )
          .toBe(1);
        await touch('touchEnd');
        await expect(board).not.toHaveAttribute('data-dragging');
        await expect(hero.locator('[data-task]')).toHaveCount(7);
        expect(await page.evaluate(() => scrollY)).toBe(beforeDrag);
      }

      // Keyboard moves keep the focused task visible inside the board.
      await hero.locator('[data-task="cards"] button').first().focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      const moved = hero.locator('[data-column="done"] [data-task="cards"]');
      await expect(moved.locator('button').first()).toBeFocused();
      await expect
        .poll(() =>
          moved.evaluate((element) => {
            const cardRect = element.getBoundingClientRect();
            const boardRect = element
              .closest('[class*="board"]')
              .getBoundingClientRect();
            return (
              cardRect.left >= boardRect.left - 1 &&
              cardRect.right <= boardRect.right + 1
            );
          }),
        )
        .toBe(true);

      if (width === 390) {
        // A crowded column must support dragging from its bottom to its top.
        const ids = await hero
          .locator('[data-task]')
          .evaluateAll((elements) =>
            elements.map((element) => element.dataset.task),
          );
        for (const id of ids) {
          await hero.locator(`[data-task="${id}"] button`).first().focus();
          await page.keyboard.press('ArrowRight');
          await page.keyboard.press('ArrowRight');
        }
        const done = hero.locator('[data-column="done"]');
        await expect(done.locator('[data-task]')).toHaveCount(7);
        const lastId = await done
          .locator('[data-task]')
          .last()
          .getAttribute('data-task');
        const last = hero.locator(`[data-task="${lastId}"]`);
        await last.evaluate(async (element) => {
          await Promise.all(
            element.getAnimations().map((animation) => animation.finished),
          );
        });
        from = await point(last);
        await expect
          .poll(() =>
            page.evaluate(
              ({ x, y }) =>
                document
                  .elementFromPoint(x, y)
                  ?.closest('[data-task]')
                  ?.getAttribute('data-task'),
              from,
            ),
          )
          .toBe(lastId);
        expect(
          await board.evaluate((element) => element.scrollTop),
        ).toBeGreaterThan(100);
        const bounds = await board.boundingBox();
        const y = Math.max(bounds.y, 0) + 4;
        await touch('touchStart', from.x, from.y);
        await page.waitForTimeout(270);
        await expect(board).toHaveAttribute('data-dragging');
        for (let step = 1; step <= 12; step++) {
          await touch('touchMove', from.x, from.y + ((y - from.y) * step) / 12);
          await page.waitForTimeout(16);
        }
        await expect(done.locator('[data-task]').first()).toHaveAttribute(
          'data-task',
          lastId,
        );
        await touch('touchEnd');
        await expect(board).not.toHaveAttribute('data-dragging');
      }

      await openEvent('Championship Watch Party');
      await hero.getByRole('button', { name: 'Share', exact: true }).tap();
      await hero.getByRole('button', { name: 'LinkedIn', exact: true }).tap();
      await expect(
        hero.getByRole('button', { name: 'LinkedIn', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      const platforms = hero.locator('[class*="platforms"]');
      await hero
        .getByRole('button', { name: 'Instagram', exact: true })
        .focus();
      const tooltipFits = await platforms.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const tip = element
          .querySelector('button:focus [class*="tooltip"]')
          .getBoundingClientRect();
        return (
          tip.left >= rect.left &&
          tip.right <= rect.right &&
          tip.top >= rect.top &&
          tip.bottom <= rect.bottom
        );
      });
      expect(tooltipFits).toBe(true);

      await hero
        .getByRole('button', { name: /^Back( to event)?$/ })
        .locator('visible=true')
        .first()
        .tap();
      await openEvent('Welcome Back Night');
      await hero.getByRole('button', { name: 'Check in', exact: true }).tap();
      await hero.getByRole('button', { name: 'List', exact: true }).tap();
      await hero.getByRole('button', { name: /^Maya Chen/ }).tap();
      await hero
        .getByRole('dialog', { name: 'Maya Chen' })
        .getByRole('button', { name: 'Check in', exact: true })
        .tap();
      await expect(hero.getByText('Guest checked in.')).toBeVisible();
      await expect(
        hero.getByRole('button', { name: /^Maya Chen.*Checked in · Now$/ }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBe(0);
      const targets = await bar.evaluate(
        (element, size) =>
          [...element.querySelectorAll('button')]
            .filter((child) => child.getClientRects().length)
            .map((child) => {
              const rect = child.getBoundingClientRect();
              const parent = element.getBoundingClientRect();
              return (
                child.offsetWidth === size &&
                Math.abs(rect.height - rect.width) < 1 &&
                rect.left >= parent.left &&
                rect.right <= parent.right
              );
            }),
        phone ? 44 : 40,
      );
      expect(targets.length).toBeGreaterThan(0);
      expect(targets.every(Boolean)).toBe(true);
      await hero.screenshot({
        path: testInfo.outputPath(`touch-guests-${width}.png`),
      });
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await context.close().catch(() => {});
    }
  });
}
