import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { eventId, installStudio, screen } from './fixture.mjs';

const otherEventId = '10000000-0000-4000-8000-000000000011';
const evidence = 'work/planning-enhancements/browser';
async function setup(page, view) {
  await installStudio(page);
  await page.evaluate(
    await readFile(
      new URL('../fixtures/organizer-ui-browser.js', import.meta.url),
      'utf8',
    ),
  );
  await screen(page, '#plan/' + eventId + '?view=' + view);
  await expect(
    page.getByRole('tab', { name: 'Run of show', exact: true }),
  ).toBeVisible();
}
async function savedAgenda(page) {
  return page.evaluate(
    (id) => window.__operationsQA.plans.get(id).plan.agenda,
    eventId,
  );
}
async function shot(page, name) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({
    path: evidence + '/' + name + '.png',
    animations: 'disabled',
  });
}

test('Live cue mode previews the full midnight delay before saving, retains owner notes and advances only on completion', async ({
  page,
}) => {
  await setup(page, 'run-of-show');
  await page
    .getByRole('button', { name: 'Enter cue mode', exact: true })
    .click();
  const current = page.getByRole('combobox', {
    name: 'Current cue',
    exact: true,
  });
  await expect(current).toHaveValue('20000000-0000-4000-8000-000000000040');
  expect((await current.boundingBox()).height).toBeGreaterThanOrEqual(40);
  await expect(
    page.getByRole('heading', { name: 'Evening session', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Wrap up', exact: true }),
  ).toBeVisible();
  const before = await savedAgenda(page);
  await page.getByRole('button', { name: 'Review delay', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Delay in minutes').fill('75');
  await expect(dialog.getByRole('table')).toContainText('Day 2 · 00:15');
  await expect(dialog.getByRole('table')).toContainText('Day 2 · 01:45');
  expect(await savedAgenda(page)).toEqual(before);
  await shot(page, 'delay-review');
  const scan = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .analyze();
  expect(scan.violations).toEqual([]);
  await dialog
    .getByRole('button', { name: 'Apply delay', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  expect(
    (await savedAgenda(page)).map((item) => [
      item.time,
      item.dayOffset,
      item.duration,
    ]),
  ).toEqual([
    ['00:15', 1, 90],
    ['01:45', 1, 30],
  ]);
  await shot(page, 'cue-mode');
  await page
    .getByRole('button', { name: 'Complete current cue', exact: true })
    .click();
  await expect(current).toHaveValue('20000000-0000-4000-8000-000000000041');
  expect((await savedAgenda(page))[0].done).toBe(true);
  await screen(page, '#design/' + eventId);
  await screen(page, '#plan/' + eventId + '?view=run-of-show');
  await expect(
    page.getByRole('button', { name: 'Exit cue mode', exact: true }),
  ).toBeVisible();
  await expect(current).toHaveValue('20000000-0000-4000-8000-000000000041');
});

test('A failed reviewed delay stays as a retained plan and retries its exact shifted schedule', async ({
  page,
}) => {
  await setup(page, 'run-of-show');
  await page
    .getByRole('button', { name: 'Enter cue mode', exact: true })
    .click();
  await page.getByRole('button', { name: 'Review delay', exact: true }).click();
  await page.evaluate(() => {
    window.__operationsQA.failPlan = true;
  });
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Apply delay', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    'The running order changed.',
  );
  expect((await savedAgenda(page))[0].time).toBe('23:00');
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Cancel', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.__operationsQA.failPlan = false;
  });
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Retry save', exact: true }),
  ).toHaveCount(0);
  expect(
    (await savedAgenda(page)).map((item) => [item.time, item.dayOffset]),
  ).toEqual([
    ['23:10', 0],
    ['00:40', 1],
  ]);
});

test('Budget scenario exposes exact fee assumptions, capacity shortfall and session retention without ticket writes', async ({
  page,
}) => {
  await setup(page, 'budget');
  await page.getByText('Break-even scenario', { exact: true }).click();
  await page.getByLabel('Assumed ticket price · CAD').fill('25.00');
  await page.getByLabel('Assumed paid capacity').fill('50');
  await page.getByLabel('Assumed fee · %').fill('2.90');
  await page.getByLabel('Assumed fixed fee per ticket · CAD').fill('0.30');
  const scenario = page
    .locator('details')
    .filter({ hasText: 'Break-even scenario' });
  await expect(scenario).toContainText('23.97');
  await expect(scenario).toContainText('Tickets to break even39');
  await expect(scenario).toContainText('278.50');
  await expect(scenario).toContainText('Planning assumptions only.');
  await shot(page, 'budget-scenario');
  await page.getByLabel('Assumed paid capacity').fill('30');
  await expect(scenario).toContainText('9 more paid tickets');
  await screen(page, '#design/' + eventId);
  await screen(page, '#plan/' + eventId + '?view=budget');
  await page.getByText('Break-even scenario', { exact: true }).click();
  await expect(page.getByLabel('Assumed paid capacity')).toHaveValue('30');
  expect(
    await page.evaluate(() =>
      window.__organizerQA.calls.filter((call) => call.method !== 'GET'),
    ),
  ).toEqual([]);
});

test('Approved lesson checklist exports only reviewed task fields and imports into a different event with reset task state', async ({
  page,
}) => {
  await setup(page, 'notes');
  await page.getByRole('button', { name: 'Plan options', exact: true }).click();
  await page
    .getByRole('menuitem', { name: 'Prepare next-event lessons', exact: true })
    .click();
  let dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Lessons to turn into tasks, one per line')
    .fill('Open check-in earlier\nKeep the entrance clear');
  await dialog
    .getByRole('button', { name: 'Review lesson lines', exact: true })
    .click();
  await expect(
    dialog.getByRole('button', {
      name: 'Download approved checklist',
      exact: true,
    }),
  ).toBeDisabled();
  await dialog.getByLabel('Approve lesson 1', { exact: true }).check();
  await dialog
    .getByLabel('Task 1', { exact: true })
    .fill('Open check-in 15 minutes earlier');
  await dialog
    .getByRole('combobox', { name: 'Stage for task 1', exact: true })
    .selectOption('host');
  await dialog
    .getByLabel('Notes for task 1', { exact: true })
    .fill('Based on the opening queue.');
  const downloadPromise = page.waitForEvent('download');
  await dialog
    .getByRole('button', { name: 'Download approved checklist', exact: true })
    .click();
  const file = await downloadPromise;
  const bytes = await readFile(await file.path());
  const checklist = JSON.parse(bytes.toString());
  expect(checklist.tasks).toEqual([
    {
      title: 'Open check-in 15 minutes earlier',
      phase: 'host',
      notes: 'Based on the opening queue.',
    },
  ]);
  expect(Object.keys(checklist)).toEqual(['kind', 'version', 'title', 'tasks']);
  await dialog
    .getByRole('button', { name: 'Close', exact: true })
    .first()
    .click();
  await screen(page, '#plan/' + otherEventId + '?view=checklist');
  await page.getByRole('button', { name: 'Plan options', exact: true }).click();
  await page
    .getByRole('menuitem', { name: 'Apply lesson checklist', exact: true })
    .click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Lesson checklist file').setInputFiles({
    name: 'lessons.json',
    mimeType: 'application/json',
    buffer: bytes,
  });
  await expect(
    dialog.getByRole('button', { name: 'Add approved tasks', exact: true }),
  ).toBeDisabled();
  await dialog.getByLabel('Approve lesson 1', { exact: true }).check();
  await dialog
    .getByRole('button', { name: 'Add approved tasks', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Edit Open check-in 15 minutes earlier',
      exact: true,
    }),
  ).toBeVisible();
  const task = await page.evaluate(
    (id) => window.__operationsQA.plans.get(id).plan.tasks.at(-1),
    otherEventId,
  );
  expect(task).toMatchObject({
    title: 'Open check-in 15 minutes earlier',
    phase: 'host',
    notes: 'Based on the opening queue.',
    owner: '',
    due: null,
    done: false,
    status: 'todo',
  });
});

