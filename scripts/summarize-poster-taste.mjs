import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    candidate: { type: 'string' },
    baseline: { type: 'string' },
    reviews: { type: 'string' },
    out: { type: 'string' },
    cases: { type: 'string', default: 'docs/poster-taste-benchmark.json' },
  },
});
if (!values.candidate || !values.baseline || !values.reviews || !values.out)
  throw Error('Use --candidate DIR --baseline DIR --reviews DIR --out JSON.');
const root = resolve(values.candidate),
  baseline = resolve(values.baseline),
  reviews = resolve(values.reviews);
const plan = JSON.parse(await readFile(join(root, 'plan.json'), 'utf8'));
const gate = JSON.parse(
  await readFile(resolve(values.cases), 'utf8'),
).releaseGate;
const dimensions = [
  'hierarchy',
  'typography',
  'composition',
  'color',
  'imagery',
  'distinctiveness',
  'readability',
];
const rows = [];
let cost = 0,
  baselineCost = 0;
const operational = {
  candidateInitialFailures: 0,
  candidateRecoveredImages: 0,
  directionRetryAttempts: 0,
  baselineInitialFailures: 0,
  baselineRecoveredImages: 0,
};
for (const job of plan.jobs) {
  const review = await readFile(join(reviews, job.id + '.json'), 'utf8').then(
    JSON.parse,
    () => null,
  );
  const generated = await readFile(
    join(root, job.id, 'result.json'),
    'utf8',
  ).then(JSON.parse, () => null);
  const before = await readFile(
    join(baseline, job.id, 'result.json'),
    'utf8',
  ).then(JSON.parse, () => null);
  cost += generated?.diagnostic?.cost ?? 0;
  baselineCost += before?.diagnostic?.cost ?? 0;
  const directionFailures = await readFile(
    join(root, job.id, 'direction-failures.jsonl'),
    'utf8',
  ).then(
    (text) => text.trim().split('\n').filter(Boolean).length,
    () => 0,
  );
  operational.directionRetryAttempts += directionFailures;
  if (
    generated?.status !== 'complete' ||
    generated?.originalDeliveryFailed ||
    directionFailures
  )
    operational.candidateInitialFailures++;
  if (generated?.recovered) operational.candidateRecoveredImages++;
  if (before?.status !== 'complete' || before?.originalDeliveryFailed)
    operational.baselineInitialFailures++;
  if (before?.recovered) operational.baselineRecoveredImages++;
  if (
    review?.status !== 'complete' ||
    generated?.status !== 'complete' ||
    before?.status !== 'complete'
  ) {
    rows.push({
      id: job.id,
      caseId: job.case.id,
      slice: job.case.slice,
      status: 'incomplete',
      craftPass: false,
      comparable: false,
      winOrTie: false,
      factFailure: null,
    });
    continue;
  }
  const label = review.mapping.A === 'candidate' ? 'A' : 'B';
  const result = review.result[label];
  const scores = dimensions.map((name) => result[name]);
  const factFailures = result.requiredText.filter(
    (text) => text.status !== 'correct',
  );
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const factFailure = !!factFailures.length || !!result.inventedCopy.length;
  const craftPass =
    mean >= 3.5 &&
    Math.min(...scores) >= 3 &&
    result.styleAdherence === 'yes' &&
    !result.criticalDefects.length &&
    !factFailure;
  rows.push({
    id: job.id,
    caseId: job.case.id,
    slice: job.case.slice,
    status: 'complete',
    meanCraft: mean,
    craftPass,
    comparable: result.referenceStandard !== 'below',
    winOrTie:
      review.result.preferred === label || review.result.preferred === 'tie',
    winner:
      review.result.preferred === 'tie'
        ? 'tie'
        : review.mapping[review.result.preferred],
    factFailure,
    factFailures,
    inventedCopy: result.inventedCopy,
    criticalDefects: result.criticalDefects,
    style: result.styleAdherence,
    elapsedMs: generated.recovered
      ? undefined
      : generated.diagnostic?.elapsedMs,
    originalAttemptMs: generated.recovered
      ? generated.diagnostic?.elapsedMs
      : undefined,
    directionMs: (
      await readFile(join(root, job.id, 'direction.json'), 'utf8').then(
        JSON.parse,
        () => null,
      )
    )?.diagnostic?.elapsedMs,
    recoveredImage: !!generated.recovered,
    directionRetryAttempts: directionFailures,
    weaknesses: result.weaknesses,
  });
}
function rate(key, items = rows) {
  return items.filter((row) => row[key]).length / Math.max(1, items.length);
}
const craftPassRate = rate('craftPass'),
  referenceComparableRate = rate('comparable'),
  baselineWinOrTieRate = rate('winOrTie');
