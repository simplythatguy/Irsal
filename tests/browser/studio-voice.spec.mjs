import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const evidence = 'work/voice-new-idea/evidence';

// Continuous voice uses GPT-Live client delegation: the browser exchanges SDP
// with /api/voice/session, receives transcripts and delegation requests on the
// data channel, and drives the same native dispatcher as typed Chat.
async function installVoice(page) {
  await installStudio(page);
  await page.evaluate(
    await readFile(
      new URL('../fixtures/studio-agent-browser.js', import.meta.url),
      'utf8',
    ),
  );
  // Spoken turns complete directly without native tools in this run.
  await page.evaluate(() => {
    window.__agentFixtureCall = ({ input }) => {
      if (input.kind !== 'start')
        throw Error('Unexpected voice dispatcher turn: ' + input.kind);
      return {
        status: 'completed',
        text: 'Heard your spoken request and kept the posters unchanged.',
        canvasIds: [],
        backgroundWork: false,
      };
    };
  });
}

for (const width of [1440, 390]) {
  test(`voice task receipt stays in its disclosure while the spoken answer appears once at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    await installVoice(page);
    await page.evaluate(() => {
      window.__agentFixtureCall = ({ event }) => ({
        status: 'completed',
        text: 'The requested new idea needs a source poster.',
        canvasIds: [event.canvases[0].id],
        backgroundWork: false,
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__copiedTaskResult = text;
          },
        },
      });
    });
    await screen(page, '#chat/' + eventId);
    await page
      .getByRole('button', { name: 'Start voice conversation' })
      .click();
    await page.evaluate(() =>
      window.__agentQA.transcript(
        'No, just think of a whole new idea and make it',
      ),
    );
    const disclosure = page
      .locator('details.agent-tool')
      .filter({ has: page.locator('summary', { hasText: 'Task result' }) });
    await expect(disclosure).toHaveCount(1);
    await expect(disclosure).not.toHaveAttribute('open');
    await expect(
      page
        .locator('.event-chat-message.assistant')
        .filter({ hasText: 'The requested new idea needs a source poster.' }),
    ).toHaveCount(0);
    await page.evaluate(() =>
      window.__agentQA.channel.onmessage({
        data: JSON.stringify({
          type: 'session.output_transcript.delta',
          event_id: crypto.randomUUID(),
          delta: 'I need a source poster before making that new idea.',
          start_ms: 6000,
          end_ms: 6800,
        }),
      }),
    );
    const spoken = page.locator('.event-chat-message.assistant').filter({
      hasText: 'I need a source poster before making that new idea.',
    });
    await expect(spoken).toHaveCount(1);
    await mkdir(evidence, { recursive: true });
    await page.screenshot({
      path: `${evidence}/task-result-collapsed-${width}.png`,
    });
    await page
      .getByRole('button', { name: 'Close voice and return to typing' })
      .click();
    await expect(disclosure).toHaveCount(1);
    await disclosure.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(disclosure).toHaveAttribute('open');
    await expect(
      disclosure.getByText('The requested new idea needs a source poster.', {
        exact: true,
      }),
    ).toBeVisible();
    const poster = disclosure.getByRole('button', {
      name: 'Open Dinner announcement in Poster',
    });
    await expect(poster).toBeVisible();
    await disclosure.locator('.event-chat-turn').hover();
    await disclosure
      .getByRole('button', { name: 'Copy message', exact: true })
      .click();
    expect(await page.evaluate(() => window.__copiedTaskResult)).toBe(
      'The requested new idea needs a source poster.',
    );
    const stored = await page.evaluate(
      (eventId) =>
        [
          ...window.__eventQA.events.get(eventId).messages,
          ...(window.__eventQA.messages.get(eventId) ?? []),
        ]
          .filter(
            (message) =>
              message.text ===
                'The requested new idea needs a source poster.' ||
              message.text ===
                'I need a source poster before making that new idea.',
          )
          .map((message) => ({ id: message.id, text: message.text })),
      eventId,
    );
    expect(new Set(stored.map((message) => message.id)).size).toBe(2);
    await page.screenshot({
      path: `${evidence}/task-result-expanded-${width}.png`,
    });
    await poster.click();
    await expect(page).toHaveURL(/#event\/[^/?]+\/poster/);
  });
}

test('voice reply without its loaded run stays visible as a normal message', async ({
  page,
}) => {
  await installVoice(page);
  await page.evaluate((eventId) => {
    const event = window.__eventQA.events.get(eventId);
    event.messages.push(
      {
        id: 'older-voice-request',
        role: 'user',
        source: 'voice',
        text: 'Make another idea.',
      },
      {
        id: 'older-voice-request-reply',
        role: 'assistant',
        source: 'voice',
        text: 'The older native result remains available.',
      },
    );
  }, eventId);
  await screen(page, '#chat/' + eventId);
  await expect(
    page
      .locator('.event-chat-message.assistant')
      .filter({ hasText: 'The older native result remains available.' }),
  ).toBeVisible();
  await expect(page.locator('summary', { hasText: 'Task result' })).toHaveCount(
    0,
  );
});

test('closing voice before native completion retains the canonical task result without spoken output', async ({
  page,
}) => {
  await installVoice(page);
  await page.evaluate(() => {
    window.__agentFixtureCall = () =>
      new Promise((resolve) => {
        window.__finishNativeVoiceTask = () =>
          resolve({
            status: 'completed',
            text: 'Saved while voice was closed.',
            canvasIds: [],
            backgroundWork: false,
          });
      });
  });
  await screen(page, '#chat/' + eventId);
  await page.getByRole('button', { name: 'Start voice conversation' }).click();
  await page.evaluate(() => window.__agentQA.transcript('Prepare a new idea'));
  await expect
    .poll(() => page.evaluate(() => typeof window.__finishNativeVoiceTask))
    .toBe('function');
  await page
    .getByRole('button', { name: 'Close voice and return to typing' })
    .click();
  await page.evaluate(() => window.__finishNativeVoiceTask());
  const disclosure = page
    .locator('details.agent-tool')
    .filter({ has: page.locator('summary', { hasText: 'Task result' }) });
  await expect(disclosure).toHaveCount(1);
  await disclosure.locator('summary').click();
  await expect(
    disclosure.getByText('Saved while voice was closed.', { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        (eventId) =>
          window.__eventQA.events
            .get(eventId)
            .messages.some(
              (message) => message.text === 'Saved while voice was closed.',
            ),
        eventId,
      ),
    )
    .toBe(true);
});

test('voice connects over Live, acknowledges instantly, dispatches natively and closes cleanly', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installVoice(page);
  await screen(page, '#chat/' + eventId);
  const start = page.getByRole('button', { name: 'Start voice conversation' });
  await expect(start).toBeEnabled();
  await start.click();
  const voice = page.getByRole('toolbar', { name: 'Voice conversation' });
  await expect(voice).toHaveAttribute('data-state', 'listening');
  await expect(voice.getByRole('alert')).toHaveCount(0);

  // One spoken turn: transcript fragments plus a client delegation request.
  await page.evaluate(() =>
    window.__agentQA.transcript('Summarize this event for me.'),
  );
  // The speakable acknowledgement must arrive while matching and native
  // dispatch still run in the background.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__agentQA.voiceSent.filter(
            (event) =>
              event.type === 'session.commentary.append' &&
              event.content === 'Got it — working on that now.',
          ).length,
      ),
    )
    .toBe(1);
  // The delegation result returns through the same dispatcher as typed Chat.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__agentQA.voiceSent.filter(
            (event) =>
              event.type === 'session.commentary.append' &&
              event.content.includes('Heard your spoken request'),
          ).length,
      ),
    )
    .toBe(1);
  const messages = await page.evaluate(
    (eventId) => window.__eventQA.events.get(eventId).messages.slice(-2),
    eventId,
  );
  expect(messages[0]).toMatchObject({
    role: 'user',
    text: 'Summarize this event for me.',
  });
  expect(messages[1]).toMatchObject({
    role: 'assistant',
    text: 'Heard your spoken request and kept the posters unchanged.',
  });
  // Barge-in: talking over assistant speech tells the model to yield instead
  // of talking on. No delegation is created, so no native work starts.
  await page.evaluate(() => {
    const emit = (event) =>
      window.__agentQA.channel.onmessage({ data: JSON.stringify(event) });
    emit({
      type: 'session.output_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'Here is a long answer that keeps going',
      start_ms: 12000,
      end_ms: 12800,
    });
    emit({
      type: 'session.input_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'Stop, I meant Friday',
      start_ms: 14000,
      end_ms: 14800,
    });
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__agentQA.voiceSent.filter(
            (event) =>
              event.type === 'session.instructions.append' &&
              event.content.includes('interrupted'),
          ).length,
      ),
    )
    .toBe(1);
  // A yield cue swallowed while ducked is heard by nobody: it must never be
  // journaled to chat, while the actually-heard answer still is. The wait
  // covers the filler's own persist-eligibility window plus settlement passes,
  // so its absence is meaningful rather than merely early.
  await page.evaluate(() => {
    window.__agentQA.channel.onmessage({
      data: JSON.stringify({
        type: 'session.output_transcript.delta',
        event_id: crypto.randomUUID(),
        delta: 'Go ahead',
        start_ms: 20000,
        end_ms: 20800,
      }),
    });
  });
  await page.waitForTimeout(3000);
  const journaled = await page.evaluate((eventId) => {
    const stored = window.__eventQA.messages?.get(eventId) ?? [];
    const campaign = window.__eventQA.events.get(eventId).messages ?? [];
    return [...stored, ...campaign].map((message) => message.text);
  }, eventId);
  expect(journaled.some((text) => text.includes('long answer'))).toBe(true);
  expect(journaled.some((text) => text.includes('Go ahead'))).toBe(false);
  // Live appends never carry executable tools or function-call responses.
  const sent = await page.evaluate(() => window.__agentQA.voiceSent);
  expect(
    sent.every(
      (event) => !('tools' in event) && event.type !== 'response.create',
    ),
  ).toBe(true);
  await expect(voice.getByRole('alert')).toHaveCount(0);

  // Mute only gates the microphone track; native work is unaffected.
  await voice
    .getByRole('button', { name: 'Mute microphone', exact: true })
    .click();
  await expect(voice).toHaveAttribute('data-state', 'muted');
  expect(
    await page.evaluate(
      () => window.__agentQA.voiceStream.getAudioTracks()[0].enabled,
    ),
  ).toBe(false);

  // Closing voice releases audio without stopping native work.
  await voice
    .getByRole('button', { name: 'Close voice and return to typing' })
    .click();
  await expect(voice).toHaveCount(0);
  const cleanup = await page.evaluate(() => ({
    track: window.__agentQA.voiceStream.getAudioTracks()[0].readyState,
  }));
  expect(cleanup.track).toBe('ended');
  expect(errors).toEqual([]);
});
