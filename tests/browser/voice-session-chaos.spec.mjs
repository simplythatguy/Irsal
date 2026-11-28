import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { runStudioAgent } from '../../lib/studio-agent.ts';
import { eventId, screen } from './fixture.mjs';
import {
  call,
  openVoice,
  outputs,
  qa,
  say,
  spoken,
  start,
  userBubbles,
} from './voice-chaos-fixture.mjs';

// Session-level chaos around the voice conversation: a new day, closing and
// reopening mid-task, toggling, barge-in on a spoken result, typing while
// talking, switching events and muting. The final test drives the real
// dispatcher and the native Plan adapter for a reorder and a reviewed delete.
const evidence = 'work/voice-chaos/evidence';
const conversation = (page) =>
  page.getByRole('region', { name: 'Event conversation' });
const closeVoice = (page) =>
  page.getByRole('button', { name: 'Close voice and return to typing' }).click();
const sentText = (page, from = 0) =>
  qa(page, (from) => JSON.stringify(window.__grokQA.sent.slice(from)), from);

test('the next day, voice starts quietly without reading yesterday back', async ({
  page,
}) => {
  await start(page, 1440, {
    prepare: () =>
      qa(page, (eventId) => {
        const yesterday = new Date(Date.now() - 26 * 3600e3).toISOString();
        const old = [
          {
            id: crypto.randomUUID(),
            role: 'user',
            text: 'Make a poster for LeetCode night.',
            createdAt: yesterday,
          },
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: 'The LeetCode night poster is ready in Canvas.',
            createdAt: yesterday,
          },
        ];
        const event = window.__eventQA.events.get(eventId);
        for (const message of event.messages) message.createdAt = yesterday;
        event.messages.push(...old);
        window.__eventQA.messages.set(eventId, structuredClone(event.messages));
      }, eventId),
  });
  await expect(
    conversation(page).getByText('The LeetCode night poster is ready in Canvas.'),
  ).toBeVisible();
  await page.waitForTimeout(1500);
  const sent = await sentText(page);
  expect(sent).not.toContain('LeetCode');
  expect(sent).not.toContain('Help me prepare our community dinner');
  expect(
    await qa(page, () =>
      window.__grokQA.sent.filter((event) => event.type === 'response.create'),
    ),
  ).toEqual([]);
  expect(await spoken(page)).toEqual([]);
  await expect(userBubbles(page)).toHaveCount(0);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/next-day.png` });
});

test('closing voice mid-task keeps the work, and reopening never replays its result', async ({
  page,
}) => {
  await start(page);
  await qa(page, () => window.__voiceChaos.holds.set('seating', null));
  await say(page, 'Draft a seating plan for the long table.');
  await call(page, 'queue_native_task', 'seating', 'r1');
  await expect
    .poll(() => qa(page, () => window.__voiceChaos.starts.length))
    .toBe(1);
  await closeVoice(page);
  await expect(
    page.getByRole('button', { name: 'Start voice conversation' }),
  ).toBeVisible();
  // The task keeps running after voice closes and lands in Chat.
  await qa(page, () => window.__voiceChaos.holds.get('seating')?.());
  await expect(
    conversation(page).getByText(
      'Done: Draft a seating plan for the long table.',
    ),
  ).toHaveCount(1);
  const before = await qa(page, () => window.__grokQA.sent.length);
  await openVoice(page);
  await page.waitForTimeout(1500);
  const after = await qa(
    page,
    (before) =>
      window.__grokQA.sent
        .slice(before)
        .filter((event) => event.type === 'response.create'),
    before,
  );
  expect(after).toEqual([]);
  expect(await spoken(page)).toEqual([]);
  // The reopened session still knows the result as recent history.
  expect(await sentText(page, before)).toContain('Done: Draft a seating plan');
  await expect(
    conversation(page).getByText(
      'Done: Draft a seating plan for the long table.',
    ),
  ).toHaveCount(1);
  expect(await qa(page, () => window.__voiceChaos.starts)).toEqual([
    'Draft a seating plan for the long table.',
  ]);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('rapid open, close and reopen leaves one working session', async ({
  page,
}) => {
  await start(page);
  for (let index = 0; index < 3; index++) {
    await closeVoice(page);
    await openVoice(page);
  }
  const sockets = await qa(page, () => {
    const open = [];
    for (const event of window.__grokQA.sent)
      if (event.type === 'session.update') open.push(event);
    return open.length;
  });
  expect(sockets).toBeGreaterThanOrEqual(4);
  await say(page, 'Add a task to book the photographer.');
  await call(page, 'queue_native_task', 'photo', 'r1');
  await expect.poll(() => outputs(page)).toHaveProperty('photo');
  expect(await qa(page, () => window.__voiceChaos.starts)).toEqual([
    'Add a task to book the photographer.',
  ]);
  await expect.poll(() => spoken(page)).toHaveLength(1);
  await expect(userBubbles(page)).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('interrupting a spoken result cancels it once and never repeats it', async ({
  page,
}) => {
  await start(page);
  await qa(page, () => {
    window.__voiceChaos.manualResults = true;
  });
  await say(page, 'Add a task to confirm catering.');
  await call(page, 'queue_native_task', 'catering', 'r1');
  await expect.poll(() => spoken(page)).toHaveLength(1);
  await qa(page, () => {
    const grok = window.__grokQA;
    grok.emit({ type: 'response.created', response: { id: 'res-1' } });
    grok.emit({
      type: 'response.output_audio_transcript.delta',
      response_id: 'res-1',
      delta: 'Done, I added the catering',
    });
  });
  const cancelsBefore = await qa(
    page,
    () =>
      window.__grokQA.sent.filter((event) => event.type === 'response.cancel')
        .length,
  );
  // The organizer talks over the result with a new ask.
  await say(page, 'Also add a task to order flowers.');
  await expect
    .poll(() =>
      qa(
        page,
        () =>
          window.__grokQA.sent.filter(
            (event) => event.type === 'response.cancel',
          ).length,
      ),
    )
    .toBe(cancelsBefore + 1);
  await qa(page, () =>
    window.__grokQA.emit({
      type: 'response.done',
      response: { id: 'res-1', status: 'cancelled' },
    }),
  );
  await call(page, 'queue_native_task', 'flowers', 'r2');
  await expect.poll(() => spoken(page)).toHaveLength(2);
  await qa(page, () => {
    const grok = window.__grokQA;
    grok.emit({ type: 'response.created', response: { id: 'res-2' } });
    grok.emit({ type: 'response.done', response: { id: 'res-2' } });
  });
  await page.waitForTimeout(5000);
  const said = await spoken(page);
  expect(said).toEqual([
    'Done: Add a task to confirm catering.',
    'Done: Also add a task to order flowers.',
  ]);
  expect(await qa(page, () => window.__voiceChaos.starts)).toEqual([
    'Add a task to confirm catering.',
    'Also add a task to order flowers.',
  ]);
  await expect(userBubbles(page)).toHaveCount(2);
});

test('switching from voice to typing mid-task keeps both requests and speaks nothing typed', async ({
  page,
}) => {
  await start(page);
  await qa(page, () => window.__voiceChaos.holds.set('run of show', null));
  await say(page, 'Make a run of show for the evening.');
  await call(page, 'queue_native_task', 'show', 'r1');
  await expect
    .poll(() => qa(page, () => window.__voiceChaos.starts.length))
    .toBe(1);
  // Voice replaces the composer; closing voice returns to typing.
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await expect(composer).toBeHidden();
  await closeVoice(page);
  await expect(composer).toBeVisible();
  await composer.fill('Add a task to order flowers.');
  await qa(page, () => window.__voiceChaos.holds.get('run of show')?.());
  await expect(
    conversation(page).getByText('Done: Make a run of show for the evening.'),
  ).toHaveCount(1);
  const send = page.getByRole('button', { name: 'Send' });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(
    conversation(page).getByText('Done: Add a task to order flowers.'),
  ).toHaveCount(1);
  expect(await qa(page, () => window.__voiceChaos.starts)).toEqual([
    'Make a run of show for the evening.',
    'Add a task to order flowers.',
  ]);
  await page.waitForTimeout(1000);
  expect(await spoken(page)).toEqual([]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/voice-then-typing.png` });
});

