import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  generateOpenAIStructured,
  openAIStrictSchema,
  restoreOptionalFields,
} from '../lib/openai-structured.ts';

test('strict nullable optionals restore through discriminated scenes without removing legitimate nulls', () => {
  const s = z.object({
    note: z.string().nullable(),
    layers: z.array(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('text'), font: z.string().optional() }),
        z.object({ type: z.literal('rect'), inset: z.number().optional() }),
      ]),
    ),
  });
  const original = z.toJSONSchema(s);
  const strict = openAIStrictSchema(original);
  assert.equal(strict.additionalProperties, false);
  assert.deepEqual(strict.required, ['note', 'layers']);
  assert.ok(!JSON.stringify(strict).includes('"oneOf"'));
  assert.deepEqual(
    s.parse(
      restoreOptionalFields(
        {
          note: null,
          layers: [
            { type: 'text', font: null },
            { type: 'rect', inset: 0.02 },
          ],
        },
        original,
      ),
    ),
    { note: null, layers: [{ type: 'text' }, { type: 'rect', inset: 0.02 }] },
  );
});
test('strict-null optional enums do not prevent selecting the required discriminated branch', () => {
  const schema = z
    .object({
      request: z.discriminatedUnion('section', [
        z
          .object({
            section: z.literal('guests'),
            status: z.enum(['all', 'going']).optional(),
          })
          .strict(),
        z
          .object({
            section: z.literal('finance'),
            mode: z.enum(['live', 'test']).optional(),
            note: z.string().nullable(),
          })
          .strict(),
      ]),
    })
    .strict();
  const original = z.toJSONSchema(schema);
  const parse = (request) =>
    schema.parse(restoreOptionalFields({ request }, original));
  assert.deepEqual(parse({ section: 'guests', status: null }), {
    request: { section: 'guests' },
  });
  assert.deepEqual(parse({ section: 'finance', mode: null, note: null }), {
    request: { section: 'finance', note: null },
  });
  assert.deepEqual(parse({ section: 'finance', mode: 'test', note: null }), {
    request: { section: 'finance', mode: 'test', note: null },
  });
  assert.throws(() => parse({ section: null, status: null }));
  assert.throws(() => parse({ section: 'other', status: null }));
  assert.throws(() => parse({ section: 'guests', status: 'invalid' }));
  assert.throws(() => parse({ section: 'guests', status: null, mode: null }));
});
test('floating-point transport bounds cannot stall layout decoding and remain enforced locally', async () => {
  const schema = z.object({ x: z.number().min(0).max(1) });
  const transport = openAIStrictSchema(z.toJSONSchema(schema));
  assert.equal(transport.properties.x.minimum, undefined);
  assert.equal(transport.properties.x.maximum, undefined);
  assert.match(transport.properties.x.description, /minimum 0/);
  assert.match(transport.properties.x.description, /maximum 1/);
  await assert.rejects(
    generateOpenAIStructured(
      schema,
      'Layout',
      {},
      {
        apiKey: 'test-key',
        model: 'gpt-6-astra',
      },
      async () =>
        Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: '{"x":1.4}' }],
            },
          ],
        }),
    ),
    /validation/,
  );
});

test('URI transport omits unsupported format while local URL validation remains required', async () => {
  const schema = z.object({ sourceUrl: z.url() });
  assert.equal(
    openAIStrictSchema(z.toJSONSchema(schema)).properties.sourceUrl.format,
    undefined,
  );
  await assert.rejects(
    generateOpenAIStructured(
      schema,
      'Sources',
      {},
      { apiKey: 'test-key', model: 'gpt-6-astra' },
      async () =>
        Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [
                { type: 'output_text', text: '{"sourceUrl":"not a URL"}' },
              ],
            },
          ],
        }),
    ),
    /validation/,
  );
});

