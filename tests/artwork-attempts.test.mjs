import test from 'node:test';
import assert from 'node:assert/strict';
import { runArtworkAttempts } from '../lib/artwork-attempts.ts';
import {
  cleanupAccepted,
  ArtworkCleanupError,
} from '../lib/artwork-cleanup.ts';
import { artworkEditAccepted, ArtworkEditError } from '../lib/artwork-edit.ts';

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

function fixture(reviews, overrides = {}) {
  const original = { data: 'original' },
    generated = [],
    reviewed = [];
  const options = {
    original,
    prompt: 'Erase every word and keep the artwork.',
    purpose: 'cleanup',
    continuePreservedCleanup: true,
    async generate(prompt, reference, purpose) {
      const image = { data: `candidate-${generated.length + 1}` };
      generated.push({ prompt, reference, purpose, image });
      return {
        image,
        url: `/api/assets/${generated.length}`,
        diagnostic: { model: purpose === 'edit' ? 'precision' : 'routine' },
      };
    },
    async review(original, image) {
      reviewed.push({ original, image });
      return reviews[reviewed.length - 1];
    },
    accepted: cleanupAccepted,
    failure: (checks) => new ArtworkCleanupError(checks),
    ...overrides,
  };
  return {
    original,
    generated,
    reviewed,
    run: () => runArtworkAttempts(options),
  };
}

test('accepted cleanup performs one generation and one original-image review', async () => {
  const f = fixture([clean]);
  const result = await f.run();
  assert.equal(f.generated.length, 1);
  assert.equal(f.generated[0].purpose, 'cleanup');
  assert.equal(f.reviewed[0].original, f.original);
  assert.equal(result.artwork.image, f.generated[0].image);
  assert.equal(result.checks[0].diagnostic.model, 'routine');
  assert.ok(
    result.checks[0].generationMs >= 0 && result.checks[0].reviewMs >= 0,
  );
});

test('residual lettering escalates and continues cleaned pixels; drift restarts the original with the full request', async () => {
  const f = fixture([
    {
      ...clean,
      containsLettering: true,
      correction: 'Erase the small footer.',
    },
    {
      ...clean,
      preservesArtwork: false,
      correction: 'Restore the original crop.',
    },
    clean,
  ]);
  const result = await f.run();
  assert.deepEqual(
    f.generated.map((g) => g.purpose),
    ['cleanup', 'edit', 'edit'],
  );
  assert.equal(f.generated[1].reference, f.generated[0].image);
  assert.equal(f.generated[2].reference, f.original);
  assert.ok(f.reviewed.every((r) => r.original === f.original));
  assert.ok(
    f.generated.every((g) =>
      g.prompt.startsWith('Erase every word and keep the artwork.'),
    ),
  );
  assert.match(f.generated[1].prompt, /Erase the small footer/);
  assert.match(f.generated[2].prompt, /Restore the original crop/);
  assert.equal(result.checks.length, 3);
});

test('routine image edits restart the original and escalate when the requested change is incomplete', async () => {
  const f = fixture([{ ...edited, requestedChangeComplete: false }, edited], {
    purpose: 'routine-edit',
    continuePreservedCleanup: false,
    accepted: artworkEditAccepted,
    failure: (checks) => new ArtworkEditError(checks),
  });
  await f.run();
  assert.deepEqual(
    f.generated.map((g) => g.purpose),
    ['routine-edit', 'edit'],
  );
  assert.ok(f.generated.every((g) => g.reference === f.original));
});

test('three failed candidates stop with all original checks, timings and URLs available', async () => {
  const rejected = {
    ...edited,
    preservesArtwork: false,
    correction: 'Restore protected food.',
  };
  const f = fixture([rejected, rejected, rejected], {
    purpose: 'edit',
    continuePreservedCleanup: false,
    accepted: artworkEditAccepted,
    failure: (checks) => new ArtworkEditError(checks),
  });
  await assert.rejects(f.run, (error) => {
    assert.ok(error instanceof ArtworkEditError);
    assert.equal(error.checks.length, 3);
    assert.deepEqual(
      error.checks.map((c) => c.url),
      ['/api/assets/1', '/api/assets/2', '/api/assets/3'],
    );
    assert.ok(
      error.checks.every((c) => c.purpose === 'edit' && !c.preservesArtwork),
    );
    assert.match(JSON.stringify(error.checks), /Restore protected food/);
    return true;
  });
  assert.equal(f.generated.length, 3);
});

test('transport failures are surfaced without blindly buying additional image attempts', async () => {
  const error = new Error('Image provider unavailable');
  let calls = 0;
  const f = fixture([], {
    generate: async () => {
      calls++;
      throw error;
    },
  });
  await assert.rejects(f.run, (e) => e === error);
  assert.equal(calls, 1);
  assert.equal(f.reviewed.length, 0);
});

test('every edit acceptance condition is required', () => {
  assert.equal(artworkEditAccepted(edited), true);
  for (const flag of ['requestedChangeComplete', 'preservesArtwork'])
    assert.equal(artworkEditAccepted({ ...edited, [flag]: false }), false);
  for (const flag of ['containsLettering', 'hasNewArtifacts'])
    assert.equal(artworkEditAccepted({ ...edited, [flag]: true }), false);
});
