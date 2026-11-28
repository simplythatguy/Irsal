import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  generateGeminiStructured,
  GeminiError,
  geminiResponseSchema,
} from '../lib/gemini.ts';
import { FONT_IDS } from '../lib/fonts.ts';
import { documentSchema, eventSchema } from '../lib/validation.ts';
import { sampleCampaign } from '../lib/document.ts';
import { generationInput } from '../lib/generation-input.ts';

const config = {
  apiKey: 'test-secret-do-not-disclose',
  model: 'gemini-3.8-flash',
};

test('large font catalogs remain runtime-validated without repeated provider enum states', () => {
  const schema = z.object({ font: z.enum(FONT_IDS) });
  const transport = geminiResponseSchema(schema);
  assert.equal(transport.properties.font.enum, undefined);
  assert.match(transport.properties.font.description, /rakkas/);
  assert.equal(
    schema.safeParse({ font: 'not-an-installed-font' }).success,
    false,
  );
  assert.equal(schema.safeParse({ font: 'rakkas' }).success, true);
});
const designSchema = z.object({
  event: eventSchema,
  document: documentSchema,
  message: z.string().max(800),
});
const fixture = () => {
  const campaign = sampleCampaign();
  return {
    event: campaign.event,
    document: campaign.document,
    message: 'Updated the title.',
  };
};
const answer = (value, finishReason = 'STOP') =>
  Response.json({
    candidates: [
      { finishReason, content: { parts: [{ text: JSON.stringify(value) }] } },
    ],
  });

test('a first prompt excludes demo artwork while retaining user attachments', () => {
  const campaign = sampleCampaign();
  assert.deepEqual(generationInput(campaign, 'A community dinner'), {
    brief: 'A community dinner',
    assets: [],
    campaignId: null,
  });
  campaign.document.layers.push({
    ...campaign.document.layers.find((layer) => layer.type === 'image'),
    id: 'uploaded-photo',
    src: '/api/assets/user-upload',
  });
  assert.deepEqual(generationInput(campaign, 'Use my photo'), {
    brief: 'Use my photo',
    assets: ['/api/assets/user-upload'],
    campaignId: null,
  });
  campaign.attachments = [{ url: '/api/assets/attached-photo', name: 'Photo' }];
  assert.deepEqual(generationInput(campaign, 'Use these photos').assets, [
    '/api/assets/user-upload',
    '/api/assets/attached-photo',
  ]);
});

test('new designs exclude the previous artwork; refinements retain it and campaign context', () => {
  const campaign = sampleCampaign();
  campaign.id = 'saved-campaign';
  campaign.campaignId = '7388a209-4dca-41ba-8f06-57a3c03dd346';
  assert.deepEqual(generationInput(campaign, 'A different event', true), {
    brief: 'A different event',
    assets: [],
    campaignId: campaign.campaignId,
  });
  const refinement = generationInput(campaign, 'Make the title larger');
  assert.equal(refinement.current, campaign);
  assert.equal(refinement.campaignId, campaign.campaignId);
  assert.deepEqual(
    refinement.assets,
    campaign.document.layers.flatMap((layer) => (layer.src ? [layer.src] : [])),
  );
});

test('poster request uses an accepted schema while retaining editable layers and numeric constraints', async () => {
  const value = fixture();
  const result = await generateGeminiStructured(
    designSchema,
    'Design a poster.',
    { brief: 'A community dinner' },
    config,
    async (url, init) => {
      assert.match(url, /models\/gemini-3\.8-flash:generateContent$/);
      assert.ok(!url.includes(config.apiKey));
      assert.equal(
        new Headers(init.headers).get('x-goog-api-key'),
        config.apiKey,
      );
      const body = JSON.parse(init.body);
      assert.equal(body.generationConfig.responseMimeType, 'application/json');
      const doc = body.generationConfig.responseJsonSchema.properties.document;
      for (const layers of [
        doc.properties.layers,
        ...Object.values(doc.properties.overrides.properties),
      ]) {
        // Regression: maxItems=60 on these repeated arrays causes Gemini HTTP 400.
        assert.equal(layers.maxItems, undefined);
        assert.match(layers.description, /60/);
        assert.equal(layers.items.properties.x.minimum, undefined);
        assert.equal(layers.items.properties.x.maximum, undefined);
        assert.match(layers.items.properties.x.description, /Minimum 0/);
        assert.match(layers.items.properties.x.description, /Maximum 1/);
        assert.deepEqual(layers.items.properties.type.enum, [
          'text',
          'image',
          'rect',
          'ellipse',
          'qr',
          'path',
        ]);
      }
      return answer(value);
    },
  );
  assert.deepEqual(result, value);
});

test('generated posters still enforce the 60-layer limit and safe geometry locally', async () => {
  for (const invalid of [
    (v) => {
      v.document.layers = Array.from({ length: 61 }, (_, i) => ({
        ...v.document.layers[0],
        id: `layer-${i}`,
      }));
    },
    (v) => {
      v.document.layers[0].width = 2;
    },
  ]) {
    const value = fixture();
    invalid(value);
    assert.equal(designSchema.safeParse(value).success, false);
    await assert.rejects(
      generateGeminiStructured(designSchema, 'Design.', {}, config, async () =>
        answer(value),
      ),
      (error) =>
        error instanceof GeminiError && /validation/.test(error.message),
    );
  }
});

