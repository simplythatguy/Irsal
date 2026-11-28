import test from 'node:test';
import assert from 'node:assert/strict';
import { searchStudioWeb } from '../lib/studio-web-search.ts';
import {
  humanContactSchema,
  studioWebSearchInputSchema,
} from '../lib/studio-research.ts';

const answer = () => ({
  status: 'completed',
  output: [
    {
      type: 'reasoning',
      summary: [{ text: 'Private reasoning must be excluded.' }],
    },
    {
      type: 'web_search_call',
      status: 'completed',
      action: {
        type: 'search',
        query: 'public community event guide',
        sources: [{ type: 'url', url: 'https://example.test/guide' }],
      },
    },
    {
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'output_text',
          text: 'Review the event application guide. [1](https://example.test/guide)',
          annotations: [
            {
              type: 'url_citation',
              url: 'https://example.test/guide',
              title: 'Official guide',
            },
          ],
        },
      ],
    },
  ],
});
const options = {
  query: 'Find a public community event application guide',
  env: { XAI_API_KEY: 'fixture-xai-key' },
};

test('typed research sends only the bounded public query to Grok search and returns text with sources', async () => {
  const result = await searchStudioWeb({
    ...options,
    request: async (url, init) => {
      assert.equal(url, 'https://api.x.ai/v1/responses');
      assert.equal(init.headers.Authorization, 'Bearer fixture-xai-key');
      const body = JSON.parse(init.body);
      assert.equal(body.model, 'grok-4.7');
      assert.equal(body.store, false);
      assert.equal(body.max_turns, 2);
      assert.deepEqual(body.tools, [{ type: 'web_search' }]);
      assert.deepEqual(body.include, ['web_search_call.action.sources']);
      assert.equal(body.input[1].content, options.query);
      assert.equal(body.input.length, 2);
      assert.ok(!('event' in body) && !('instructions' in body));
      return Response.json(answer());
    },
  });
  assert.equal(
    result.text,
    'Review the event application guide. [1](https://example.test/guide)',
  );
  assert.deepEqual(result.sources, [
    { title: 'Official guide', url: 'https://example.test/guide' },
  ]);
  assert.ok(!JSON.stringify(result).includes('Private reasoning'));
  assert.ok(!Number.isNaN(Date.parse(result.checkedAt)));
});

test('research prioritizes cited links, dedupes sources and rejects unsafe addresses', async () => {
  const body = answer();
  body.output[1].action.sources = Array.from({ length: 10 }, (_, i) => ({
    type: 'url',
    url: `https://example.test/discovered-${i}`,
  }));
  body.output[2].content[0].annotations.push(
    { type: 'url_citation', url: 'javascript:alert(1)', title: 'Unsafe' },
    {
      type: 'url_citation',
      url: 'https://user:password@example.test/private',
      title: 'Credential URL',
    },
    {
      type: 'url_citation',
      url: 'https://example.test/guide',
      title: 'Repeated',
    },
  );
  const result = await searchStudioWeb({
    ...options,
    request: async () => Response.json(body),
  });
  assert.equal(result.sources.length, 6);
  assert.deepEqual(result.sources[0], {
    title: 'Official guide',
    url: 'https://example.test/guide',
  });
  assert.ok(
    result.sources.every((source) =>
      source.url.startsWith('https://example.test/'),
    ),
  );
});

for (const variant of [
  'no-search',
  'failed-search',
  'unfinished-search',
  'missing-search-status',
  'no-answer',
  'no-sources',
  'incomplete',
]) {
  test(`research rejects an unverified ${variant} response`, async () => {
    const body = answer();
    if (variant === 'no-search') body.output.splice(1, 1);
    if (variant === 'failed-search') body.output[1].status = 'failed';
    if (variant === 'unfinished-search') body.output[1].status = 'in_progress';
    if (variant === 'missing-search-status') delete body.output[1].status;
    if (variant === 'no-answer') body.output.pop();
    if (variant === 'no-sources') {
      body.output[1].action.sources = [];
      body.output[2].content[0].annotations = [];
    }
    if (variant === 'incomplete') body.status = 'incomplete';
    await assert.rejects(
      searchStudioWeb({ ...options, request: async () => Response.json(body) }),
      /completed web search|verifiable web-search answer/,
    );
  });
}

test('research handles missing provider access, rate limits and cancellation without retrying', async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    return new Response('', { status: 429 });
  };
  await assert.rejects(
    searchStudioWeb({ ...options, env: {}, request }),
    /server connection/,
  );
  assert.equal(calls, 0);
  await assert.rejects(
    searchStudioWeb({ ...options, request }),
    /provider limit/,
  );
  assert.equal(calls, 1);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    searchStudioWeb({
      ...options,
      signal: controller.signal,
      request: async (_, init) => {
        init.signal.throwIfAborted();
      },
    }),
    { name: 'AbortError' },
  );
});

test('an event-inspiration search reports provider deadline failure without claiming results or retrying', async () => {
  for (const stage of ['request', 'response-body']) {
    let calls = 0;
    await assert.rejects(
      searchStudioWeb({
        ...options,
        query:
          'Latest tech events in San Francisco to help me generate event-planning ideas',
        request: async () => {
          calls++;
          const timeout = new DOMException(
            'The operation was aborted due to timeout',
            'TimeoutError',
          );
          if (stage === 'request') throw timeout;
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.error(timeout);
              },
            }),
          );
        },
      }),
      (error) => {
        assert.equal(error.name, 'StudioAgentError');
        assert.equal(error.status, 504);
        assert.match(error.message, /search timed out.*verified result/i);
        return true;
      },
    );
    assert.equal(calls, 1, `${stage} timeout must not repeat the search`);
  }
});

test('user cancellation during search remains cancellation rather than a provider timeout', async () => {
  const controller = new AbortController();
  await assert.rejects(
    searchStudioWeb({
      ...options,
      signal: controller.signal,
      request: async () => {
        controller.abort();
        throw new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError',
        );
      },
    }),
    { name: 'AbortError' },
  );
});

test('handoff accepts only a configured international number and search inputs cannot carry private extra data', () => {
  assert.ok(
    humanContactSchema.safeParse({
      available: true,
      name: 'Team support',
      phone: '+15551234567',
    }).success,
  );
  for (const phone of [
    'tel:+15551234567',
    '+15551234567;ext=5',
    '911',
    'javascript:alert(1)',
  ])
    assert.ok(
      !humanContactSchema.safeParse({
        available: true,
        name: 'Team support',
        phone,
      }).success,
    );
  assert.ok(
    !studioWebSearchInputSchema.safeParse({
      eventId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      revision: 1,
      userMessageId: 'message',
      query: 'guide',
      event: { guests: ['private'] },
    }).success,
  );
});
