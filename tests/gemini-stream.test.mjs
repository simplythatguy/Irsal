import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasRepeatedOutput,
  readGeminiStream,
  RepeatedGenerationError,
  streamingGeminiRequest,
} from '../lib/gemini-stream.ts';

const event = (text, extra = {}) =>
  'data: ' +
  JSON.stringify({
    candidates: [{ content: { parts: [{ text }] }, ...extra }],
  }) +
  '\n\n';

test('detects the captured repeated path failure without rejecting distinct grid lines or prose', () => {
  assert.equal(
    hasRepeatedOutput(
      '{"path":"' + 'M31 0 L31 1000 M968 0 L968 1000 '.repeat(80),
    ),
    true,
  );
  assert.equal(
    hasRepeatedOutput(
      Array.from(
        { length: 100 },
        (_, i) => `M${i * 10} 0 L${i * 10} 1000`,
      ).join(' '),
    ),
    false,
  );
  assert.equal(hasRepeatedOutput('A small repeated rule '.repeat(3)), false);
  assert.equal(
    hasRepeatedOutput(
      'An event for everyone. Date, location and registration.'.repeat(40),
    ),
    true,
  );
});

test('reassembles split UTF-8 and SSE boundaries while excluding thought parts', async () => {
  const thought =
    'data: ' +
    JSON.stringify({
      candidates: [
        { content: { parts: [{ text: 'PRIVATE-NOT-OUTPUT', thought: true }] } },
      ],
    }) +
    '\r\n\r\n';
  const stream =
    thought +
    event('{"title":"على ') +
    event('سفرة واحدة"}', { finishReason: 'STOP' }) +
    'data: {"usageMetadata":{"candidatesTokenCount":24}}\n\n';
  const bytes = new TextEncoder().encode(stream);
  const response = new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7)
          controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    }),
  );
  const result = await (await readGeminiStream(response)).json();
  assert.equal(
    result.candidates[0].content.parts[0].text,
    '{"title":"على سفرة واحدة"}',
  );
  assert.equal(result.candidates[0].finishReason, 'STOP');
  assert.equal(result.usageMetadata.candidatesTokenCount, 24);
  assert.equal(JSON.stringify(result).includes('PRIVATE-NOT-OUTPUT'), false);
});

test('cancels upstream when final output loops, without consuming the rest', async () => {
  let cancelled = false;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            event('M31 0 L31 1000 M968 0 L968 1000 '.repeat(90)),
          ),
        );
      },
      cancel() {
        cancelled = true;
      },
    }),
  );
  await assert.rejects(readGeminiStream(response), RepeatedGenerationError);
  assert.equal(cancelled, true);
});

test('passes HTTP errors through and uses the documented streaming endpoint', async () => {
  const original = new Response('{"error":{"code":429}}', { status: 429 });
  let seen;
  const request = streamingGeminiRequest(async (url, init) => {
    seen = { url, init };
    return original;
  });
  const result = await request(
    'https://generativelanguage.googleapis.com/v1beta/models/test:generateContent',
    { method: 'POST', body: '{}' },
  );
  assert.equal(result, original);
  assert.equal(
    seen.url,
    'https://generativelanguage.googleapis.com/v1beta/models/test:streamGenerateContent?alt=sse',
  );
  assert.equal(seen.init.body, '{}');
});
