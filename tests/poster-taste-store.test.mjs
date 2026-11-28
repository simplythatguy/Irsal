import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { state } from './fixtures/poster-taste-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(
        specifier + (extname(specifier) ? '' : '.ts'),
        context.parentURL,
      );
      if (
        ['server', 'request-user', 'poster-art-direction'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL('./fixtures/poster-taste-transport.mjs', import.meta.url)
            .href,
          shortCircuit: true,
        };
      return next(url.href, context);
    }
    return next(specifier, context);
  },
});
const { preparePosterTaste, discoverPosterTaste } =
  await import('../lib/poster-taste-store.ts');
const input = {
  brief: 'Coffee gathering',
  aspectRatio: 0.8,
  firstReference: 1,
  variation: 'test',
};
const originalFetch = globalThis.fetch;
test.after(() => {
  globalThis.fetch = originalFetch;
});
function install(owner = 'owner-a') {
  const prefix = 'poster-taste/' + owner + '/test/';
  const item = {
    id: 'a'.repeat(64),
    family: 'illustrated',
    topics: ['coffee'],
    tags: ['hand-drawn'],
    languages: ['en'],
    textDensity: 'moderate',
    aspectRatio: 0.8,
    composition: 'Clear',
    typography: 'Expressive',
    imagery: 'Drawing',
    palette: 'Blue',
    rules: [],
    craft: 4,
  };
  const catalog = {
    version: 'poster-taste-v1',
    release: 'test',
    ownerId: owner,
    corpusHash: 'b'.repeat(64),
    items: [item],
  };
  state.registry.set(prefix + 'catalog.json', owner);
  state.objects.set(prefix + 'catalog.json', {
    customMetadata: { ownerId: owner },
    size: 1000,
    json: async () => catalog,
  });
  state.registry.set(prefix + item.id + '.jpg', owner);
  state.objects.set(prefix + item.id + '.jpg', {
    customMetadata: { ownerId: owner },
    size: 4,
    arrayBuffer: async () => new Uint8Array([255, 216, 255, 0]).buffer,
  });
  return { prefix, catalog, item };
}
test.beforeEach(() => {
  state.env = { POSTER_TASTE_RELEASE: 'test', TYPESAFE_API_KEY: 'test' };
  // Store tests exercise ownership/loading after affirmative subject review.
  // Relevance uncertainty and false matches are tested in poster-taste.test.
  globalThis.fetch = async (_, options) => {
    const body = JSON.parse(options.body);
    state.calls.push({ stage: 'semantic', input: body.state });
    return Response.json({
      model: 'test',
      answers: Object.fromEntries(
        Object.entries(body.questions).map(([id, q]) => [
          id,
          {
            type: 'score',
            score: 3,
            confidence: 1,
            probabilities: { 0: 0, 1: 0, 2: 0, 3: 1 },
            legend: Object.fromEntries(
              q.criteria.map((label, i) => [i, label]),
            ),
          },
        ]),
      ),
    });
  };
  state.ownerId = 'owner-a';
  state.registry.clear();
  state.objects.clear();
  state.calls = [];
  state.directionErrors = [];
});
test('disabled feature does not access storage', async () => {
  state.env = {};
  for (const conditioning of ['images', 'principles', 'house'])
    assert.equal(
      await preparePosterTaste({ ...input, conditioning }),
      undefined,
    );
  assert.deepEqual(state.calls, []);
});
test('another account cannot discover or consume a private corpus', async () => {
  install('owner-b');
  for (const conditioning of ['images', 'principles', 'house'])
    assert.equal(
      await preparePosterTaste({ ...input, conditioning }),
      undefined,
    );
  assert.equal(
    state.calls.some((c) => c.stage === 'read'),
    false,
  );
});
test('oversized catalogs fail closed and invalid release names never become keys', async () => {
  const { prefix } = install();
  state.objects.get(prefix + 'catalog.json').size = 6000001;
  await assert.rejects(preparePosterTaste(input), { status: 503 });
  state.env.POSTER_TASTE_RELEASE = '../other';
  state.calls = [];
  await assert.rejects(preparePosterTaste(input), { status: 503 });
  assert.deepEqual(state.calls, []);
});

test('unreviewed subject matches cannot reintroduce an unrelated overview', async () => {
  const { catalog } = install();
  catalog.overview = {
    hash: 'c'.repeat(64),
    width: 100,
    height: 100,
    imageCount: 420,
  };
  state.env.TYPESAFE_MODE = 'off';
  assert.equal(await preparePosterTaste(input), undefined);
  assert.equal(
    state.calls.some(
      (call) => call.stage === 'read' && !call.key.endsWith('catalog.json'),
    ),
    false,
  );
  assert.equal(
    state.calls.some((call) => call.stage === 'direction'),
    false,
  );
});