test('key, model, quota, request and outage failures are actionable without returning provider secrets', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const [status, message, expected, appStatus] of [
    [400, 'API key not valid', /API key/, 503],
    [401, 'Unauthorized', /API key/, 503],
    [403, 'Permission denied', /permissions/, 503],
    [404, 'Model not found', /GEMINI_MODEL/, 503],
    [429, 'Quota exhausted', /quota/, 429],
    [400, 'Request contains an invalid argument', /request format/, 502],
    [503, 'Unavailable', /temporarily unavailable/, 503],
  ]) {
    await assert.rejects(
      generateGeminiStructured(
        z.object({ title: z.string() }),
        'Design.',
        {},
        config,
        async () =>
          Response.json(
            { error: { message: `${message}: ${config.apiKey}` } },
            { status },
          ),
      ),
      (error) => {
        assert.ok(error instanceof GeminiError);
        assert.equal(error.status, appStatus);
        assert.match(error.message, expected);
        assert.ok(!error.message.includes(config.apiKey));
        return true;
      },
    );
  }
});

test('missing credentials never make an outbound request', async () => {
  await assert.rejects(
    generateGeminiStructured(
      z.object({ title: z.string() }),
      'Design.',
      {},
      { apiKey: ' ' },
      async () => {
        assert.fail('Should not call Gemini without a key');
      },
    ),
    (error) => error instanceof GeminiError && error.status === 503,
  );
});

test('explicit prepaid-credit exhaustion is distinguished from an unidentified rate limit', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const [message, kind] of [
    [
      'Your prepayment credits are depleted. Please go to AI Studio to manage your project and billing.',
      'credits',
    ],
    ['You exceeded your current quota.', 'limit'],
  ]) {
    await assert.rejects(
      generateGeminiStructured(
        z.object({ title: z.string() }),
        'Design.',
        {},
        config,
        async () =>
          Response.json(
            { error: { message: message + config.apiKey } },
            { status: 429 },
          ),
      ),
      (error) => {
        assert.equal(error.quotaKind, kind);
        assert.equal(error.retryable, false);
        assert.equal(error.status, 429);
        assert.ok(!error.message.includes(config.apiKey));
        if (kind === 'credits')
          assert.match(error.message, /prepaid credits are depleted/);
        return true;
      },
    );
  }
});

test('timeouts and network failures have safe errors', async () => {
  for (const [cause, expectedStatus, message] of [
    [new DOMException('Timed out', 'TimeoutError'), 504, /too long/],
    [new TypeError(`Network failure ${config.apiKey}`), 502, /could not reach/],
  ]) {
    await assert.rejects(
      generateGeminiStructured(
        z.object({ title: z.string() }),
        'Design.',
        {},
        config,
        async () => {
          throw cause;
        },
      ),
      (error) =>
        error instanceof GeminiError &&
        error.status === expectedStatus &&
        message.test(error.message) &&
        !error.message.includes(config.apiKey),
    );
  }
});

test('a timeout while reading the response body remains a timeout', async () => {
  await assert.rejects(
    generateGeminiStructured(
      z.object({ title: z.string() }),
      'Design.',
      {},
      config,
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new DOMException('Timed out', 'TimeoutError'));
            },
          }),
        ),
    ),
    (error) => error instanceof GeminiError && error.status === 504,
  );
});

test('only complete, valid JSON output reaches the editor', async () => {
  const schema = z.object({ title: z.string() });
  for (const response of [
    answer({ title: 'Dinner' }, 'MAX_TOKENS'),
    answer({}, 'STOP'),
    Response.json({
      candidates: [
        { finishReason: 'STOP', content: { parts: [{ text: '{broken' }] } },
      ],
    }),
    Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [] } }],
    }),
    new Response('<html>Bad gateway</html>', { status: 200 }),
  ]) {
    await assert.rejects(
      generateGeminiStructured(
        schema,
        'Design.',
        {},
        config,
        async () => response,
      ),
      GeminiError,
    );
  }
  const result = await generateGeminiStructured(
    schema,
    'Design.',
    {},
    config,
    async () =>
      Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { thought: true, text: 'Reasoning is not the composition.' },
                { text: '{"title":"' },
                { text: 'Dinner"}' },
              ],
            },
          },
        ],
      }),
  );
  assert.deepEqual(result, { title: 'Dinner' });
});

test('invalid geometry exposes bounded schema feedback without returning the generated body', async () => {
  const schema = z.object({
    layers: z.array(z.object({ x: z.number().min(0).max(1) })),
  });
  await assert.rejects(
    generateGeminiStructured(schema, 'Compose', {}, config, async () =>
      answer({ layers: [{ x: -0.2 }], privateContent: config.apiKey }),
    ),
    (error) => {
      assert.ok(error instanceof GeminiError);
      assert.equal(error.retryable, false);
      assert.deepEqual(JSON.parse(error.validationIssues[0]), {
        path: ['layers', 0, 'x'],
        code: 'too_small',
        minimum: 0,
      });
      assert.ok(!JSON.stringify(error).includes(config.apiKey));
      assert.ok(!error.message.includes('privateContent'));
      return true;
    },
  );
});
