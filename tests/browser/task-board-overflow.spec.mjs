import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

// Plan's columns end above the composer and scroll their own cards: whatever is drawn of a
// card stays inside its column, with many cards, long names, mid-drag and after a move.
async function seedLongPlan(page) {
  await page.evaluate((eventId) => {
    const plan = window.__operationsQA.plans.get(eventId).plan;
    const base = plan.tasks[0];
    for (let index = 0; index < 14; index++)
      plan.tasks.push({
        ...base,
        id: '20000000-0000-4000-8000-' + String(index).padStart(12, '0'),
        done: false,
        status: index % 3 === 0 ? 'in_progress' : undefined,
        title:
          index % 2
            ? 'Confirm the accessible side entrance, ramp access and wheelchair seating with the venue coordinator before Friday'
            : 'Print signs',
        notes: index % 4 === 0 ? 'Ask about the loading dock hours and whether the sound gear can come in through the back' : '',
      });
  }, eventId);
}

function cardsOutsideColumns(page) {
  return page.evaluate(() => {
    const outside = [];
    for (const card of document.querySelectorAll('.event-task-card')) {
      const column = card.closest('.event-task-column').getBoundingClientRect();
      const list = card.closest('.event-task-cards').getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const top = Math.max(box.top, list.top);
      const bottom = Math.min(box.bottom, list.bottom);
      if (bottom <= top) continue;
      if (box.left < column.left - 0.5 || box.right > column.right + 0.5 || top < column.top - 0.5 || bottom > column.bottom + 0.5)
        outside.push(card.dataset.taskId);
    }
    return outside;
  });
}

for (const { width, colorScheme } of [
  { width: 1440, colorScheme: 'light' },
  { width: 1024, colorScheme: 'dark' },
  { width: 390, colorScheme: 'dark' },
])
  test(`task cards stay inside their scrolling column at ${width}px ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await installStudio(page);
    await seedLongPlan(page);
    await screen(page, '#plan/' + eventId + '?view=checklist');
    const todo = page.locator('.event-task-column[data-status="todo"]');
    await expect(todo.locator('.event-task-card')).toHaveCount(18);
    expect(await cardsOutsideColumns(page), 'at rest').toEqual([]);
    const first = todo.locator('.event-task-card').first();
    const title = await first.getByRole('button', { name: /^Edit / }).boundingBox();
    const options = await first.getByRole('button', { name: /^Options for / }).boundingBox();
    expect(title.x + title.width + 4, 'Edit and task options have separate hit areas').toBeLessThanOrEqual(options.x);

    const composer = await page.locator('.event-composer-container').boundingBox();
    for (const column of await page.locator('.event-task-column').all())
      expect((await column.boundingBox()).y + (await column.boundingBox()).height, 'the column ends above the composer').toBeLessThanOrEqual(composer.y);
    expect(
      await page.locator('.event-task-board').evaluate((node) => {
        const scroller = node.closest('.zen-page-scroll');
        return scroller.scrollHeight - scroller.clientHeight;
      }),
      'the board fills the screen, so the page itself does not scroll',
    ).toBeLessThanOrEqual(1);
    const list = todo.locator('.event-task-cards');
    expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight), 'the column scrolls its cards').toBe(true);
    await list.evaluate((node) => (node.scrollTop = node.scrollHeight));
    await expect(todo.locator('.event-task-card').last()).toBeInViewport();
    expect(await cardsOutsideColumns(page), 'scrolled to the end').toEqual([]);

    if (width > 640) {
      const card = await todo.locator('.event-task-card').nth(1).boundingBox();
      const done = await page.locator('.event-task-column[data-status="done"]').boundingBox();
      await page.mouse.move(card.x + 30, card.y + 20);
      await page.mouse.down();
      await page.mouse.move(done.x + 40, done.y + 60, { steps: 8 });
      expect(await cardsOutsideColumns(page), 'mid-drag').toEqual([]);
      await page.mouse.up();
    }
    await todo.locator('.event-task-card').first().getByRole('button', { name: /^Options for / }).click();
    await page.getByRole('menuitem', { name: 'Move to Done', exact: true }).click();
    await expect(page.locator('.event-task-column[data-status="done"] .event-task-card')).toHaveCount(4);
    expect(await cardsOutsideColumns(page), 'after a move').toEqual([]);
  });
