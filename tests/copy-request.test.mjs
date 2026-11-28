import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { prepareCopyRequest } from '../lib/copy-request.ts';
import { generateCopyText } from '../lib/copy-provider.ts';
import { sampleCampaign } from '../lib/document.ts';

const sample = sampleCampaign();
const env = {
  COPY_PROVIDER: 'gemini',
  GEMINI_API_KEY: 'test-key',
  GEMINI_COPY_MODEL: 'gemini-3.8-flash',
  GEMINI_COPY_THINKING_LEVEL: 'medium',
};
function response(value, finishReason = 'STOP') {
  return new Response(
    'data: ' +
      JSON.stringify({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify(value) }] },
            finishReason,
          },
        ],
      }) +
      '\n\n',
  );
}

test('the actual Gemini caption request is text-only, bounded and excludes visual fields and source metadata', async () => {
  const schema = z.object({
    caption: z.string(),
    usedContextIds: z.array(z.string()),
  });
  const result = await generateCopyText(
    schema,
    'Write a useful invitation.',
    {
      purpose: 'caption',
      event: { ...sample.event, document: sample.document },
      platform: 'instagram',
      tone: 'Concise',
      images: [{ data: 'IMAGE_SENTINEL', mimeType: 'image/png' }],
      document: sample.document,
      currentContext: [
        {
          id: 'topic-1',
          phrase: 'community dinners',
          sourceUrl: 'https://example.com/long-research',
          relevance: 'A long explanation',
        },
      ],
      previous: { caption: 'DUPLICATED_OLD_OUTPUT' },
      requiredCorrections: [],
    },
    env,
    async (_url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.generationConfig.maxOutputTokens, 2048);
      assert.deepEqual(body.generationConfig.thinkingConfig, {
        thinkingLevel: 'medium',
      });
      assert.equal(body.contents.length, 1);
      assert.equal(body.contents[0].parts.length, 1);
      assert.equal(typeof body.contents[0].parts[0].text, 'string');
      assert.doesNotMatch(
        init.body,
        /IMAGE_SENTINEL|DUPLICATED_OLD_OUTPUT|inlineData|sourceUrl|artDirection|fontSize/,
      );
      const input = JSON.parse(body.contents[0].parts[0].text);
      assert.deepEqual(input.currentContext, [
        { id: 'topic-1', phrase: 'community dinners' },
      ]);
      assert.equal(input.requiredCorrections, undefined);
      return response({
        caption: 'Join our community dinner.',
        usedContextIds: [],
      });
    },
  );
  assert.equal(result.caption, 'Join our community dinner.');
});

test('new poster copy carries only its prompt; edits carry words and locks but no poster design', () => {
  const poster = prepareCopyRequest({
    purpose: 'poster',
    brief: 'Make a cafe invitation.',
    campaignIdentity: { fonts: ['not-copy'] },
    images: ['not-copy'],
    previousCopy: sample,
  });
  assert.deepEqual(poster.input, { brief: 'Make a cafe invitation.' });
  assert.equal(poster.maxOutputTokens, 4096);
  const edit = prepareCopyRequest({
    purpose: 'edit',
    brief: 'Change the date to Friday.',
    event: sample.event,
    text: sample.document.layers.filter((l) => l.type === 'text'),
    document: sample.document,
  });
  assert.equal(edit.maxOutputTokens, 4096);
  assert.ok(
    edit.input.text.every((item) =>
      Object.keys(item).every((key) =>
        ['id', 'role', 'text', 'locked'].includes(key),
      ),
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(edit.input),
    /fontSize|artDirection|background/,
  );
});

test('credit exhaustion never triggers another paid attempt or a hidden provider fallback', async () => {
  let calls = 0;
  await assert.rejects(
    generateCopyText(
      z.object({ caption: z.string() }),
      'Write.',
      {
        purpose: 'caption',
        event: sample.event,
        platform: 'x',
        tone: 'Concise',
      },
      env,
      async () => {
        calls++;
        return Response.json(
          {
            error: {
              code: 429,
              message: 'Your prepaid credits are depleted. Please add credits.',
            },
          },
          { status: 429 },
        );
      },
    ),
    /credits|quota|limit/i,
  );
  assert.equal(calls, 1);
});

test('exhausted output is rejected without raising the budget or accepting a partial caption', async () => {
  let calls = 0;
  await assert.rejects(
    generateCopyText(
      z.object({ caption: z.string() }),
      'Write.',
      {
        purpose: 'caption',
        event: sample.event,
        platform: 'x',
        tone: 'Concise',
      },
      env,
      async (_url, init) => {
        calls++;
        assert.equal(
          JSON.parse(init.body).generationConfig.maxOutputTokens,
          2048,
        );
        return response({ caption: 'Incomplete' }, 'MAX_TOKENS');
      },
    ),
    /finish|complete|limit|stopped|cut short/i,
  );
  assert.equal(calls, 1);
});
