import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNWARE_SUNBURST_MODEL } from '../lib/image-provider.ts';
import { state } from './fixtures/design-assets-provider-transport.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const url = new URL(
        specifier + (extname(specifier) ? '' : '.ts'),
        context.parentURL,
      );
      if (
        ['server', 'asset-storage', 'owned-assets', 'request-user'].some(
          (name) => url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL(
            './fixtures/design-assets-provider-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { createArtwork } = await import('../lib/design-assets.ts');
const data = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]).toString(
  'base64',
);

function transport(t, respond) {
  state.puts.length = 0;
  const original = globalThis.fetch;
  globalThis.fetch = respond;
  t.after(() => {
    globalThis.fetch = original;
  });
}

test('new ideas use Runware Sunburst, edits use Runware Sunburst, and both store owned private bytes', async (t) => {
  let expected;
  const references = Array.from({ length: 16 }, (_, i) => ({
    mimeType: 'image/jpeg',
    data: btoa('reference-' + i),
  }));
  transport(t, async (url, init) => {
    assert.equal(url, 'https://api.runware.ai/v1');
    const [task] = JSON.parse(init.body);
    assert.equal(task.model, expected.model);
    assert.equal(task.positivePrompt, expected.prompt);
    assert.deepEqual([task.width, task.height], expected.dimensions);
    assert.deepEqual(task.settings, { quality: 'high' });
    assert.deepEqual(
      task.inputs?.referenceImages,
      expected.references.length
        ? expected.references.map(
            (ref) => `data:${ref.mimeType};base64,${ref.data}`,
          )
        : undefined,
    );
    return Response.json({
      data: [
        {
          taskType: task.taskType,
          taskUUID: task.taskUUID,
          imageUUID: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
          imageBase64Data: data,
          cost: 0.2,
        },
      ],
    });
  });
  for (const purpose of [
    'concept',
    'asset',
    'cleanup',
    'routine-edit',
    'edit',
  ]) {
    const size = purpose === 'concept' ? '1K' : '2K';
    expected = {
      model: RUNWARE_SUNBURST_MODEL,
      prompt:
        `Original ${purpose} prompt. على سفرة واحدة. ` +
        'Full direction. '.repeat(800),
      dimensions: size === '1K' ? [928, 1152] : [1856, 2304],
      references: purpose === 'asset' ? [] : references,
    };
    const artwork = await createArtwork(
      expected.prompt,
      '4:5',
      expected.references,
      undefined,
      size,
      purpose,
    );
    assert.match(artwork.url, /^\/api\/assets\/[a-f0-9-]+$/);
    const [id, bytes, metadata] = state.puts.at(-1);
    assert.equal(artwork.url, '/api/assets/' + id);
    assert.equal(Buffer.from(bytes).toString('base64'), data);
    assert.equal(metadata.customMetadata.ownerId, state.ownerId);
    assert.equal(metadata.customMetadata.provider, 'runware');
    assert.equal(metadata.customMetadata.model, expected.model);
    assert.equal(artwork.diagnostic.provider, 'runware');
  }
  assert.equal(state.puts.length, 5);
});

test('a Runware failure never falls through to a direct image provider or stores an asset', async (t) => {
  let calls = 0;
  transport(t, async (url) => {
    calls++;
    assert.equal(url, 'https://api.runware.ai/v1');
    return Response.json(
      { errors: [{ code: 'insufficientCredits', message: 'fixture-runware' }] },
      { status: 400 },
    );
  });
  for (const purpose of ['concept', 'cleanup', 'routine-edit', 'edit'])
    await assert.rejects(
      createArtwork('Original prompt', '4:5', [], undefined, '2K', purpose),
      (error) =>
        error.status === 402 &&
        !!error.diagnostic.taskUUID &&
        !error.message.includes('fixture-runware'),
    );
  assert.equal(calls, 4);
  assert.equal(state.puts.length, 0);
});
