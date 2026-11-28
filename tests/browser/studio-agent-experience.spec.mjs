import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { runStudioAgent } from '../../lib/studio-agent.ts';
import { eventId, installStudio, screen } from './fixture.mjs';

const response = (text) => ({
  status: 'completed',
  output: [
    {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text }],
    },
  ],
});
const tool = (name, args, call_id) => ({
  status: 'completed',
  output: [
    { type: 'function_call', name, arguments: JSON.stringify(args), call_id },
  ],
});

async function installAgent(page) {
  await installStudio(page);
  const nextTaskId = await page.evaluate(
    () =>
      window.__operationsQA.plans
        .get('10000000-0000-4000-8000-000000000010')
        .plan.tasks.filter((task) => !task.done)
        .at(-1).id,
  );
  const entries = new Map();
  await page.exposeFunction(
    '__agentFixtureHistory',
    async ({ method, body, eventId }) => {
      if (method === 'POST') {
        const at = new Date().toISOString();
        const entry = body.agentId
          ? {
              kind: 'child_finished',
              id: body.agentId + ':stopped',
              eventId: body.eventId,
              runId: body.runId,
              agentId: body.agentId,
              status: 'stopped',
              at,
            }
          : {
              kind: 'run_finished',
              id: body.runId + ':stopped',
              eventId: body.eventId,
              runId: body.runId,
              status: 'stopped',
              at,
            };
        entries.set(entry.id, entry);
        return { stopped: true };
      }
      return {
        eventId,
        entries: [...entries.values()].filter(
          (entry) => entry.eventId === eventId,
        ),
        nextCursor: null,
      };
    },
  );
  await page.exposeFunction('__agentFixtureCall', async ({ input, event }) => {
    try {
      return await runStudioAgent(input, {
        ownerId: 'fixture-only',
        event,
        env: {
          OPENAI_API_KEY: 'fixture-only',
          WORKOS_COOKIE_PASSWORD:
            'fixture-only-signing-secret-at-least-32-characters',
        },
        journal: async (entry) => {
          if (!entries.has(entry.id)) entries.set(entry.id, entry);
        },
        claimChild: async (entry) => {
          if (entries.has(entry.id))
            throw Error('This subagent already started.');
          entries.set(entry.id, entry);
        },
        claimChildStep: async (entry) => {
          if (entries.has(entry.id))
            throw Error('This subagent step already started.');
          entries.set(entry.id, entry);
        },
        request: async (_url, init) => {
          const body = JSON.parse(init.body);
          const child = body.instructions.includes(
            'You are a read-only subagent',
          );
          const results = body.input.filter(
            (item) => item.type === 'function_call_output',
          );
          if (child) {
            const task = body.input.find(
              (item) => item.role === 'user',
            ).content;
            if (!results.length)
              return Response.json(
                tool(
                  'read_event_operations',
                  { section: task.includes('guest') ? 'guests' : 'plan' },
                  'child-read',
                ),
              );
            return Response.json(
              response(
                task.includes('guest')
                  ? '**Guest review complete.** Review capacity before promoting the waitlist.'
                  : '**Plan review complete.** Confirm the welcome team and seating plan.',
              ),
            );
          }
          const message = event.messages.findLast(
            (item) => item.role === 'user',
          ).text;
          if (!results.length && message.includes('next task'))
            return Response.json(
              tool(
                'manage_event_operations',
                {
                  operation: {
                    action: 'choose_next_task',
                    targetId: nextTaskId,
                  },
                },
                'choose-next',
              ),
            );
          if (!results.length && message.includes('checklist'))
            return Response.json(
              tool(
                'manage_event_operations',
                {
                  operation: {
                    action: 'upsert_task',
                    fields: {
                      title: 'Check seating plan',
                      phase: 'prepare',
                      status: 'todo',
                    },
                  },
                },
                'save-task',
              ),
            );
          if (!results.length)
            return Response.json(
              tool(
                'delegate_tasks',
                {
                  tasks: [
                    {
                      name: 'Plan review',
                      instruction: 'Read the plan and report the next tasks.',
                    },
                    {
                      name: 'Guest review',
                      instruction:
                        'Read guest readiness and report any waitlist.',
                    },
                  ],
                },
                'delegate',
              ),
            );
          return Response.json(
            response(
              message.includes('checklist')
                ? 'Saved **Check seating plan** to the checklist.'
                : '## Dinner preparation\n\nBoth subagents reported back.\n\n- Confirm the welcome team.\n- Review capacity before promoting guests.',
            ),
          );
        },
      });
    } catch (error) {
      throw Error(error instanceof Error ? error.message : String(error));
    }
  });
  await page.evaluate(
    await readFile(
      new URL('../fixtures/studio-agent-browser.js', import.meta.url),
      'utf8',
    ),
  );
}

