import test from 'node:test';
import assert from 'node:assert/strict';
import {
  imageProvider,
  imageProviderReady,
  artworkEditPurpose,
  openAIArtworkSize,
  RUNWARE_SUNBURST_MODEL,
} from '../lib/image-provider.ts';

test('all image purposes use Runware Sunburst, including absent and auto settings', () => {
  for (const IMAGE_PROVIDER of [undefined, 'auto', 'runware'])
    for (const purpose of [
      'concept',
      'asset',
      'cleanup',
      'routine-edit',
      'edit',
    ])
      assert.deepEqual(
        imageProvider(
          {
            IMAGE_PROVIDER,
            OPENAI_API_KEY: 'text-only',
            GEMINI_API_KEY: 'text-only',
            OPENAI_IMAGE_MODEL: 'legacy-flare',
          },
          purpose,
        ),
        { provider: 'runware', model: RUNWARE_SUNBURST_MODEL },
      );
});

test('text-service credentials never imply image readiness', () => {
  assert.equal(imageProviderReady({}), false);
  assert.equal(
    imageProviderReady({
      OPENAI_API_KEY: 'configured',
      GEMINI_API_KEY: 'configured',
    }),
    false,
  );
  assert.equal(imageProviderReady({ RUNWARE_API_KEY: ' configured ' }), true);
});

test('stale providers and Flare overrides fail before any image request', () => {
  for (const IMAGE_PROVIDER of ['openai', 'gemini', 'unknown'])
    assert.throws(
      () => imageProvider({ IMAGE_PROVIDER }),
      /require Runware Sunburst/,
    );
  for (const model of [
    'openai:gpt-image@2.5-flare',
    'runware:400@2',
    'gpt-image-2.5-sunburst',
  ]) {
    assert.throws(
      () => imageProvider({ RUNWARE_IMAGE_MODEL: model }),
      /must select Runware Sunburst/,
    );
    for (const purpose of ['cleanup', 'routine-edit', 'edit'])
      assert.throws(
        () => imageProvider({ RUNWARE_IMAGE_EDIT_MODEL: model }, purpose),
        /must select Runware Sunburst/,
      );
  }
});

test('edit scopes stay distinct while their model is consistently Sunburst', () => {
  assert.equal(artworkEditPurpose('background-color'), 'routine-edit');
  assert.equal(artworkEditPurpose('complex'), 'edit');
  assert.equal(artworkEditPurpose(), 'edit');
  for (const purpose of ['cleanup', 'routine-edit', 'edit'])
    assert.equal(
      imageProvider(
        { RUNWARE_IMAGE_EDIT_MODEL: RUNWARE_SUNBURST_MODEL },
        purpose,
      ).model,
      RUNWARE_SUNBURST_MODEL,
    );
});
test('all requested artwork sizes meet API limits and retain the intended proportions', () => {
  for (const ratio of ['1:1', '3:2', '2:3', '4:5', '16:9'])
    for (const size of ['1K', '2K', '4K']) {
      const [w, h] = openAIArtworkSize(ratio, size).split('x').map(Number);
      const [rw, rh] = ratio.split(':').map(Number);
      assert.ok(Math.abs(w / h - rw / rh) / (rw / rh) < 0.01);
      assert.equal(w % 16, 0);
      assert.equal(h % 16, 0);
      assert.ok(w * h >= 655360 && w * h <= 8294400);
      assert.ok(Math.max(w, h) <= 3840);
    }
});
