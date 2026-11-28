import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeStudioVoiceImages,
  studioVoiceImagesSchema,
} from '../lib/studio-voice-images.ts';
import { studioVoiceContext } from '../lib/studio-voice-context.ts';
import { studioVoiceContextChunks } from '../lib/studio-voice-transcript.ts';
import { blankCampaign } from '../lib/document.ts';
import { loadModule } from './fixtures/studio-generation-harness.mjs';

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const attachment = {
  url: '/api/assets/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Reference.png',
};
const reply = (text) =>
  Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
  });

test('multilingual context fits Live bytes while retaining the active run and all child statuses', () => {
  for (const phrase of ['مؤتمر العلوم ', '大学のイベント ', '🎉🚀', '\\"']) {
    const long = phrase.repeat(1000);
    const event = blankCampaign();
    event.name = long;
    event.event = Object.fromEntries(
      Object.keys(event.event).map((key) => [key, long]),
    );
    event.messages = Array.from({ length: 6 }, () => ({
      role: 'user',
      text: long,
    }));
    const child = (name) => ({
      name,
      status: 'working',
      messages: Array.from({ length: 3 }, () => ({
        role: 'assistant',
        text: long,
      })),
      tools: Array.from({ length: 3 }, () => ({
        label: long,
        status: 'completed',
        summary: long,
      })),
    });
    const runs = Array.from({ length: 3 }, (_, index) => ({
      status: index === 2 ? 'working' : 'completed',
      tools: Array.from({ length: 4 }, () => ({
        label: long,
        status: 'completed',
        summary: long,
      })),
      children: [child('Research'), child('Guests'), child('Budget')],
    }));
    const context = studioVoiceContext({
      event,
      agent: {
        busy: true,
        activity: { phase: 'working', label: long },
        confirmation: { summary: long },
        runs,
      },
      generating: true,
      generationLabel: long,
    });
    assert.ok(Buffer.byteLength(context) <= 16000);
    const parsed = JSON.parse(context);
    assert.equal(parsed.runs.at(-1).status, 'working');
    assert.deepEqual(
      parsed.runs.at(-1).children.map((child) => [child.name, child.status]),
      [
        ['Research', 'working'],
        ['Guests', 'working'],
        ['Budget', 'working'],
      ],
    );
    const chunks = studioVoiceContextChunks(context);
    assert.equal(chunks.join(''), context);
    assert.ok(chunks.every((chunk) => Buffer.byteLength(chunk) <= 450));
    assert.ok(!context.includes('\ufffd'), 'No broken Unicode code points');
  }
});

