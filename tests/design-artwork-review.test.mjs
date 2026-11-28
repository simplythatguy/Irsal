import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import {
  transport,
  resetArtworkTransport,
} from './fixtures/artwork-transport.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.endsWith('/lib/design-artwork-review.ts') &&
      ['./design-assets', './generation'].includes(specifier)
    )
      return {
        url: new URL('./fixtures/artwork-transport.mjs', import.meta.url).href,
        shortCircuit: true,
      };
    if (
      specifier.startsWith('.') &&
      context.parentURL?.startsWith('file:') &&
      !extname(specifier)
    ) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const {
  generateCheckedArtwork,
  generateCheckedImageEdit,
  reviewArtworkCleanup,
} = await import('../lib/design-artwork-review.ts');
const { ArtworkEditError } = await import('../lib/artwork-edit.ts');
const original = { mimeType: 'image/png', data: 'original' };
const clean = {
  containsLettering: false,
  containsFunctionalMarks: false,
  preservesArtwork: true,
  evidence: 'Artwork retained.',
  correction: '',
};
const edited = {
  requestedChangeComplete: true,
  preservesArtwork: true,
  containsLettering: false,
  hasNewArtifacts: false,
  evidence: 'Backdrop changed; subject retained.',
  correction: '',
};

test('external cleanup review uses the original and still vetoes measured artwork drift', async () => {
  resetArtworkTransport([clean]);
  const candidate = { mimeType: 'image/png', data: 'external-candidate' };
  const review = await reviewArtworkCleanup(original, candidate, () => ({
    status: 'shifted',
    xPercent: 2,
    yPercent: 0,
  }));
  assert.equal(transport.generated.length, 0);
  assert.deepEqual(transport.reviewed[0].images, [original, candidate]);
  assert.equal(review.preservesArtwork, false);
  assert.equal(review.alignment.status, 'shifted');
  assert.match(review.correction, /Restore the original artwork placement/);
});

test('production cleanup keeps 2K, reviews every candidate and escalates a rejected Flare result', async () => {
  resetArtworkTransport([
    {
      ...clean,
      containsFunctionalMarks: true,
      correction: 'Erase the calendar.',
    },
    clean,
  ]);
  const result = await generateCheckedArtwork(original);
  assert.deepEqual(
    transport.generated.map((g) => [g.purpose, g.ratio, g.size]),
    [
      ['cleanup', '4:5', '2K'],
      ['edit', '4:5', '2K'],
    ],
  );
  assert.equal(
    transport.generated[1].references[0],
    transport.generated[0].image,
  );
  assert.ok(transport.reviewed.every((r) => r.images[0] === original));
  assert.equal(result.checks.length, 2);
  assert.ok(result.checks.every((c) => c.alignment.status === 'inconclusive'));
});

test('production edit routing uses the narrow classification and preserves original references on retries', async () => {
  resetArtworkTransport([
    {
      ...edited,
      preservesArtwork: false,
      correction: 'Restore the glass shape.',
    },
    edited,
  ]);
  const result = await generateCheckedImageEdit(original, {
    prompt: 'Recolor the plain backdrop burgundy.',
    aspectRatio: '1:1',
    kind: 'background-color',
  });
  assert.deepEqual(
    transport.generated.map((g) => g.purpose),
    ['routine-edit', 'edit'],
  );
  assert.ok(
    transport.generated.every(
      (g) => g.references[0] === original && g.size === '2K',
    ),
  );
  assert.ok(
    transport.reviewed.every(
      (r) => r.images[0] === original && r.input.kind === 'background-color',
    ),
  );
  assert.equal(result.checks.length, 2);
  for (const kind of ['complex', undefined]) {
    resetArtworkTransport([edited]);
    await generateCheckedImageEdit(original, {
      prompt: 'Change the tablecloth to teal.',
      aspectRatio: '4:5',
      kind,
    });
    assert.equal(transport.generated[0].purpose, 'edit');
    assert.equal(transport.reviewed.length, 1);
  }
});

test('production edit refuses to return artwork when protected content fails all three reviews', async () => {
  const failure = {
    ...edited,
    preservesArtwork: false,
    correction: 'Restore the original food.',
  };
  resetArtworkTransport([failure, failure, failure]);
  await assert.rejects(
    () =>
      generateCheckedImageEdit(original, {
        prompt: 'Change the tablecloth.',
        aspectRatio: '1:1',
        kind: 'complex',
      }),
    (e) => {
      assert.ok(e instanceof ArtworkEditError);
      assert.equal(e.checks.length, 3);
      assert.ok(e.checks.every((c) => !c.preservesArtwork));
      return true;
    },
  );
  assert.equal(transport.generated.length, 3);
});

test('a failed review transport never silently approves the newly generated image', async () => {
  resetArtworkTransport([new Error('Reviewer unavailable')]);
  await assert.rejects(
    () => generateCheckedArtwork(original),
    /Reviewer unavailable/,
  );
  assert.equal(transport.generated.length, 1);
  assert.equal(transport.reviewed.length, 1);
});