test('principles mode preserves the exact six-principle input without semantic calls, individual descriptions or pixels', async () => {
  const { catalog } = install();
  catalog.overview = {
    hash: 'c'.repeat(64),
    width: 100,
    height: 100,
    imageCount: 420,
  };
  state.env.POSTER_TASTE_DIRECTION_MODEL = 'test-model';
  const discovery = await discoverPosterTaste({
    ...input,
    conditioning: 'principles',
  });
  const guidance = JSON.parse(discovery.guidance);
  assert.equal(guidance.mode, 'principles-only');
  assert.equal(guidance.principles.length, 6);
  assert.equal(
    discovery.guidance,
    JSON.stringify({
      mode: 'principles-only',
      principles: [
        'A single clear hierarchy should carry the communication at thumbnail size.',
        'Choose scale, grouping and whitespace for the actual amount of supplied wording.',
        'Make letterform character respond to the subject and visual medium.',
        'Use purposeful contrast and quiet areas to keep every supplied word legible.',
        'Integrate imagery and type through a meaningful spatial relationship.',
        'Choose a coherent visual language; originality comes from a subject-specific idea, not extra ornaments.',
      ],
      boundary:
        'No library pixels or individual poster descriptions are supplied. Invent the concept, medium, palette, spatial arrangement and artwork from the current brief. These are craft principles, not source content.',
    }),
  );
  assert.equal(guidance.focus, undefined);
  assert.doesNotMatch(discovery.guidance, /Blue|Drawing|Expressive/);
  const result = await preparePosterTaste({ ...input, discovery });
  assert.deepEqual(result.references, []);
  assert.equal(result.prompt, '');
  assert.deepEqual(result.diagnostic.referenceIds, []);
  assert.deepEqual(result.diagnostic.reviewedReferenceIds, []);
  assert.deepEqual(result.diagnostic.semantic, {
    status: 'skipped',
    reason: 'principles-only',
    catalogCount: 1,
    scannedCount: 0,
    semanticCount: 0,
    checkedCount: 0,
    fallbackCount: 0,
    matchCount: 0,
    closeMatchCount: 0,
    inputTokens: 0,
    elapsedMs: 0,
  });
  assert.deepEqual(discovery.items, []);
  assert.deepEqual(discovery.matches, []);
  assert.equal(discovery.includeOverview, false);
  assert.equal(
    state.calls.some((call) => call.stage === 'semantic'),
    false,
  );
  assert.equal(result.diagnostic.overviewAttached, false);
  assert.equal(result.diagnostic.imageInputCount, 0);
  assert.equal(
    state.calls.some(
      (call) => call.stage === 'read' && !call.key.endsWith('catalog.json'),
    ),
    false,
  );
  assert.equal(
    state.calls.some((call) => call.stage === 'direction'),
    false,
  );
});

test('disabled semantics retains only general craft principles, without claiming a lookup', async () => {
  install();
  state.env.TYPESAFE_MODE = 'off';
  const result = await preparePosterTaste({
    ...input,
    conditioning: 'principles',
  });
  assert.deepEqual(result.references, []);
  assert.deepEqual(result.diagnostic.referenceIds, []);
  assert.deepEqual(result.diagnostic.reviewedReferenceIds, []);
  assert.equal(result.diagnostic.semantic.closeMatchCount, 0);
  assert.equal(result.diagnostic.semantic.status, 'skipped');
  assert.equal(
    state.calls.some((call) => call.stage === 'semantic'),
    false,
  );
});

test('principles mode retains registered catalog ownership and validity checks before exposing guidance', async () => {
  for (const corrupt of [
    (catalog, object) => {
      object.customMetadata.ownerId = 'owner-b';
    },
    (catalog) => {
      catalog.ownerId = 'owner-b';
    },
    (catalog) => {
      catalog.release = 'another-release';
    },
    (_catalog, object) => {
      object.size = 6000001;
    },
  ]) {
    const { catalog, prefix } = install();
    corrupt(catalog, state.objects.get(prefix + 'catalog.json'));
    await assert.rejects(
      preparePosterTaste({ ...input, conditioning: 'principles' }),
      { status: 503 },
    );
  }
  assert.equal(
    state.calls.some((call) => call.stage === 'semantic'),
    false,
  );
  assert.equal(
    state.calls.some(
      (call) => call.stage === 'read' && !call.key.endsWith('catalog.json'),
    ),
    false,
  );
});

test('house mode attaches owned library pixels as a quality bar without an overview or semantic calls', async () => {
  const { catalog, item } = install();
  catalog.overview = {
    hash: 'c'.repeat(64),
    width: 100,
    height: 100,
    imageCount: 420,
  };
  const discovery = await discoverPosterTaste({
    ...input,
    conditioning: 'house',
  });
  assert.deepEqual(
    discovery.items.map((entry) => entry.id),
    [item.id],
  );
  assert.equal(discovery.includeOverview, false);
  const guidance = JSON.parse(discovery.guidance);
  assert.equal(guidance.mode, 'house-references');
  assert.equal(guidance.references.length, 1);
  assert.match(guidance.boundary, /never reuse their wording/);
  const result = await preparePosterTaste({ ...input, discovery });
  assert.equal(result.references.length, 1);
  assert.equal(result.references[0].mimeType, 'image/jpeg');
  assert.match(result.prompt, /CURATED ART-DIRECTION REFERENCES/);
  assert.equal(result.diagnostic.conditioning, 'house');
  assert.equal(result.diagnostic.overviewAttached, false);
  assert.equal(result.diagnostic.imageInputCount, 1);
  assert.equal(
    state.calls.some((call) => call.stage === 'semantic'),
    false,
  );
});