test('switching events mid-task stops that work visibly and voice is released', async ({
  page,
}) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await realAgent(page, async () => {
    await held;
    return reply('The welcome email draft is ready.');
  });
  await start(page, 1440, { simulated: false, prepare: useRealAgent(page) });
  await say(page, 'Draft the welcome email.');
  await call(page, 'queue_native_task', 'welcome', 'r1');
  await expect(conversation(page).getByText('Working')).toBeVisible();
  const other = await qa(
    page,
    (eventId) =>
      [...window.__eventQA.events.keys()].find((id) => id !== eventId),
    eventId,
  );
  await screen(page, '#chat/' + other);
  await expect(
    page.getByRole('button', { name: 'Start voice conversation' }),
  ).toBeVisible();
  release();
  await page.waitForTimeout(800);
  await screen(page, '#chat/' + eventId);
  // Event identity owns Chat work: the run reads Stopped, never a stuck
  // spinner or a late answer arriving in a conversation that was left.
  await expect(conversation(page).getByText('Stopped')).toBeVisible();
  await expect(conversation(page).locator('.animate-spin')).toHaveCount(0);
  await expect(
    conversation(page).getByText('The welcome email draft is ready.'),
  ).toHaveCount(0);
  await expect(userBubbles(page)).toHaveText(['Draft the welcome email.']);
  expect(await spoken(page)).toEqual([]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/event-switch-stopped.png` });
});

test('muting mid-task keeps the task running and the result still arrives', async ({
  page,
}) => {
  await start(page);
  await qa(page, () => window.__voiceChaos.holds.set('parking', null));
  await say(page, 'Add a task to arrange parking.');
  await call(page, 'queue_native_task', 'parking', 'r1');
  await page.getByRole('button', { name: 'Mute microphone' }).click();
  await expect(
    page.getByRole('button', { name: 'Unmute microphone' }),
  ).toBeVisible();
  // Muting does not hold back the request that was already spoken.
  await expect
    .poll(() => qa(page, () => window.__voiceChaos.starts))
    .toEqual(['Add a task to arrange parking.']);
  await qa(page, () => window.__voiceChaos.holds.get('parking')?.());
  await expect(
    conversation(page).getByText('Done: Add a task to arrange parking.'),
  ).toHaveCount(1);
  await expect.poll(() => outputs(page)).toHaveProperty('parking');
  expect((await outputs(page)).parking.status).toBe('result_received');
  await page.getByRole('button', { name: 'Unmute microphone' }).click();
  await expect(
    page.getByRole('button', { name: 'Mute microphone' }),
  ).toBeVisible();
});

const reply = (text) => ({
  status: 'completed',
  output: [
    {
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text }],
    },
  ],
});
const toolCall = (name, args, call_id) => ({
  status: 'completed',
  output: [
    { type: 'function_call', name, arguments: JSON.stringify(args), call_id },
  ],
});


// The real dispatcher with a scripted model: `respond` receives the tool
// results so far and returns the next provider response (or a promise).
async function realAgent(page, respond) {
  const entries = new Map();
  await page.exposeFunction(
    '__agentFixtureHistory',
    async ({ method, body, eventId }) => {
      if (method === 'POST') {
        const entry = {
          kind: 'run_finished',
          id: body.runId + ':stopped',
          eventId: body.eventId,
          runId: body.runId,
          status: 'stopped',
          at: new Date().toISOString(),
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
  await page.exposeFunction('__realAgent', async ({ input, event }) =>
    runStudioAgent(input, {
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
        entries.set(entry.id, entry);
      },
      claimChildStep: async (entry) => {
        entries.set(entry.id, entry);
      },
      request: async (_url, init) => {
        const body = JSON.parse(init.body);
        return Response.json(
          await respond(
            body.input.filter((item) => item.type === 'function_call_output'),
          ),
        );
      },
    }),
  );
  return entries;
}
const useRealAgent = (page) => () =>
  qa(page, () => {
    window.__agentFixtureCall = (args) => window.__realAgent(args);
  });

for (const width of [1440, 390])
  test(`voice reorders the checklist and deletes a finished task after review at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(60000);
    const plan = {};
    await realAgent(page, (results) => {
      if (results.length === 0)
        return toolCall(
          'manage_event_operations',
          {
            operation: {
              action: 'move_task',
              targetId: plan.last.id,
              placement: 'top',
            },
          },
          'move',
        );
      if (results.length === 1)
        return toolCall(
          'manage_event_operations',
          { operation: { action: 'delete_task', targetId: plan.done.id } },
          'delete',
        );
      return reply(
        `Moved **${plan.last.title}** to the top and deleted **${plan.done.title}**.`,
      );
    });
    await start(page, width, { simulated: false, prepare: useRealAgent(page) });
    Object.assign(
      plan,
      await qa(page, (eventId) => {
        const tasks = window.__operationsQA.plans.get(eventId).plan.tasks;
        return {
          done: tasks.find((task) => task.done),
          last: tasks.filter((task) => !task.done).at(-1),
          count: tasks.length,
        };
      }, eventId),
    );
    await say(
      page,
      `Delete the ${plan.done.title} task and put ${plan.last.title} at the top.`,
    );
    await call(page, 'queue_native_task', 'plan', 'r1');
    const review = page.getByRole('region', { name: 'Review assistant action' });
    await expect(
      review.getByRole('heading', { name: 'Review before continuing' }),
    ).toBeVisible({ timeout: 15000 });
    // A plain sentence and readable fields, never raw JSON or identifiers.
    await expect(review).toContainText(
      `Delete the task "${plan.done.title}" from the checklist. ${plan.count - 1} tasks remain.`,
    );
    await expect(review).not.toContainText('{');
    await expect(review).not.toContainText(plan.done.id);
    await expect(review.getByRole('button', { name: 'Confirm' })).toHaveAttribute(
      'data-variant',
      'destructive',
    );
    // The reversible move is already saved; the delete waits for review.
    const tasks = () =>
      qa(
        page,
        (eventId) =>
          window.__operationsQA.plans
            .get(eventId)
            .plan.tasks.map((task) => task.id),
        eventId,
      );
    expect((await tasks())[0]).toBe(plan.last.id);
    expect(await tasks()).toContain(plan.done.id);
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/plan-delete-review-${width}.png` });
    await review.getByRole('button', { name: 'Confirm' }).click();
    // Voice answers aloud; Chat keeps the written answer as the task result.
    const result = conversation(page).getByText('Task result');
    await expect(result).toBeVisible({ timeout: 15000 });
    await result.click();
    await expect(
      conversation(page).getByText(`Moved ${plan.last.title} to the top`, {
        exact: false,
      }),
    ).toBeVisible();
    const final = await tasks();
    expect(final[0]).toBe(plan.last.id);
    expect(final).not.toContain(plan.done.id);
    expect(final).toHaveLength(plan.count - 1);
    await expect.poll(() => outputs(page)).toHaveProperty('plan');
    expect((await outputs(page)).plan.status).toBe('result_received');
    await expect.poll(() => spoken(page)).toHaveLength(1);
    expect((await spoken(page))[0]).not.toMatch(/\*\*/);
    await page.screenshot({ path: `${evidence}/plan-voice-done-${width}.png` });
    // The board shows the new order without leaving voice.
    await screen(page, '#event/' + eventId + '/plan');
    await expect(
      page.getByRole('button', { name: 'Close voice and return to typing' }),
    ).toBeVisible();
    await expect(page.getByText(plan.last.title).first()).toBeVisible();
    await expect(page.getByText(plan.done.title, { exact: true })).toHaveCount(0);
    await page.screenshot({ path: `${evidence}/plan-board-after-voice-${width}.png` });
  });
