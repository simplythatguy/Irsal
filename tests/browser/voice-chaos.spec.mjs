import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { call, outputs, qa, say, spoken, start, userBubbles } from './voice-chaos-fixture.mjs';

// Chaotic organizer behaviour against the simulated Grok socket: hesitant
// speech, interruptions, new asks mid-task, stop requests and goodbyes. The
// native dispatcher is the real one; only providers are simulated.
const evidence = 'work/voice-chaos/evidence';

for (const width of [1440, 390])
  test(`a hesitant request split by the provider becomes one bubble and one task at ${width}px`, async ({
    page,
  }) => {
    await start(page, width);
    await say(page, 'Can you');
    await say(page, 'Can you add a task to book the venue for Friday?');
    await call(page, 'queue_native_task', 'venue', 'r1');
    await expect.poll(() => outputs(page)).toHaveProperty('venue');
    expect((await outputs(page)).venue.status).toBe('result_received');
    expect(await qa(page, () => window.__voiceChaos.starts)).toEqual([
      'Can you add a task to book the venue for Friday?',
    ]);
    await expect(userBubbles(page)).toHaveCount(1);
    await expect(userBubbles(page)).toHaveText(
      'Can you add a task to book the venue for Friday?',
    );
    await expect.poll(() => spoken(page)).toEqual([
      'Done: Can you add a task to book the venue for Friday.',
    ]);
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/hesitant-${width}.png` });
  });

test('a new ask mid-task queues, "cancel that" stops everything once and the UI settles', async ({
  page,
}) => {
  await start(page);
  await qa(page, () => {
    window.__voiceChaos.holds.set('run of show', null);
  });
  await say(page, 'Make a run of show for the evening.');
  await call(page, 'queue_native_task', 'show', 'r1');
  await expect
    .poll(() => qa(page, () => window.__voiceChaos.starts.length))
    .toBe(1);
  await say(page, 'Also draft a welcome email for guests.');
  await call(page, 'queue_native_task', 'email', 'r2');
  await page.waitForTimeout(600);
  expect(await qa(page, () => window.__voiceChaos.starts.length)).toBe(1);
  const conversation = page.getByRole('region', { name: 'Event conversation' });
  await expect(conversation.locator('.animate-spin')).toHaveCount(1);
  await say(page, 'Actually, cancel that. Stop everything.');
  await call(page, 'stop_native_task', 'stop', 'r3');
  await expect.poll(() => outputs(page)).toHaveProperty('stop');
  const result = await outputs(page);
  expect(result.stop.summary).toMatch(
    /Stopped the running Irsal task and cancelled the queued requests/,
  );
  expect(result.email.status).toBe('failed');
  // The held task resolves late; it must not be spoken or started again.
  await qa(page, () => window.__voiceChaos.holds.get('run of show')?.());
  await page.waitForTimeout(800);
  expect(await qa(page, () => window.__voiceChaos.starts)).toEqual([
    'Make a run of show for the evening.',
  ]);
  const said = await spoken(page);
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/^Stopped the running Irsal task/);
  await expect(conversation.locator('.animate-spin')).toHaveCount(0);
  // The voice queue is free again: a fresh ask runs and is spoken.
  await say(page, 'Add a task to confirm catering.');
  await call(page, 'queue_native_task', 'catering', 'r4');
  await expect.poll(() => outputs(page)).toHaveProperty('catering');
  expect((await outputs(page)).catering.status).toBe('result_received');
  await expect.poll(() => spoken(page)).toHaveLength(2);
  // Chat keeps the spoken order, including the request that was cancelled.
  await expect(userBubbles(page)).toHaveText([
    'Make a run of show for the evening.',
    'Also draft a welcome email for guests.',
    'Actually, cancel that. Stop everything.',
    'Add a task to confirm catering.',
  ]);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/cancel-mid-task.png` });
});