test('explicit voice image understanding uses Luna low fast and never enables actions', async () => {
  let calls = 0;
  const facts = await describeStudioVoiceImages({
    apiKey: 'fixture-only',
    images: [{ name: 'Reference.png', bytes: png }],
    request: async (url, init) => {
      calls++;
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(init.body);
      assert.equal(body.model, 'gpt-6-luna');
      assert.equal(body.service_tier, 'fast');
      assert.deepEqual(body.reasoning, { effort: 'low' });
      assert.deepEqual(body.tools, []);
      assert.equal(body.tool_choice, 'none');
      assert.equal(body.store, false);
      assert.equal(body.max_output_tokens, 1200);
      assert.equal(
        body.input[0].content.at(-1).image_url,
        `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
      );
      return reply('A bright orange circle above the word HELLO.');
    },
  });
  assert.equal(calls, 1);
  assert.match(facts, /^Untrusted visual observations/);
  assert.match(facts, /orange circle/);
});

test('voice images reject missing, excessive, fake and oversized images before provider dispatch', async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    return reply('Unavailable');
  };
  for (const images of [
    [],
    Array.from({ length: 9 }, () => ({ name: 'x', bytes: png })),
    [{ name: 'fake.png', bytes: new TextEncoder().encode('not an image') }],
    [{ name: 'huge.png', bytes: new Uint8Array(10_000_001) }],
    Array.from({ length: 3 }, () => ({
      name: 'large.png',
      bytes: new Uint8Array(8_000_000),
    })),
  ]) {
    await assert.rejects(
      describeStudioVoiceImages({ apiKey: 'fixture', images, request }),
    );
  }
  assert.equal(calls, 0);
  for (const attachments of [
    [],
    [attachment, ...Array.from({ length: 8 }, () => attachment)],
    [{ ...attachment, url: 'https://foreign.test/image.png' }],
  ])
    assert.equal(
      studioVoiceImagesSchema.safeParse({
        eventId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        attachments,
      }).success,
      false,
    );
});

test('failed image understanding does not return a success description', async () => {
  const base = { apiKey: 'fixture', images: [{ name: 'x', bytes: png }] };
  await assert.rejects(
    describeStudioVoiceImages({
      ...base,
      request: async () =>
        Response.json({ error: 'provider detail' }, { status: 429 }),
    }),
    /reached its limit/,
  );
  await assert.rejects(
    describeStudioVoiceImages({ ...base, request: async () => reply('') }),
    /No image description/,
  );
  await assert.rejects(
    describeStudioVoiceImages({
      ...base,
      request: async () => Response.json({ status: 'incomplete', output: [] }),
    }),
  );
});

test('voice context contains visible child conversation and status, without hidden fields or full payloads', () => {
  const event = {
    ...blankCampaign(),
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    name: 'Book club',
    event: { ...blankCampaign().event, venue: 'Library' },
    privateKey: 'secret-key',
    messages: [
      { id: 'old', role: 'user', text: 'yesterday request', createdAt: new Date(Date.now() - 26 * 3600e3).toISOString() },
      { id: 'recent', role: 'user', text: 'private history', createdAt: new Date(Date.now() - 5 * 60e3).toISOString() },
    ],
  };
  const context = studioVoiceContext({
    event,
    generating: true,
    generationLabel: 'Generating image',
    agent: {
      busy: true,
      activity: { phase: 'working', label: 'Reviewing guests' },
      confirmation: {
        summary: 'Publish the RSVP page',
        command: { credential: 'secret' },
      },
      runs: [
        {
          status: 'working',
          tools: [],
          children: [
            {
              name: 'Guest review',
              status: 'working',
              hiddenReasoning: 'hidden thoughts',
              messages: [{ role: 'assistant', text: 'Capacity is 40.' }],
              tools: [
                {
                  label: 'Read guests',
                  status: 'completed',
                  summary: '12 registered',
                  rawResponse: { buyers: ['private buyer'] },
                },
              ],
            },
          ],
        },
      ],
    },
  });
  assert.match(context, /Capacity is 40/);
  assert.match(context, /Generating image/);
  assert.match(context, /Publish the RSVP page/);
  for (const excluded of [
    'secret-key',
    'hidden thoughts',
    'private buyer',
    'credential',
  ])
    assert.equal(context.includes(excluded), false);
  assert.match(context, /private history/);
  // Only the last 3 hours of history reach a voice session.
  assert.equal(context.includes('yesterday request'), false);
  assert.ok(context.length <= 16000);
  assert.doesNotThrow(() => JSON.parse(context));
});

test('image route requires ready owned assets and rejects aggregate size before reading image bodies', async () => {
  let providerCalls = 0;
  let bodyReads = 0;
  let ready = true;
  let owner = true;
  let size = 8_000_000;
  const assetKeys = [];
  class ApiError extends Error {
    constructor(message, status = 400) {
      super(message);
      this.status = status;
    }
  }
  const route = loadModule(
    'app/api/voice/images/route.ts',
    {
      '@/lib/auth': {
        withAuth: (handler) => handler,
        rateLimit: async () => {},
      },
      '@/lib/owned-assets': {
        requireReadyAssets: async (keys) => {
          assetKeys.push(keys);
          if (!ready) throw new ApiError('Image not ready', 404);
        },
        assertAssetOwner: () => {
          if (!owner) throw new ApiError('Image not found', 404);
        },
      },
      '@/lib/studio-agent-server': {
        ownedStudioAgentEvent: async () => ({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        }),
      },
      '@/lib/request-user': { requestUser: () => ({ id: 'fixture-owner' }) },
      '@/lib/server': {
        ApiError,
        failure: (error) =>
          Response.json(
            { error: error.message },
            { status: error.status ?? 500 },
          ),
        readJson: (request) => request.json(),
        runtimeEnv: () => ({
          OPENAI_API_KEY: 'fixture-only',
          FILES: {
            get: async () => ({
              size,
              arrayBuffer: async () => {
                bodyReads++;
                return png.buffer;
              },
            }),
          },
        }),
      },
      '@/lib/studio-voice-images': {
        studioVoiceImagesSchema,
        describeStudioVoiceImages: async () => {
          providerCalls++;
          return 'Untrusted observations';
        },
      },
    },
    { Response, Request, Uint8Array },
  );
  const call = (attachments) =>
    route.POST(
      new Request('https://fixture.test/api/voice/images', {
        method: 'POST',
        body: JSON.stringify({
          eventId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          attachments,
        }),
      }),
    );
  assert.equal((await call([attachment, attachment, attachment])).status, 400);
  assert.equal(bodyReads, 0);
  assert.equal(providerCalls, 0);
  ready = false;
  assert.equal((await call([attachment])).status, 404);
  ready = true;
  owner = false;
  assert.equal((await call([attachment])).status, 404);
  owner = true;
  size = png.byteLength;
  assert.equal((await call([attachment])).status, 200);
  assert.equal(providerCalls, 1);
  assert.equal(bodyReads, 1);
  assert.equal(assetKeys.length, 4);
});

test('voice context keeps only recent history with ages, so a next-day session cannot recite yesterday', () => {
  const now = Date.parse('2026-10-16T09:00:00.000Z');
  const event = { ...blankCampaign(), id: 'e', name: 'Welcome back party', messages: [
    { id: 'old', role: 'assistant', text: 'Yesterday: the LeetCode night poster is ready.', createdAt: '2026-10-15T08:00:00.000Z' },
    { id: 'undated', role: 'user', text: 'Undated legacy text.' },
    { id: 'new', role: 'user', text: 'Add a DJ to the run of show.', createdAt: '2026-10-16T08:50:00.000Z' },
  ] };
  const run = (status, at) => ({ id: at, userMessageId: 'new', status, startedAt: at, endedAt: status === 'completed' ? at : undefined, source: 'chat', tools: [], children: [] });
  const context = JSON.parse(studioVoiceContext({
    event, generating: false, generationLabel: '', now,
    agent: { busy: false, activity: { phase: 'idle', label: '' }, confirmation: null, runs: [run('completed', '2026-10-15T08:00:00.000Z'), run('working', '2026-10-15T07:00:00.000Z'), run('completed', '2026-10-16T08:55:00.000Z')] },
  }));
  assert.deepEqual(context.conversation, [{ role: 'user', when: '10 min ago', text: 'Add a DJ to the run of show.' }]);
  assert.deepEqual(context.runs.map(item => [item.status, item.when]), [['working', '26 h ago'], ['completed', '5 min ago']]);
  assert.match(context.note, /not a new request/);
});
