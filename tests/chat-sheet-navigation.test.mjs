import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { studioNavigationFromHash, studioNavigationHref } = await import(
  '../lib/studio-navigation.ts'
);
const { decideStudioVoiceNavigation } = await import(
  '../lib/studio-voice-navigation.ts'
);

const eventId = '10000000-0000-4000-8000-000000000010';
const decided = (destination) => async () =>
  Response.json({
    status: 'completed',
    output: [
      {
        type: 'message',
        content: [
          { type: 'output_text', text: JSON.stringify({ destination }) },
        ],
      },
    ],
  });

for (const [text, destination, hash] of [
  ['Open the poster', 'canvas', `#event/${eventId}/poster`],
  ['Open chat', 'chat', `#event/${eventId}?chat=open`],
])
  test(`spoken "${text}" opens ${hash}`, async () => {
    const decision = await decideStudioVoiceNavigation({
      input: { text, currentDestination: 'overview' },
      apiKey: 'fixture',
      request: decided(destination),
    });
    assert.deepEqual(decision, { destination });
    const href = studioNavigationHref(decision.destination, { eventId });
    assert.equal(href, hash);
    assert.equal(studioNavigationFromHash(href), destination);
  });