for (const width of [1280, 390])
  test(`parent shows real dispatcher tools and saved subagent conversations at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await installAgent(page);
    await screen(page, '#chat/' + eventId);
    const composer = page.getByRole('textbox', { name: 'Message Irsal' });
    await composer.fill('Coordinate the dinner using subagents.');
    await composer.press('Enter');
    const child = page.getByRole('button', {
      name: 'Open subagent Plan review',
    });
    await expect(child).toBeVisible();
    await expect(page.getByText('2 working', { exact: true })).toBeVisible();
    await child.click();
    await expect(
      page.getByRole('region', { name: 'Subagent conversation: Plan review' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Stop subagent' }),
    ).toBeVisible();
    await page.evaluate(() => window.__agentQA.release());
    await expect(
      page.getByText('Plan review complete.', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Back to parent conversation' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Dinner preparation' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Open subagent Guest review' }),
    ).toContainText('Completed');
    await expect(page.locator('.event-chat-poster')).toHaveCount(4);
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.__eventQA.events
            .get('10000000-0000-4000-8000-000000000010')
            .messages.slice(-2)
            .map((message) => message.role),
        ),
      )
      .toEqual(['user', 'assistant']);
    const requestCount = await page.evaluate(
      () => window.__agentQA.requests.length,
    );
    await screen(page, '#chat/10000000-0000-4000-8000-000000000011');
    await expect(
      page.getByRole('button', { name: 'Open subagent Plan review' }),
    ).toHaveCount(0);
    await screen(page, '#chat/' + eventId);
    await expect(child).toContainText('Completed');
    await child.click();
    await expect(
      page.getByText('Plan review complete.', { exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.__agentQA.requests.length)).toBe(
      requestCount,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const accessibility = await new AxeBuilder({ page })
      .include('.event-chat-screen')
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

test('Chat updates a mounted Plan through its native guarded adapter', async ({
  page,
}) => {
  await installAgent(page);
  await screen(page, '#event/' + eventId + '/plan');
  await page.getByRole('tab', { name: 'Checklist', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await composer.fill('Add Check seating plan to the checklist.');
  await composer.press('Enter');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__agentQA.requests.find((request) => request.kind === 'resume')
            ?.result ?? null,
      ),
    )
    .toMatchObject({ status: 'completed' });
  await expect(
    page.getByRole('button', { name: 'Edit Check seating plan', exact: true }),
  ).toBeVisible();
  const tasks = await page.evaluate(
    () =>
      window.__operationsQA.plans.get('10000000-0000-4000-8000-000000000010')
        .plan.tasks,
  );
  expect(
    tasks.filter((task) => task.title === 'Check seating plan'),
  ).toHaveLength(1);
  await screen(page, '#chat/' + eventId);
  await expect(page.locator('.agent-tool')).toContainText('Completed');
});

test('Chat changes the next task selection on a mounted Plan', async ({
  page,
}) => {
  await installAgent(page);
  // The event page shows the next task once the page is published; a draft shows Ready to publish.
  await page.evaluate((id) => {
    window.__operationsQA.registrations.set(id, {
      eventId: id,
      revision: 1,
      slug: 'long-table',
      state: 'open',
      capacity: null,
      registered: 0,
      snapshot: { title: 'The Long Table' },
      designRevision: null,
      updatedAt: new Date().toISOString(),
    });
  }, eventId);
  await screen(page, '#event/' + eventId + '/plan');
  const task = await page.evaluate(() =>
    window.__operationsQA.plans
      .get('10000000-0000-4000-8000-000000000010')
      .plan.tasks.filter((task) => !task.done)
      .at(-1),
  );
  const options = page.getByRole('button', { name: 'Plan options', exact: true });
  await expect(options).toBeVisible();
  await page
    .getByRole('textbox', { name: 'Message Irsal' })
    .fill('Choose ' + task.title + ' as my next task.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.agent-tool').last()).toContainText('Completed');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/chat=open/);
  await options.click();
  await page.getByRole('menuitem', { name: 'Choose next task', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menuitemradio', { name: task.title, exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await screen(page, '#event/' + eventId);
  await expect(page.locator('.ep-next')).toContainText(task.title);
});

test('voice dispatches the same subagents while child navigation preserves voice', async ({
  page,
}) => {
  await installAgent(page);
  await screen(page, '#chat/' + eventId);
  await page.getByRole('button', { name: 'Start voice conversation' }).click();
  await expect(
    page.getByRole('toolbar', { name: 'Voice conversation' }),
  ).toBeVisible();
  await expect(page.getByText('Listening', { exact: true })).toBeVisible();
  await page.evaluate(() =>
    window.__agentQA.transcript('Coordinate the dinner using subagents.'),
  );
  await page.getByRole('button', { name: 'Open subagent Plan review' }).click();
  await expect(page.getByText('Voice stays with Irsal')).toBeVisible();
  await expect(
    page.getByRole('toolbar', { name: 'Voice conversation' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Stop subagent' }).click();
  await expect(
    page.getByRole('region', { name: 'Subagent conversation: Plan review' }),
  ).toContainText('Stopped');
  await page
    .getByRole('button', { name: 'Back to parent conversation' })
    .click();
  await page.evaluate(() => window.__agentQA.release());
  await page.locator('summary').filter({ hasText: 'Task result' }).click();
  await expect(
    page.getByRole('heading', { name: 'Dinner preparation' }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__eventQA.events
          .get('10000000-0000-4000-8000-000000000010')
          .messages.slice(-2)
          .map((message) => ({ role: message.role, source: message.source })),
      ),
    )
    .toEqual([
      { role: 'user', source: 'voice' },
      { role: 'assistant', source: 'voice' },
    ]);
  await page
    .getByRole('button', { name: 'Close voice and return to typing' })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'Message Irsal' }),
  ).toBeVisible();
});
