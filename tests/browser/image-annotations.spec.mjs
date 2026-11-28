import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

async function openCanvas(page, width) {
  await page.setViewportSize({ width, height: 960 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await installStudio(page);
  await screen(page, '#design/' + eventId);
  await expect(page.locator('html')).toHaveClass(/dark/);
  const layer = page.getByRole('application', {
    name: 'Add a comment to Dinner announcement',
  });
  await expect(layer).toBeVisible();
  return layer;
}

test('desktop point comment opens without losing the Canvas and queues only on Add', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const layer = await openCanvas(page, 1440);
  await layer.click({ position: { x: 60, y: 80 } });
  const editor = page.getByRole('textbox', {
    name: 'Describe changes for this comment',
  });
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(page.locator('.event-canvas-scene')).toBeVisible();
  expect(errors).toEqual([]);
  await editor.fill('Move this heading higher');
  await editor.dispatchEvent('keydown', {
    key: 'Enter',
    code: 'Enter',
    isComposing: true,
  });
  await expect(editor).toBeVisible();
  await editor.dispatchEvent('keydown', {
    key: 'Enter',
    code: 'Enter',
    repeat: true,
  });
  await expect(editor).toBeVisible();
  const add = page.getByRole('button', { name: 'Add comment', exact: true });
  await add.focus();
  await expect(
    page.getByRole('tooltip', { name: 'Add comment to chat', exact: true }),
  ).toBeVisible();
  await add.click();
  await expect(editor).toBeHidden();
  await expect(
    page.getByRole('button', { name: '1 comment', exact: true }),
  ).toBeVisible();
});

for (const width of [1440, 390])
  test(`rectangle comment keeps the selected area and follows dark theme at ${width}px`, async ({
    page,
  }) => {
    await openCanvas(page, width);
    await page
      .getByRole('button', {
        name: 'Select rectangle to comment',
        exact: true,
      })
      .click();
    const layer = page.getByRole('application', {
      name: 'Drag a rectangular selection on Dinner announcement',
    });
    const bounds = await layer.boundingBox();
    await page.mouse.move(
      bounds.x + bounds.width * 0.15,
      bounds.y + bounds.height * 0.2,
    );
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width * 0.7,
      bounds.y + bounds.height * 0.55,
      { steps: 5 },
    );
    await page.mouse.up();
    const editor = page.getByRole('textbox', {
      name: 'Describe changes for this comment',
    });
    await expect(editor).toBeVisible();
    const appearance = await editor.evaluate((node) => {
      const form = getComputedStyle(node.closest('form'));
      return {
        background: form.backgroundColor,
        colorScheme: form.colorScheme,
      };
    });
    expect(appearance.background).not.toBe('rgb(255, 255, 255)');
    expect(appearance.colorScheme).not.toBe('light');
    await page.screenshot({
      path: test.info().outputPath('region-editor.png'),
    });
    await editor.fill('Remove the selected object');
    await editor.press('Enter');
    await expect(editor).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.__eventQA.events.get(id).imageComments?.length ?? 0,
          eventId,
        ),
      )
      .toBe(1);
    const comment = await page.evaluate(
      (id) => window.__eventQA.events.get(id).imageComments[0],
      eventId,
    );
    expect(comment.points).toHaveLength(5);
    expect(comment.points[0].x).toBeCloseTo(0.15, 2);
    expect(comment.points[0].y).toBeCloseTo(0.2, 2);
    expect(comment.points[2].x).toBeCloseTo(0.7, 2);
    expect(comment.points[2].y).toBeCloseTo(0.55, 2);
    expect(comment.text).toBe('Remove the selected object');
    const requests = await page.evaluate(() => window.__eventQA.writes);
    expect(
      requests.filter((request) =>
        /\/api\/(?:assets|generate|studio-agent)(?:\/|$)/.test(
          request.path ?? request.url ?? '',
        ),
      ),
    ).toEqual([]);
  });