test('three quick asks each run once, results are spoken in turn and never repeated', async ({
  page,
}) => {
  await start(page);
  const asks = [
    'Add a task to confirm catering.',
    'Move the venue task to done.',
    'Delete the old parking task.',
  ];
  for (const [index, ask] of asks.entries()) {
    await say(page, ask);
    await call(page, 'queue_native_task', 'ask-' + index, 'r' + index);
    // Speaking the next sentence takes at least this long.
    await page.waitForTimeout(700);
  }
  await expect
    .poll(() => outputs(page), { timeout: 15000 })
    .toMatchObject({
      'ask-0': { status: 'result_received' },
      'ask-1': { status: 'result_received' },
      'ask-2': { status: 'result_received' },
    });
  expect(await qa(page, () => window.__voiceChaos.starts)).toEqual(asks);
  await expect.poll(() => spoken(page), { timeout: 15000 }).toHaveLength(3);
  const said = await spoken(page);
  expect(new Set(said).size).toBe(3);
  await expect(userBubbles(page)).toHaveCount(3);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/three-asks.png` });
});

test('a stop call without spoken stop words never stops running work', async ({
  page,
}) => {
  await start(page);
  await qa(page, () => {
    window.__voiceChaos.holds.set('welcome email', null);
  });
  await say(page, 'Draft the welcome email.');
  await call(page, 'queue_native_task', 'draft', 'r1');
  await say(page, 'How many guests are coming?');
  await call(page, 'stop_native_task', 'bogus', 'r2');
  await expect.poll(() => outputs(page), { timeout: 8000 }).toHaveProperty(
    'bogus',
  );
  expect((await outputs(page)).bogus.summary).toMatch(/nothing was stopped/);
  await qa(page, () => window.__voiceChaos.holds.get('welcome email')?.());
  await expect.poll(() => outputs(page)).toHaveProperty('draft');
  expect((await outputs(page)).draft.status).toBe('result_received');
});

test('the console goodbye closes voice cleanly without an error', async ({
  page,
}) => {
  await start(page);
  await say(page, 'Thanks, that is all for today. Bye!');
  await qa(page, () => {
    const grok = window.__grokQA;
    grok.emit({ type: 'response.created', response: { id: 'bye' } });
    grok.emit({
      type: 'response.output_audio_transcript.delta',
      response_id: 'bye',
      delta: 'Goodbye, take care!',
    });
    grok.emit({
      type: 'response.function_call_arguments.done',
      name: 'end_call',
      call_id: 'end',
      response_id: 'bye',
      arguments: '{}',
    });
    grok.emit({ type: 'response.done', response: { id: 'bye' } });
  });
  await expect(
    page.getByRole('button', { name: 'Start voice conversation' }),
  ).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/goodbye.png` });
});

for (const theme of ['light', 'dark'])
  test(`asking for a real person by voice opens the reviewed team support call (${theme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await start(page, 1440, { simulated: false });
    await page.evaluate(
      (theme) => document.documentElement.classList.toggle('dark', theme === 'dark'),
      theme,
    );
    // The browser session omits the console transfer that xAI fails outside
    // phone calls; the request goes through the native dispatcher instead.
    const tools = await qa(page, () =>
      window.__grokQA.sent
        .filter((event) => event.session?.tools)
        .at(-1)
        .session.tools.map((tool) => tool.name ?? tool.function?.name ?? tool.type),
    );
    expect(tools).not.toContain('transfer_call');
    expect(tools).toEqual(expect.arrayContaining(['queue_native_task', 'stop_native_task']));
    await say(page, 'Can I talk to a real person on the team?');
    await call(page, 'queue_native_task', 'person', 'r1');
    const review = page.getByRole('region', { name: 'Review assistant action' });
    await expect(review.getByRole('heading', { name: 'Call team support?' })).toBeVisible();
    await expect(review.getByText(/Team support.*\+15551234567/)).toBeVisible();
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/support-review-${theme}.png` });
    await review.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(await qa(page, () => window.__grokQA.calls.length)).toBe(0);
  });