test('response parsing ignores reasoning content and validates exact native output', async () => {
  let requestBody;
  const result = await generateOpenAIStructured(
    z.object({ title: z.string(), inset: z.number().optional() }),
    'Compose editable type.',
    { brief: 'An event' },
    {
      apiKey: 'secret',
      model: 'gpt-5.6-luna',
      images: [
        { mimeType: 'image/jpeg', data: 'first', label: 'study-a' },
        { mimeType: 'image/jpeg', data: 'second', label: 'study-b' },
      ],
    },
    async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'reasoning',
            content: [{ type: 'summary_text', text: 'not final output' }],
          },
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: '{"title":"An event","inset":null}',
              },
            ],
          },
        ],
      });
    },
  );
  assert.deepEqual(result, { title: 'An event' });
  assert.equal(requestBody.store, false);
  assert.equal(requestBody.service_tier, 'fast');
  assert.equal(requestBody.text.format.strict, true);
  assert.deepEqual(
    requestBody.input[0].content
      .slice(1)
      .map((part) => part.text ?? part.image_url),
    [
      'study-a',
      'data:image/jpeg;base64,first',
      'study-b',
      'data:image/jpeg;base64,second',
    ],
  );
});
test('all GPT text callers use Fast and reject slower overrides before dispatch', async () => {
  const schema = z.object({ title: z.string() });
  let calls = 0;
  const transport = async (_url, init) => {
    calls++;
    assert.equal(JSON.parse(init.body).service_tier, 'fast');
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: '{"title":"An event"}' }],
        },
      ],
    });
  };
  for (const model of [
    'gpt-5.6-luna',
    'gpt-6-luna',
    'gpt-6-astra',
    'gpt-6.1-sol',
  ])
    await generateOpenAIStructured(
      schema,
      'Write text.',
      {},
      { apiKey: 'test-key', model, serviceTier: 'priority' },
      transport,
    );
  assert.equal(calls, 4);
  for (const serviceTier of ['default', 'auto', 'flex', 'invalid'])
    await assert.rejects(
      generateOpenAIStructured(
        schema,
        'Write text.',
        {},
        { apiKey: 'test-key', model: 'gpt-6.1-sol', serviceTier },
        transport,
      ),
      { status: 503 },
    );
  assert.equal(calls, 4);
});
test('truncated output and provider errors cannot become successful designs or disclose the key', async () => {
  const config = { apiKey: 'private-test-key', model: 'gpt-5.6-luna' };
  await assert.rejects(
    generateOpenAIStructured(
      z.object({ title: z.string() }),
      'Design',
      {},
      config,
      async () =>
        Response.json({
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          usage: {
            output_tokens: 16000,
            output_tokens_details: { reasoning_tokens: 15980 },
          },
          output: [],
        }),
    ),
    (e) => {
      assert.match(e.message, /cut short/);
      assert.equal(e.diagnostics.incompleteReason, 'max_output_tokens');
      assert.equal(
        e.diagnostics.usage.output_tokens_details.reasoning_tokens,
        15980,
      );
      assert.ok(!JSON.stringify(e.diagnostics).includes(config.apiKey));
      return true;
    },
  );
  await assert.rejects(
    generateOpenAIStructured(
      z.object({ title: z.string() }),
      'Design',
      {},
      config,
      async () =>
        Response.json({ error: { message: config.apiKey } }, { status: 400 }),
    ),
    (e) => e.status === 400 && !e.message.includes(config.apiKey),
  );
});

test('quota and transient limits retain safe diagnostics without repeating a request', async () => {
  for (const code of ['insufficient_quota', 'rate_limit_exceeded']) {
    let calls = 0,
      diagnostics;
    await assert.rejects(
      generateOpenAIStructured(
        z.object({ title: z.string() }),
        'Design',
        {},
        {
          apiKey: 'PRIVATE_KEY_SENTINEL',
          model: 'gpt-6-astra',
          onDiagnostics: (value) => (diagnostics = value),
        },
        async () => {
          calls++;
          return Response.json(
            { error: { code, message: 'PRIVATE_KEY_SENTINEL' } },
            { status: 429, headers: { 'x-request-id': 'req_test' } },
          );
        },
      ),
      (error) => {
        assert.equal(error.status, 429);
        assert.equal(error.diagnostics.errorCode, code);
        assert.equal(error.diagnostics.requestId, 'req_test');
        assert.match(
          error.message,
          code === 'insufficient_quota' ? /billing and usage/ : /too quickly/,
        );
        assert.doesNotMatch(JSON.stringify(error), /PRIVATE_KEY_SENTINEL/);
        return true;
      },
    );
    assert.equal(calls, 1);
    assert.equal(diagnostics.httpStatus, 429);
  }
});

test('an unreadable error body preserves HTTP status and request ID without exposing the body', async () => {
  let diagnostics;
  await assert.rejects(
    generateOpenAIStructured(
      z.object({ title: z.string() }),
      'Design',
      {},
      {
        apiKey: 'secret',
        model: 'gpt-6-astra',
        onDiagnostics: (value) => (diagnostics = value),
      },
      async () =>
        new Response('<html>PRIVATE_BODY</html>', {
          status: 503,
          headers: { 'x-request-id': 'req_gateway' },
        }),
    ),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.diagnostics.requestId, 'req_gateway');
      assert.doesNotMatch(JSON.stringify(error), /PRIVATE_BODY/);
      return true;
    },
  );
  assert.equal(diagnostics.httpStatus, 503);
});