const criticalFactFailures = rows.filter((row) => row.factFailure).length;
const incomplete = rows.filter((row) => row.status !== 'complete').length;
function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const quantile = (p) =>
    sorted.length
      ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]
      : null;
  return {
    n: sorted.length,
    p50: quantile(0.5),
    p95: quantile(0.95),
    maximum: sorted.at(-1) ?? null,
  };
}
// Repetitions from one brief are not independent observations. Resample briefs.
function clusterInterval(key) {
  const ids = [...new Set(rows.map((row) => row.caseId))];
  const groups = ids.map((id) => rows.filter((row) => row.caseId === id));
  let seed = 20260914;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const estimates = [];
  for (let draw = 0; draw < 10000; draw++) {
    let yes = 0,
      n = 0;
    for (let i = 0; i < groups.length; i++)
      for (const row of groups[Math.floor(random() * groups.length)]) {
        yes += row[key] ? 1 : 0;
        n++;
      }
    estimates.push(yes / Math.max(1, n));
  }
  estimates.sort((a, b) => a - b);
  // Uniform observed outcomes produce an uninformative zero-width bootstrap
  // interval; do not display that as certainty about future posters.
  return estimates[249] === estimates[9749]
    ? null
    : [estimates[249], estimates[9749]];
}
const slices = Object.fromEntries(
  [...new Set(rows.map((row) => row.slice))].map((slice) => {
    const r = rows.filter((row) => row.slice === slice);
    return [
      slice,
      {
        n: r.length,
        craftPassRate: rate('craftPass', r),
        referenceComparableRate: rate('comparable', r),
        baselineWinOrTieRate: rate('winOrTie', r),
        criticalFactFailures: r.filter((row) => row.factFailure).length,
      },
    ];
  }),
);
const passed =
  rows.length >= gate.minimumCandidateImages &&
  rows.every((row) => row.status === 'complete') &&
  craftPassRate >= gate.minimumCraftPassRate &&
  referenceComparableRate >= gate.minimumReferenceComparableRate &&
  baselineWinOrTieRate >= gate.minimumBaselineWinOrTieRate &&
  criticalFactFailures <= gate.maximumCriticalFactFailures;
const summary = {
  passed,
  reviewerType: 'model',
  humanAcceptance: false,
  images: rows.length,
  distinctBriefs: new Set(rows.map((row) => row.caseId)).size,
  craftPassRate,
  referenceComparableRate,
  baselineWinOrTieRate,
  criticalFactFailures,
  incomplete,
  operational,
  briefClusterBootstrap95: {
    craftPassRate: clusterInterval('craftPass'),
    referenceComparableRate: clusterInterval('comparable'),
    baselineWinOrTieRate: clusterInterval('winOrTie'),
  },
  latencyMs: {
    direction: distribution(rows.map((row) => row.directionMs)),
    image: distribution(rows.map((row) => row.elapsedMs)),
    directionPlusImage: distribution(
      rows.map((row) =>
        Number.isFinite(row.directionMs) && Number.isFinite(row.elapsedMs)
          ? row.directionMs + row.elapsedMs
          : null,
      ),
    ),
  },
  candidateImageCost: cost,
  baselineImageCost: baselineCost,
  limitations: [
    'Model critics are not the collector’s acceptance.',
    'Repeated images share a brief; treat them as clustered observations.',
    'Image costs exclude art direction, evaluation, storage and annotation.',
    'Latency covers successful recorded direction and image calls, not failed attempts, offline recovery, private storage or browser transport.',
    'Incomplete cases fail the gate but are not labeled observed text errors.',
    'Null bootstrap intervals mean resampling was degenerate, not that future outcomes are certain.',
  ],
  slices,
  rows,
};
await writeFile(resolve(values.out), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, rows: undefined, slices: undefined }));
if (!passed) process.exitCode = 1;
