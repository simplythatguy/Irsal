import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCaptionContextLookup,
  groundContext,
  captionResearchInput,
} from '../lib/caption-context.ts';
import {
  captionIdentityIssues,
  captionIssues,
  usedCaptionContext,
} from '../lib/caption-quality.ts';
import { sampleCampaign } from '../lib/document.ts';
const now = Date.parse('2026-09-10T18:00:00Z');
const item = {
  phrase: 'latte art',
  relevance: 'The event is a latte art competition.',
  sourceUrl: 'https://coffee.example/news/competition',
  sourceTitle: 'Coffee competition',
  publishedAt: '2026-09-09',
  region: 'Bristol',
  language: 'English',
};

test('only retrieved, recent and valid dates become caption context', () => {
  const findings = {
    items: [
      item,
      { ...item, phrase: 'stale', publishedAt: '2026-08-20' },
      { ...item, phrase: 'future', publishedAt: '2026-09-11' },
      {
        ...item,
        phrase: 'invented link',
        sourceUrl: 'https://unretrieved.example/',
      },
      { ...item, phrase: 'invalid day', publishedAt: '2026-09-32' },
      { ...item, phrase: 'latte art' },
    ],
  };
  const context = groundContext(
    findings,
    [item.sourceUrl + '?utm_source=search'],
    now,
  );
  assert.deepEqual(
    context.items.map((x) => x.phrase),
    ['latte art'],
  );
  assert.equal(context.status, 'checked');
  assert.equal(context.checkedAt, new Date(now).toISOString());
  const aging = groundContext(
    { items: [{ ...item, publishedAt: '2026-09-04' }] },
    [item.sourceUrl],
    now,
  );
  assert.equal(Date.parse(aging.expiresAt), Date.parse('2026-09-11T00:00:00Z'));
});

test('concurrent rewrites share a live lookup and expired results are fetched again', async () => {
  let clock = now,
    calls = 0,
    release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const lookup = createCaptionContextLookup({
    now: () => clock,
    request: async (_url, init) => {
      calls++;
      const body = JSON.parse(init.body);
      assert.equal(body.tools[0].type, 'web_search');
      assert.equal(body.tool_choice, 'required');
      assert.equal(body.max_tool_calls, 2);
      assert.equal(body.reasoning.effort, 'low');
      assert.equal(body.store, false);
      assert.deepEqual(body.include, ['web_search_call.action.sources']);
      await gate;
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'web_search_call',
            action: { sources: [{ type: 'url', url: item.sourceUrl }] },
          },
          {
            type: 'message',
            content: [
              { type: 'output_text', text: JSON.stringify({ items: [item] }) },
            ],
          },
        ],
      });
    },
  });
  const event = sampleCampaign().event,
    options = { apiKey: 'test-key', model: 'gpt-6-astra' };
  const first = lookup(event, 'instagram', options),
    simultaneous = lookup(event, 'instagram', options);
  assert.equal(calls, 1);
  release();
  const [a, b] = await Promise.all([first, simultaneous]);
  assert.deepEqual(a, b);
  assert.equal(a.items.length, 1);
  assert.equal((await lookup(event, 'instagram', options)).cached, true);
  assert.equal(calls, 1);
  clock += 6 * 60 * 60 * 1000 + 1;
  await lookup(event, 'instagram', options);
  assert.equal(calls, 2);
  await lookup({ ...event, title: 'Different event' }, 'instagram', options);
  assert.equal(calls, 3);
});

