import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

for (const width of [1440, 390])
  test(`Chat shows one request spinner and no border animation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await installStudio(page);
    await page.evaluate(() => {
      const fixtureFetch = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const url = new URL(
          typeof input === 'string' ? input : input.url,
          location.href,
        );
        if (url.pathname === '/api/studio-agent' && init.method === 'POST') {
          await new Promise((resolve, reject) => {
            window.__releaseChatReply = resolve;
            init.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            );
          });
        }
        return fixtureFetch(input, init);
      };
    });
    await screen(page, '#chat/' + eventId);
    const composer = page.getByRole('textbox', { name: 'Message Irsal' });
    const conversation = page.getByRole('region', {
      name: 'Event conversation',
    });
    await composer.fill('Hello from the loading indicator test');
    await composer.press('Enter');
    await expect(
      conversation.locator('.agent-run[data-status="thinking"]'),
    ).toBeVisible();
    await expect(conversation.locator('.animate-spin')).toHaveCount(1);
    await expect(page.locator('.studio-working-frame')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Stop assistant', exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.__releaseChatReply());
    // A finished run with nothing to show leaves no row of its own (finished runs drop their
    // "Completed" heading); what remains is that nothing is still thinking.
    await expect(
      conversation.locator('.agent-run:not([data-status="completed"])'),
    ).toHaveCount(0);
    await expect(conversation.locator('.animate-spin')).toHaveCount(0);

    await composer.fill('Hello again');
    await page
      .getByRole('button', { name: 'Send message', exact: true })
      .click();
    await expect(
      conversation.locator('.agent-run[data-status="thinking"]'),
    ).toBeVisible();
    await expect(conversation.locator('.animate-spin')).toHaveCount(1);
    await page.evaluate(() => window.__releaseChatReply());
    // A finished run with nothing to show leaves no row of its own (finished runs drop their
    // "Completed" heading); what remains is that nothing is still thinking.
    await expect(
      conversation.locator('.agent-run:not([data-status="completed"])'),
    ).toHaveCount(0);
    await expect(conversation.locator('.animate-spin')).toHaveCount(0);
  });

test('Chat sends through the native browser fetch without an illegal receiver', async ({
  page,
}) => {
  const requests = [];
  await page.route('**/api/**', async (route) => {
    if (new URL(route.request().url()).pathname !== '/api/studio-agent')
      return route.fulfill({
        status: 503,
        json: { error: 'Blocked by the UI fixture.' },
      });
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        status: 'completed',
        text: 'Hello from the local chat test.',
        canvasIds: [],
        backgroundWork: false,
      },
    });
  });
  await page.goto('/');
  const result = await page.evaluate(async (eventId) => {
    const { StudioAgentSession } = await import('/lib/studio-agent-client.ts');
    const messages = [];
    let snapshot;
    const session = new StudioAgentSession(
      {
        eventId,
        getContext: async () => ({ eventId, revision: 1, capabilities: [] }),
        appendMessages: async (added) => {
          messages.push(...added);
        },
        execute: async () => {
          throw Error('No native actions allowed in this test.');
        },
      },
      (value) => {
        snapshot = value;
      },
    );
    const reply = await session.send('Hello');
    session.dispose();
    return { reply, error: snapshot.error, messages };
  }, eventId);
  expect(result.error).toBeNull();
  expect(result.reply).toBe('Hello from the local chat test.');
  expect(result.messages.map(({ role, text }) => ({ role, text }))).toEqual([
    { role: 'user', text: 'Hello' },
    { role: 'assistant', text: 'Hello from the local chat test.' },
  ]);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    kind: 'start',
    eventId,
    revision: 1,
    userMessageId: result.messages[0].id,
  });
});

test('Chat composer sends by button and Enter and clears successful drafts', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#chat/' + eventId);
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  for (const [text, submit] of [
    [
      'Hello from the Send button',
      () =>
        page.getByRole('button', { name: 'Send message', exact: true }).click(),
    ],
    ['Hello from the Enter key', () => composer.press('Enter')],
  ]) {
    await composer.fill(text);
    await submit();
    await expect(composer).toHaveValue('');
    await expect(
      page.getByRole('region', { name: 'Event conversation' }),
    ).toContainText(text);
    const messages = await page.evaluate(
      (eventId) => window.__eventQA.events.get(eventId).messages,
      eventId,
    );
    expect(messages.at(-2)).toMatchObject({ role: 'user', text });
    expect(messages.at(-1).role).toBe('assistant');
  }
});

for (const width of [1440, 390])
  test(`Chat keeps the transcript stable while history refreshes at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await installStudio(page);
    await screen(page, '#chat/' + eventId);
    const composer = page.getByRole('textbox', { name: 'Message Irsal' });
    const conversation = page.getByRole('region', {
      name: 'Event conversation',
    });
    const historyControl = conversation.locator(
      'section[aria-label="Conversation history"]',
    );
    await expect(conversation.locator('.event-chat-turn').first()).toBeVisible();
    await expect(historyControl).toHaveCount(0);
    const firstTop = () =>
      page.evaluate(
        () => document.querySelector('[data-message-id]')?.offsetTop ?? -1,
      );
    const revisionOf = () =>
      page.evaluate(
        (id) => window.__eventQA.events.get(id)?.revision ?? -1,
        eventId,
      );
    const startTop = await firstTop();
    const startRevision = await revisionOf();
    // Stall stored-history reads so the background refresh after the message
    // save stays in flight while asserting. A top-mounted loader would shift
    // every existing row for the duration of that refresh.
    await page.evaluate(() => {
      window.__historyReleases = [];
      const fixtureFetch = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const url = new URL(
          typeof input === 'string' ? input : input.url,
          location.href,
        );
        if (
          /^\/api\/designs\/[^/]+\/messages/.test(url.pathname) &&
          (init.method ?? 'GET') === 'GET'
        ) {
          await new Promise((resolve) =>
            window.__historyReleases.push(resolve),
          );
        }
        return fixtureFetch(input, init);
      };
    });
    await composer.fill('Hello from the history stability test');
    await composer.press('Enter');
    await expect(
      conversation.locator('.agent-run[data-status="thinking"]'),
    ).toBeVisible();
    await expect
      .poll(async () => revisionOf(), { timeout: 10_000 })
      .toBeGreaterThan(startRevision);
    await expect
      .poll(
        async () => page.evaluate(() => window.__historyReleases.length),
        { timeout: 10_000 },
      )
      .toBeGreaterThan(0);
    await expect(historyControl).toHaveCount(0);
    expect(await firstTop()).toBe(startTop);
    await page.evaluate(() =>
      window.__historyReleases.splice(0).forEach((release) => release()),
    );
    // A finished run with nothing to show leaves no row of its own (finished runs drop their
    // "Completed" heading); what remains is that nothing is still thinking.
    await expect(
      conversation.locator('.agent-run:not([data-status="completed"])'),
    ).toHaveCount(0);
    await expect(conversation).toContainText(
      'Hello from the history stability test',
    );
    await expect(historyControl).toHaveCount(0);
    expect(await firstTop()).toBe(startTop);
  });
