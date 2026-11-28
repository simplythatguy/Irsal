import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  POSTER_ORIGINALITY_VERSION,
  posterOriginalityPlan,
  posterOriginalityQuestion,
  selectDiversePosterMatches,
} from '../lib/poster-originality.ts';

function match(index, score = 20, overrides = {}) {
  return {
    item: {
      id: index.toString(16).padStart(64, '0'),
      family: 'illustrated',
      topics: ['coffee'],
      tags: [],
      languages: ['en'],
      textDensity: 'sparse',
      aspectRatio: 0.8,
      composition: 'A clear relationship between type and subject.',
      typography: 'Readable display lettering.',
      imagery: 'A relevant drawing.',
      palette: 'A controlled palette.',
      rules: [],
      craft: 4,
    },
    score,
    direct: 2,
    structural: 2,
    excluded: false,
    ...overrides,
  };
}

test('an accepted request keeps its exploration after unrelated calls and exposes only versioned indices', () => {
  const requestId = randomUUID();
  const original = posterOriginalityPlan(requestId);
  const question = posterOriginalityQuestion(original);
  for (let index = 0; index < 100; index++) posterOriginalityPlan(randomUUID());
  assert.deepEqual(posterOriginalityPlan(requestId), original);
  assert.equal(posterOriginalityQuestion(original), question);
  assert.deepEqual(Object.keys(original).sort(), [
    'candidate',
    'emphasisIndex',
    'version',
  ]);
  assert.equal(original.version, POSTER_ORIGINALITY_VERSION);
  assert.equal(JSON.stringify(original).includes(requestId), false);
  assert.equal(question.includes(requestId), false);
});

test('independent request IDs cover every candidate and semantic question without unbounded values', () => {
  const candidates = new Set();
  const questions = new Set();
  const combinations = new Set();
  for (let index = 0; index < 1024; index++) {
    const plan = posterOriginalityPlan(randomUUID());
    assert.ok(Number.isInteger(plan.candidate));
    assert.ok(plan.candidate >= 1 && plan.candidate <= 4);
    assert.ok(Number.isInteger(plan.emphasisIndex));
    assert.ok(plan.emphasisIndex >= 0 && plan.emphasisIndex <= 3);
    candidates.add(plan.candidate);
    questions.add(posterOriginalityQuestion(plan));
    combinations.add(`${plan.candidate}:${plan.emphasisIndex}`);
  }
  assert.equal(candidates.size, 4);
  assert.equal(questions.size, 4);
  assert.equal(combinations.size, 16);
});

test('missing keys never collapse silently to a universal plan and invalid indices fail explicitly', () => {
  for (const key of ['', '   ', undefined, null, {}, 'x'.repeat(201)])
    assert.throws(() => posterOriginalityPlan(key), /variation key/);
  const valid = posterOriginalityPlan(randomUUID());
  for (const invalid of [
    { ...valid, candidate: 0 },
    { ...valid, candidate: 5 },
    { ...valid, candidate: 1.5 },
    { ...valid, emphasisIndex: -1 },
    { ...valid, emphasisIndex: 4 },
    { ...valid, emphasisIndex: NaN },
    { ...valid, version: 'unknown-version' },
  ])
    assert.throws(() => posterOriginalityQuestion(invalid), /invalid/);
});

test('reference diversification is stable for replay, varies eligible sets, and never mutates retrieval', () => {
  const ranked = Array.from({ length: 6 }, (_, index) =>
    match(index + 1, 20 - index * 0.2),
  );
  const before = structuredClone(ranked);
  const requestId = randomUUID();
  const selected = selectDiversePosterMatches(ranked, requestId);
  const sets = new Set();
  for (let index = 0; index < 256; index++) {
    const result = selectDiversePosterMatches(ranked, randomUUID());
    assert.equal(result.length, 3);
    assert.equal(new Set(result.map(({ item }) => item.id)).size, 3);
    assert.ok(result.every((entry) => ranked.includes(entry)));
    sets.add(
      result
        .map(({ item }) => item.id)
        .sort()
        .join(','),
    );
  }
  assert.ok(sets.size >= 10, 'new requests must change sets, not just order');
  assert.deepEqual(selectDiversePosterMatches(ranked, requestId), selected);
  assert.deepEqual(ranked, before);
});

test('reference sampling preserves supplied evidence, exclusions, detail eligibility, and the score floor', () => {
  const best = match(1, 20);
  const boundary = match(2, 17.5);
  const excluded = match(3, 100, { excluded: true });
  const unrelated = match(4, 200, { direct: 0, structural: 0 });
  const noDetails = match(5, 300);
  noDetails.item.detailEligible = false;
  const belowFloor = match(6, 17.49);
  const invalidScore = match(7, NaN);
  const ranked = [
    noDetails,
    unrelated,
    excluded,
    best,
    best,
    boundary,
    belowFloor,
    invalidScore,
  ];
  for (let index = 0; index < 32; index++) {
    const selected = selectDiversePosterMatches(ranked, randomUUID());
    assert.equal(selected.length, 2);
    assert.deepEqual(new Set(selected), new Set([best, boundary]));
  }
  assert.deepEqual(selectDiversePosterMatches(ranked, randomUUID(), 0), []);
  assert.equal(selectDiversePosterMatches(ranked, randomUUID(), 1).length, 1);
});

test('no-match and sparse-match results never widen to unrelated references', () => {
  const key = randomUUID();
  assert.deepEqual(selectDiversePosterMatches([], key), []);
  assert.deepEqual(
    selectDiversePosterMatches(
      [
        match(1, 100, { direct: 0, structural: 0 }),
        match(2, 100, { excluded: true }),
      ],
      key,
    ),
    [],
  );
  const best = match(1, 20);
  const ranked = [best, match(2, 10), match(3, 9)];
  for (let index = 0; index < 20; index++)
    assert.deepEqual(selectDiversePosterMatches(ranked, randomUUID()), [best]);
});

test('reference exploration stays inside the bounded leading eligible pool and output budget', () => {
  const ranked = Array.from({ length: 30 }, (_, index) =>
    match(index + 1, 20 - index * 0.01),
  );
  for (let index = 0; index < 32; index++) {
    const selected = selectDiversePosterMatches(ranked, randomUUID());
    assert.ok(selected.every((entry) => ranked.slice(0, 8).includes(entry)));
  }
  for (const count of [-1, 4, 0.5, NaN, Infinity])
    assert.throws(
      () => selectDiversePosterMatches(ranked, randomUUID(), count),
      /zero and three/,
    );
});