test('failed or ungrounded research is never represented as a current check', async () => {
  let calls = 0;
  const lookup = createCaptionContextLookup({
    now: () => now,
    request: async () => {
      calls++;
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              { type: 'output_text', text: JSON.stringify({ items: [item] }) },
            ],
          },
        ],
      });
    },
  });
  const event = sampleCampaign().event,
    options = { apiKey: 'test-key', model: 'gpt-6-astra' };
  assert.equal(
    (await lookup(event, 'instagram', options)).status,
    'unavailable',
  );
  assert.equal((await lookup(event, 'instagram', options)).items.length, 0);
  assert.equal(calls, 2);
  assert.equal(
    (await lookup(event, 'instagram', { ...options, enabled: false })).status,
    'off',
  );
  assert.equal(
    (await lookup(event, 'instagram', { model: options.model })).status,
    'unavailable',
  );
  assert.equal(calls, 2);
  const timeout = createCaptionContextLookup({
    request: async () => {
      throw new DOMException('Timed out', 'TimeoutError');
    },
  });
  assert.equal(
    (await timeout(event, 'linkedin', options)).status,
    'unavailable',
  );
});

test('research contact filtering and source links cannot create event registration links', () => {
  const event = {
    ...sampleCampaign().event,
    title: 'Coffee workshop',
    description:
      'Latte art. Email hello@cafe.example or +44 1234 567890. Register at https://cafe.example/tickets.',
    website: 'cafe.example/tickets',
  };
  const research = JSON.stringify(captionResearchInput(event, 'instagram'));
  assert.ok(!research.includes('hello@'));
  assert.ok(!research.includes('1234'));
  assert.ok(!research.includes('cafe.example'));
  assert.match(research, /Latte art/);
  const context = groundContext({ items: [item] }, [item.sourceUrl], now);
  assert.deepEqual(
    captionIssues(
      'Latte art. Register at https://cafe.example/tickets.',
      ['context-1'],
      event,
      context,
    ),
    [],
  );
  assert.equal(
    captionIssues(
      'Register at https://coffee.example/news/competition',
      [],
      event,
      context,
    ).length,
    1,
  );
  assert.equal(
    captionIssues('Coffee workshop', ['fake'], event, context).length,
    1,
  );
  assert.deepEqual(
    usedCaptionContext('Latte art workshop', ['context-1'], context),
    ['context-1'],
  );
  assert.deepEqual(
    usedCaptionContext('Coffee workshop', ['context-1'], context),
    [],
  );
});

test('generated captions preserve the event identity without requiring forbidden punctuation', () => {
  assert.deepEqual(
    captionIdentityIssues(
      'Come to Community Evening for tea.',
      'Community Evening',
    ),
    [],
  );
  assert.equal(
    captionIdentityIssues('Come for tea with neighbours.', 'Community Evening')
      .length,
    1,
  );
  assert.deepEqual(
    captionIdentityIssues('Join us for Art, Together.', 'Art — Together'),
    [],
  );
  assert.deepEqual(
    captionIdentityIssues('ندعوكم إلى لقاء الجيران يوم السبت.', 'لقاء الجيران'),
    [],
  );
  assert.equal(
    captionIdentityIssues('Join our workshop series.', 'Work').length,
    1,
  );
});

test('captions cannot invent an event duration or countdown from a start time', () => {
  const context = { items: [] };
  const withoutDuration = {
    ...sampleCampaign().event,
    description: 'Coffee and conversation. Starts at 10 AM.',
  };
  assert.match(
    captionIssues(
      'Step away for a couple of hours over coffee.',
      [],
      withoutDuration,
      context,
    ).join(' '),
    /duration/,
  );
  assert.match(
    captionIssues('A 90-minute workshop.', [], withoutDuration, context).join(
      ' ',
    ),
    /duration/,
  );
  assert.deepEqual(
    captionIssues(
      'Take a moment to enjoy coffee.',
      [],
      withoutDuration,
      context,
    ),
    [],
  );
  assert.deepEqual(
    captionIssues(
      'Join the two-hour workshop.',
      [],
      { ...withoutDuration, description: 'A 2 hour workshop.' },
      context,
    ),
    [],
  );
  assert.deepEqual(
    captionIssues('Join us for 90 minutes.', [], withoutDuration, context, [
      { id: 'duration', before: '', after: 'The session lasts 90 minutes.' },
    ]),
    [],
  );
});
