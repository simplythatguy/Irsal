import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { installStudio, screen } from './fixture.mjs';

const evidence = 'work/attention-dismissal';
async function setup(page) {
  await installStudio(page);
  await page.route('**/api/assets/attention-poster', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="#314749"/><rect x="30" y="30" width="1020" height="1860" fill="none" stroke="#f5eade" stroke-width="12"/><circle cx="540" cy="580" r="330" fill="#d8b889"/><text x="110" y="1120" fill="#fff8ee" font-size="98" font-family="Georgia">Community</text><text x="110" y="1250" fill="#fff8ee" font-size="98" font-family="Georgia">dinner</text><text x="110" y="1710" fill="#fff8ee" font-size="34" font-family="Arial">SIMULATED POSTER</text></svg>',
    }),
  );
  await page.evaluate(() => {
    const post = window.__studioQA.posts[0];
    post.designId = null;
    post.designName = 'Community dinner';
    post.media = [
      {
        id: 'attention-poster',
        kind: 'image',
        name: 'Community dinner poster',
        width: 1080,
        height: 1920,
      },
    ];
    post.error =
      'This event no longer exists. The delivery receipt is retained.';
  });
  await screen(page, '#inbox?view=activity');
}

test('a stale attention receipt can be dismissed without opening or retrying it', async ({
  page,
}) => {
  await setup(page);
  await expect(
    page.getByRole('button', {
      name: 'Dismiss notification for Community dinner',
      exact: true,
    }),
  ).toBeVisible();
  await mkdir(evidence, { recursive: true });
  await page.locator('.overview-attention').scrollIntoViewIfNeeded();
  await page.screenshot({
    path: evidence + '/attention-controls.png',
    animations: 'disabled',
  });
  await page
    .getByRole('button', {
      name: 'Dismiss notification for Community dinner',
      exact: true,
    })
    .click();
  await expect(page.locator('.overview-attention-row')).toHaveCount(0);
  const state = await page.evaluate(() => ({
    posts: window.__studioQA.posts,
    writes: window.__studioQA.writes,
  }));
  expect(state.posts[0].status).toBe('failed');
  expect(state.posts[0].error).toContain('no longer exists');
  expect(state.writes.map((write) => write.body.action)).toEqual(['dismiss']);
  await screen(page, '#inbox?view=activity&layout=calendar');
  await expect(
    page.getByRole('button', { name: /Community dinner/ }).first(),
  ).toBeVisible();
  await screen(page, '#inbox?view=activity');
  await expect(page.locator('.overview-attention-row')).toHaveCount(0);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: evidence + '/dismissed.png' });
});

test('dismissal stays cleared when returning before the save finishes', async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => {
    window.__studioQA.delay = 1800;
  });
  await page
    .getByRole('button', {
      name: 'Dismiss notification for Community dinner',
      exact: true,
    })
    .click();
  await screen(page, '#inbox?view=messages');
  await expect(page.locator('.studio-inbox')).toBeVisible();
  await screen(page, '#inbox?view=activity');
  await expect
    .poll(() =>
      page.evaluate(() => !!window.__studioQA.posts[0].attentionDismissedAt),
    )
    .toBe(true);
  await expect(page.locator('.overview-attention-row')).toHaveCount(0);
});

test('a failed dismissal remains visible and can be retried', async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      if (
        init?.method === 'POST' &&
        (typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.pathname
            : input.url
        ).startsWith('/api/publish/')
      ) {
        window.fetch = original;
        return Response.json(
          { error: 'Dismissal unavailable. Try again.' },
          { status: 503 },
        );
      }
      return original(input, init);
    };
  });
  const dismiss = page.getByRole('button', {
    name: 'Dismiss notification for Community dinner',
    exact: true,
  });
  await dismiss.click();
  await expect(
    page.getByText('Dismissal unavailable. Try again.', { exact: true }),
  ).toBeVisible();
  await expect(dismiss).toBeEnabled();
  await dismiss.click();
  await expect(page.locator('.overview-attention-row')).toHaveCount(0);
});

