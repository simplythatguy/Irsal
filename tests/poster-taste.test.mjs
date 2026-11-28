import test from 'node:test';
import assert from 'node:assert/strict';
import {
  requestsSurfaceTexture,
  selectHouseReferences,
  selectPosterTaste,
  posterTastePrompt,
  posterTasteCatalogSchema,
} from '../lib/poster-taste.ts';
import { matchPosterReferences } from '../lib/poster-reference-matching.ts';

function item(id, overrides = {}) {
  return {
    id: id.repeat(64),
    family: 'illustrated',
    topics: ['coffee'],
    tags: ['hand-drawn', 'social', 'warm'],
    languages: ['en'],
    textDensity: 'moderate',
    aspectRatio: 0.8,
    composition: 'Asymmetric letter and drawing relationship.',
    typography: 'Characterful display letters with clear supporting text.',
    imagery: 'Flat monoline illustration.',
    palette: 'Dark ink on warm cream.',
    rules: ['Keep a clear information group.'],
    craft: 4,
    ...overrides,
  };
}
const makeCatalog = (items) =>
  posterTasteCatalogSchema.parse({
    version: 'poster-taste-v1',
    release: 'test',
    ownerId: 'owner',
    corpusHash: '0'.repeat(64),
    items,
  });

function semanticScore(question, probabilities) {
  const peak = probabilities.indexOf(Math.max(...probabilities));
  const spread = probabilities.reduce(
    (sum, probability, level) => sum + probability * Math.abs(level - peak),
    0,
  );
  const uniformSpread =
    probabilities.reduce(
      (sum, _, level) => sum + Math.abs(level - (probabilities.length - 1) / 2),
      0,
    ) / probabilities.length;
  return {
    type: 'score',
    score: probabilities.reduce(
      (sum, probability, level) => sum + probability * level,
      0,
    ),
    confidence: Math.max(0, 1 - spread / uniformSpread),
    legend: Object.fromEntries(
      question.criteria.map((label, index) => [String(index), label]),
    ),
    probabilities: Object.fromEntries(
      probabilities.map((probability, index) => [String(index), probability]),
    ),
  };
}

function subjectTransport(
  subjectProbabilities,
  structureProbabilities = [0, 0, 0, 1],
) {
  return async (_, options) => {
    const body = JSON.parse(options.body);
    return Response.json({
      model: 'test',
      answers: Object.fromEntries(
        Object.entries(body.questions).map(([id, question]) => {
          const index = Number(id.split('_')[1]);
          const probabilities = id.startsWith('subject_')
            ? typeof subjectProbabilities === 'function'
              ? subjectProbabilities(body.state.posters[index])
              : subjectProbabilities
            : structureProbabilities;
          return [id, semanticScore(question, probabilities)];
        }),
      ),
    });
  };
}

test('topic and explicit visual style determine references, not a universal preset', () => {
  const coffee = item('a');
  const tech = item('b', {
    family: 'geometric',
    topics: ['technology', 'coding'],
    tags: ['pixel', 'innovation', 'blue'],
  });
  const catalog = makeCatalog([coffee, tech]);
  assert.equal(
    selectPosterTaste({
      catalog,
      brief: 'A hand-drawn coffee cafe gathering',
      aspectRatio: 0.8,
      count: 1,
    })[0].id,
    coffee.id,
  );
  assert.equal(
    selectPosterTaste({
      catalog,
      brief: 'Pixel graphic coding hackathon',
      aspectRatio: 0.8,
      count: 1,
    })[0].id,
    tech.id,
  );
});
test('flat-color and no-portrait requests avoid contradictory photographic examples', () => {
  const drawing = item('a', {
    topics: ['culture', 'religious'],
    tags: ['arabic', 'geometric'],
    languages: ['ar'],
  });
  const photo = item('b', {
    family: 'editorial-photo',
    topics: ['culture', 'religious'],
    tags: ['arabic', 'geometric'],
    languages: ['ar'],
    imagery: 'Photographic studio portrait with mosque.',
    craft: 5,
  });
  const catalog = makeCatalog([photo, drawing]);
  assert.equal(
    selectPosterTaste({
      catalog,
      brief: 'ملصق عربي بألوان مسطحة دون صور',
      aspectRatio: 0.8,
      count: 1,
    })[0].id,
    drawing.id,
  );
});
test('explicit negative style preference is not treated as a positive style request', () => {
  const drawing = item('a');
  const minimal = item('b', {
    family: 'minimal',
    tags: ['minimal', 'coffee', 'social'],
  });
  assert.equal(
    selectPosterTaste({
      catalog: makeCatalog([drawing, minimal]),
      brief: 'Coffee night, avoid minimal design; hand-drawn illustration',
      aspectRatio: 0.8,
      count: 1,
    })[0].id,
    drawing.id,
  );
});
test('selection is repeatable, bounded and never duplicates an image', () => {
  const catalog = makeCatalog([item('a'), item('b'), item('c')]);
  const input = {
    catalog,
    brief: 'Coffee',
    aspectRatio: 0.8,
    variation: 'captured-request',
  };
  const selected = selectPosterTaste(input);
  assert.deepEqual(selected, selectPosterTaste(input));
  assert.equal(new Set(selected.map((i) => i.id)).size, 3);
  assert.equal(selectPosterTaste({ ...input, count: 0 }).length, 0);
  assert.equal(selectPosterTaste({ ...input, count: 1 }).length, 1);
  assert.equal(selectPosterTaste({ ...input, count: 20 }).length, 3);
});
test('reference roles preserve user authority and exclude source identities', () => {
  const prompt = posterTastePrompt([item('a'), item('b')], 4);
  assert.match(prompt, /References 4–5/);
  assert.match(prompt, /Reference 4: illustrated/);
  assert.match(prompt, /Reference 5: illustrated/);
  assert.match(prompt, /wording, dates, venues, logos, signatures, faces/);
  assert.match(
    prompt,
    /current brief and the user's own references take precedence/,
  );
  assert.equal(posterTastePrompt([]), '');
});
test('catalog rejects paths, invalid IDs and oversized serving corpora', () => {
  assert.throws(() => makeCatalog([item('../other')]));
  assert.throws(() =>
    makeCatalog(Array.from({ length: 2001 }, () => item('a'))),
  );
});

