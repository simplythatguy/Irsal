import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

test.use({ video: 'on' });

async function checklist(page) {
  await screen(page, '#plan/' + eventId + '?view=checklist');
  await expect(page.locator('.event-task-board')).toBeVisible();
}

async function holdSave(page) {
  await page.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.__taskSave = { requests: 0 };
    window.fetch = async (input, init = {}) => {
      const path = new URL(
        typeof input === 'string' ? input : input.url,
        location.origin,
      ).pathname;
      if (path.endsWith('/plan') && init.method === 'PUT') {
        window.__taskSave.requests++;
        await new Promise((resolve) => {
          window.__taskSave.release = resolve;
        });
      }
      return fetch(input, init);
    };
  });
}

for (const { width, colorScheme } of [
  { width: 1440, colorScheme: 'light' },
  { width: 390, colorScheme: 'dark' },
])
  test(
    width === 1440
      ? 'Task move remains immediate and keeps the board in place while saving and reopening'
      : `Task move keeps the board in place while saving and reopening at ${width}px ${colorScheme}`,
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 960 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await installStudio(page);
      await checklist(page);
      const card = page
        .locator('[data-status="todo"] .event-task-card')
        .first();
      const taskId = await card.getAttribute('data-task-id');
      const boardTop = (await page.locator('.event-task-board').boundingBox())
        .y;
      await holdSave(page);
      await card.getByRole('button', { name: /^Options for / }).click();
      await page
        .getByRole('menuitem', { name: 'Move to In progress', exact: true })
        .click();
      const moved = page.locator(
        '[data-status="in_progress"] [data-task-id="' + taskId + '"]',
      );
      await expect(moved).toBeVisible();
      await expect(page.locator('.event-plan-savebar')).toHaveCount(0);
      expect((await page.locator('.event-task-board').boundingBox()).y).toBe(
        boardTop,
      );
      await moved.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath('task-move-pending.png'),
      });
      await screen(page, '#design/' + eventId);
      await checklist(page);
      await expect(moved).toBeVisible();
      await expect(page.locator('.event-plan-savebar')).toHaveCount(0);
      expect(await page.evaluate(() => window.__taskSave.requests)).toBe(1);
      await page.evaluate(() => window.__taskSave.release());
      await expect(moved.getByRole('button', { name: /^Edit / })).toBeEnabled();
      expect((await page.locator('.event-task-board').boundingBox()).y).toBe(
        boardTop,
      );
      expect(
        await page.evaluate(
          ({ eventId, taskId }) =>
            window.__operationsQA.plans
              .get(eventId)
              .plan.tasks.find((task) => task.id === taskId).status,
          { eventId, taskId },
        ),
      ).toBe('in_progress');
      await moved.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath('task-move-saved.png'),
      });
    },
  );

test('Dragging a task saves quietly without moving the board', async ({
  page,
}) => {
  await installStudio(page);
  await checklist(page);
  const card = page.locator('[data-status="todo"] .event-task-card').first();
  const taskId = await card.getAttribute('data-task-id');
  const boardTop = (await page.locator('.event-task-board').boundingBox()).y;
  await holdSave(page);
  await card.dragTo(
    page.locator('.event-task-column[data-status="in_progress"]'),
    { targetPosition: { x: 100, y: 100 } },
  );
  const moved = page.locator(
    '[data-status="in_progress"] [data-task-id="' + taskId + '"]',
  );
  await expect(moved).toBeVisible();
  await expect(page.locator('.event-plan-savebar')).toHaveCount(0);
  expect((await page.locator('.event-task-board').boundingBox()).y).toBe(
    boardTop,
  );
  await page.evaluate(() => window.__taskSave.release());
  await expect(moved.getByRole('button', { name: /^Edit / })).toBeEnabled();
  expect(
    await page.evaluate(
      ({ eventId, taskId }) =>
        window.__operationsQA.plans
          .get(eventId)
          .plan.tasks.find((task) => task.id === taskId).status,
      { eventId, taskId },
    ),
  ).toBe('in_progress');
});

test('A failed task move shows recovery and retries the retained status', async ({
  page,
}) => {
  await installStudio(page);
  await checklist(page);
  const card = page.locator('[data-status="todo"] .event-task-card').first();
  const taskId = await card.getAttribute('data-task-id');
  await holdSave(page);
  await card.getByRole('button', { name: /^Options for / }).click();
  await page
    .getByRole('menuitem', { name: 'Move to Done', exact: true })
    .click();
  await expect(
    page.locator('[data-status="done"] [data-task-id="' + taskId + '"]'),
  ).toBeVisible();
  await expect(page.locator('.event-plan-savebar')).toHaveCount(0);
  await page.evaluate(() => {
    window.__operationsQA.failPlan = true;
    window.__taskSave.release();
  });
  await expect(page.getByRole('alert')).toContainText(
    'Simulated connection interruption.',
  );
  await expect(page.locator('.event-plan-savebar')).toContainText(
    'Unsaved changes',
  );
  await page.evaluate(() => {
    window.__operationsQA.failPlan = false;
  });
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await page.evaluate(() => window.__taskSave.release());
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.event-plan-savebar')).toHaveCount(0);
  expect(
    await page.evaluate(
      ({ eventId, taskId }) =>
        window.__operationsQA.plans
          .get(eventId)
          .plan.tasks.find((task) => task.id === taskId).status,
      { eventId, taskId },
    ),
  ).toBe('done');
});