test('an already deleted receipt can be cleared from a stale attention list', async ({
  page,
}) => {
  await setup(page);
  await expect(page.locator('.overview-attention-row')).toBeVisible();
  await page.evaluate(() => {
    window.__studioQA.posts.shift();
  });
  await page
    .getByRole('button', {
      name: 'Dismiss notification for Community dinner',
      exact: true,
    })
    .click();
  await expect(page.locator('.overview-attention-row')).toHaveCount(0);
  await expect(page.locator('.overview-attention')).toHaveCount(0);
});

for (const width of [320, 1440])
  test(`Inbox notifications fit and can be cleared at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    await setup(page);
    await screen(page, '#events');
    await page.evaluate(async () => {
      const { announceStudio } =
        await import('/components/studio/studio-notices.ts');
      announceStudio(
        'Old event needs attention',
        'error',
        '#plan/missing-event',
      );
      announceStudio('Poster ready', 'success');
    });
    const inbox = page.getByRole('link', {
      name: 'Inbox, unread activity',
      exact: true,
    });
    await expect(inbox).toBeVisible();
    await expect(inbox).not.toContainText(/\d/);
    await inbox.click();
    await expect(page).toHaveURL(/#inbox\?view=activity/);
    const notices = page.getByRole('region', { name: 'Notifications', exact: true });
    await expect(notices).toContainText('Old event needs attention');
    const bounds = await notices.evaluate((panel) => ({
      right: panel.getBoundingClientRect().right,
      buttons: [
        ...panel.querySelectorAll(
          'button[aria-label^="Dismiss notification:"]',
        ),
      ].map((button) => ({
        right: button.getBoundingClientRect().right,
        width: button.getBoundingClientRect().width,
      })),
    }));
    for (const button of bounds.buttons) {
      expect(button.right).toBeLessThanOrEqual(bounds.right + 1);
      expect(button.width).toBeGreaterThanOrEqual(width <= 640 ? 44 : 40);
    }
    await mkdir(evidence, { recursive: true });
    await page.screenshot({
      path: evidence + `/inbox-notices-${width}.png`,
      animations: 'disabled',
    });
    await page
      .getByRole('button', {
        name: 'Dismiss notification: Old event needs attention',
        exact: true,
      })
      .click();
    await expect(notices).not.toContainText('Old event needs attention');
    await expect(notices).toContainText('Poster ready');
    await page
      .getByRole('button', { name: 'Clear notifications', exact: true })
      .click();
    await expect(notices).toHaveCount(0);
  });

for (const [width, height, theme] of [
  [1280, 720, 'light'],
  [1440, 900, 'dark'],
  [768, 600, 'light'],
  [390, 844, 'light'],
  [320, 640, 'dark'],
]) {
  test(`post popup fits at ${width}x${height} ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await setup(page);
    await page.locator('.overview-attention-row').first().click();
    const dialog = page.getByRole('dialog');
    const poster = dialog.getByRole('img', { name: 'Community dinner poster' });
    await expect(poster).toBeVisible();
    await expect
      .poll(() =>
        poster.evaluate((image) => image.complete && image.naturalHeight > 0),
      )
      .toBe(true);
    const layout = await dialog.evaluate((element) => {
      const reader = element.querySelector('.social-delivery-reader');
      const image = element.querySelector('.social-delivery-media img');
      return {
        excess: reader.scrollHeight - reader.clientHeight,
        bottom: image.getBoundingClientRect().bottom,
        dialogBottom: element.getBoundingClientRect().bottom,
        imageFit: getComputedStyle(image).objectFit,
      };
    });
    expect(layout.imageFit).toBe('contain');
    if (width > 640) {
      expect(layout.excess).toBeLessThanOrEqual(1);
      expect(layout.bottom).toBeLessThanOrEqual(layout.dialogBottom);
    } else {
      await dialog
        .getByRole('button', { name: 'Check post status', exact: true })
        .scrollIntoViewIfNeeded();
      await expect(
        dialog.getByRole('button', { name: 'Check post status', exact: true }),
      ).toBeInViewport();
    }
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/popup-${width}-${theme}.png` });
    await dialog
      .getByRole('button', { name: 'Dismiss notification', exact: true })
      .click();
    await expect(
      dialog.getByRole('button', { name: 'Dismiss notification', exact: true }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => window.__studioQA.posts[0].status)).toBe(
      'failed',
    );
  });
}