test('unrelated craft scores never force a reference and explicit exclusions are hard filters', () => {
  const photo = item('a', {
    topics: ['real estate'],
    tags: ['architecture'],
    family: 'editorial-photo',
    imagery: 'Photographic architecture.',
    craft: 5,
  });
  assert.deepEqual(
    selectPosterTaste({
      catalog: makeCatalog([photo]),
      brief: 'Chess tournament',
      aspectRatio: 0.8,
    }),
    [],
  );
  assert.deepEqual(
    selectPosterTaste({
      catalog: makeCatalog([photo]),
      brief: 'Real estate, no photography',
      aspectRatio: 0.8,
    }),
    [],
  );
});

test('bounded review never backfills close references with unreviewed candidates', async () => {
  const items = Array.from({ length: 420 }, (_, index) => ({
    ...item('a'),
    id: index.toString(16).padStart(64, '0'),
    subjects: [`Coffee gathering ${index}`],
  }));
  let calls = 0;
  let reviewed = 0;
  const accepted = subjectTransport([0, 0, 0, 1]);
  const result = await matchPosterReferences({
    catalog: makeCatalog(items),
    brief: 'Coffee meetup',
    aspectRatio: 0.8,
    env: { TYPESAFE_API_KEY: 'test' },
    request: async (...args) => {
      calls++;
      reviewed += JSON.parse(args[1].body).state.posters.length;
      return accepted(...args);
    },
  });
  assert.ok(calls <= 5);
  assert.ok(reviewed <= 40);
  assert.equal(result.matches.length, 420);
  assert.equal(result.closeMatches.length, reviewed);
  assert.equal(result.diagnostic.closeMatchCount, reviewed);
  assert.ok(result.diagnostic.fallbackCount > 0);
  assert.ok(
    result.closeMatches.every(
      ({ subjectProbability }) => subjectProbability === 1,
    ),
  );
  assert.ok(result.matches.some((entry) => !('subjectProbability' in entry)));
});

test('house references keep strong, varied, well-proportioned examples and vary by request', () => {
  const families = ['typographic', 'collage', 'editorial-photo', 'illustrated'];
  const strong = 'abcdef0123'
    .split('')
    .map((id, index) =>
      item(id, { family: families[index % 4], craft: 4.2 + index / 100 }),
    );
  const catalog = makeCatalog([
    ...strong,
    item('4', { craft: 2.5 }),
    item('5', { craft: 4.8, textDensity: 'dense' }),
    item('6', { craft: 4.8, aspectRatio: 1.78 }),
  ]);
  const picks = new Set();
  for (const variation of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const selected = selectHouseReferences({
      catalog,
      brief: 'Coffee gathering',
      aspectRatio: 0.8,
      variation,
    });
    assert.equal(selected.length, 3);
    assert.equal(new Set(selected.map((entry) => entry.family)).size, 3);
    for (const entry of selected) {
      assert.ok(entry.craft >= 3.6);
      assert.notEqual(entry.textDensity, 'dense');
      assert.ok(entry.aspectRatio < 1);
      picks.add(entry.id);
    }
  }
  assert.ok(picks.size > 3, 'different requests see different references');
  assert.deepEqual(
    selectHouseReferences({
      catalog,
      brief: 'Coffee gathering',
      aspectRatio: 0.8,
      variation: 'a',
      count: 0,
    }),
    [],
  );
});

test('house references leave out worn, grainy examples unless the brief asks for texture', () => {
  const families = ['typographic', 'collage', 'editorial-photo', 'illustrated'];
  const clean = 'abcd'
    .split('')
    .map((id, index) =>
      item(id, { family: families[index], imagery: 'Flat solid shapes.' }),
    );
  const worn = 'ef01'.split('').map((id, index) =>
    item(id, {
      family: families[index],
      imagery: 'Distressed risograph print with heavy grain.',
    }),
  );
  const catalog = makeCatalog([...clean, ...worn]);
  const wornIds = new Set(worn.map((entry) => entry.id));
  for (const variation of ['a', 'b', 'c', 'd']) {
    const selected = selectHouseReferences({
      catalog,
      brief: 'Coffee gathering',
      aspectRatio: 0.8,
      variation,
    });
    assert.ok(selected.length > 0);
    assert.ok(selected.every((entry) => !wornIds.has(entry.id)));
  }
  const vintage = 'abcdefgh'.split('').flatMap((variation) =>
    selectHouseReferences({
      catalog,
      brief: 'Coffee gathering, vintage letterpress look',
      aspectRatio: 0.8,
      variation,
    }),
  );
  assert.ok(vintage.some((entry) => wornIds.has(entry.id)));
  assert.equal(requestsSurfaceTexture('Neon green on deep purple'), false);
  assert.equal(requestsSurfaceTexture('a grainy film look'), true);
});
