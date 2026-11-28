import test from 'node:test';
import assert from 'node:assert/strict';
import { generateOpenAIImage, OpenAIImageError } from '../lib/openai-image.ts';
const config = {
  apiKey: 'test-secret-never-logged',
  model: 'gpt-image-2.5-sunburst-2026-09-08',
  size: '1024x1024',
  quality: 'high',
};
const response = () =>
  Response.json(
    {
      data: [{ b64_json: 'aW1hZ2UtZGF0YQ==' }],
      usage: {
        input_tokens: 100,
        output_tokens: 1756,
        total_tokens: 1856,
        input_tokens_details: { text_tokens: 100, image_tokens: 0 },
      },
    },
    { headers: { 'x-request-id': 'test-request' } },
  );
test('image generation sends the chosen model, size and quality and retains safe usage', async () => {
  const result = await generateOpenAIImage(
    'A quiet city plaza.',
    config,
    async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/images/generations');
      assert.ok(!url.includes(config.apiKey));
      assert.equal(
        new Headers(init.headers).get('authorization'),
        'Bearer ' + config.apiKey,
      );
      const body = JSON.parse(init.body);
      assert.equal(body.size, '1024x1024');
      assert.equal(body.quality, 'high');
      assert.equal(body.n, 1);
      return response();
    },
  );
  assert.equal(result.diagnostics.usage.output_tokens, 1756);
  assert.equal(result.diagnostics.requestId, 'test-request');
  assert.ok(!JSON.stringify(result).includes(config.apiKey));
});
test('image edits send the actual reference as a multipart file', async () => {
  await generateOpenAIImage(
    'Change only the planting.',
    {
      ...config,
      reference: { mimeType: 'image/jpeg', data: 'aW1hZ2UtZGF0YQ==' },
    },
    async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/images/edits');
      assert.ok(init.body instanceof FormData);
      assert.equal(await init.body.get('image').text(), 'image-data');
      assert.equal(init.body.get('quality'), 'high');
      assert.equal(new Headers(init.headers).get('content-type'), null);
      return response();
    },
  );
});
test('invalid dimensions do not make a paid request and provider errors do not expose secrets', async () => {
  let calls = 0;
  await assert.rejects(
    generateOpenAIImage('Art', { ...config, size: '1001x1001' }, async () => {
      calls++;
      return response();
    }),
    /dimensions/,
  );
  assert.equal(calls, 0);
  await assert.rejects(
    generateOpenAIImage('Art', config, async () =>
      Response.json({ error: { message: config.apiKey } }, { status: 401 }),
    ),
    (e) =>
      e instanceof OpenAIImageError &&
      e.status === 401 &&
      !e.message.includes(config.apiKey),
  );
});

test('multiple supplied references are all included in order', async () => {
  await generateOpenAIImage(
    'Compose supplied materials.',
    {
      ...config,
      references: [
        { mimeType: 'image/jpeg', data: btoa('first') },
        { mimeType: 'image/png', data: btoa('second') },
      ],
    },
    async (url, init) => {
      assert.ok(url.endsWith('/edits'));
      const files = init.body.getAll('image[]');
      assert.equal(files.length, 2);
      assert.deepEqual(await Promise.all(files.map((file) => file.text())), [
        'first',
        'second',
      ]);
      return response();
    },
  );
});