test('Narrow lesson review fits the dialog and focus tasks do not claim staff identity', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, 'checklist');
  // Phones show one More: Plan's items live in the header's.
  await expect(page.getByRole('button', { name: 'Plan options', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Focus on what’s next', exact: true }).click();
  const focus = page.getByRole('button', { name: 'Focus tasks', exact: true });
  await expect(focus).toHaveAttribute('aria-pressed', 'true');
  await focus.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('tooltip', { name: 'Overdue, due today, in progress and the next task', exact: true })).toBeVisible();
  await screen(page, '#plan/' + eventId + '?view=notes');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page
    .getByRole('menuitem', { name: 'Prepare next-event lessons', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Lessons to turn into tasks, one per line')
    .fill('Reserve more accessible seats');
  await dialog
    .getByRole('button', { name: 'Review lesson lines', exact: true })
    .click();
  await dialog.getByLabel('Approve lesson 1', { exact: true }).check();
  expect(
    (
      await dialog
        .getByRole('combobox', { name: 'Stage for task 1', exact: true })
        .boundingBox()
    ).height,
  ).toBeGreaterThanOrEqual(44);
  const bounds = await dialog.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(391);
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true);
  await shot(page, 'lessons-phone');
  const scan = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .analyze();
  expect(scan.violations).toEqual([]);
});
