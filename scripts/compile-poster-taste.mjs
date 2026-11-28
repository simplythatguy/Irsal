import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import {
  posterTasteCatalogSchema,
  POSTER_TASTE_VERSION,
} from '../lib/poster-taste.ts';

const { values } = parseArgs({
  options: {
    corpus: { type: 'string' },
    owner: { type: 'string' },
    release: { type: 'string' },
    'preference-model': { type: 'string' },
    'accept-preference-model': { type: 'boolean', default: false },
  },
});
if (!values.corpus || !values.owner || !values.release)
  throw Error('Use --corpus PATH --owner OWNER_ID --release RELEASE.');
const root = resolve(values.corpus);
const overview = await readFile(join(root, 'overview.json'), 'utf8').then(
  JSON.parse,
  () => undefined,
);
if (overview) {
  const bytes = await readFile(join(root, 'overview.png'));
  if (
    bytes.length > 4_000_000 ||
    createHash('sha256').update(bytes).digest('hex') !== overview.hash
  )
    throw Error('Overview content does not match its manifest.');
}
const manifestText = await readFile(join(root, 'manifest.jsonl'), 'utf8');
const rows = manifestText.trim().split('\n').map(JSON.parse);
if (overview && overview.imageCount !== rows.length)
  throw Error('Rebuild the overview after changing the library.');
const items = [],
  evaluations = [],
  missing = [],
  excluded = [];
const reviewFile = await readFile(
  join(root, 'curator-review.json'),
  'utf8',
).then(JSON.parse, () => ({}));
const annotationHashes = [];
for (const row of rows) {
  const raw = await readFile(
    join(root, 'annotations', row.id + '.json'),
    'utf8',
  ).catch(() => null);
  const record = raw ? JSON.parse(raw) : null;
  if (record?.status !== 'complete') {
    missing.push(row.id);
    continue;
  }
  annotationHashes.push(createHash('sha256').update(raw).digest('hex'));
  const a = record.annotation;
  const craft =
    Object.values(a.scores).reduce((sum, value) => sum + value, 0) /
    Object.keys(a.scores).length;
  evaluations.push({
    ...row,
    annotation: a,
    craft,
    review: reviewFile[row.id] ?? null,
  });
  const reason =
    row.label !== 'liked'
      ? row.label
      : !['train', 'reference'].includes(row.split)
        ? row.split
        : a.isMockup
          ? 'mockup'
          : a.hasWatermark
            ? 'watermark'
            : reviewFile[row.id]?.exclude
              ? 'curator-excluded'
              : null;
  if (reason) {
    excluded.push({ id: row.id, index: row.index, reason });
    // A reference-only collection remains completely searchable. Mockups and
    // watermarked examples can inform structure in the broad overview but are
    // never promoted to close image references. Frozen holdouts stay excluded.
    if (row.split !== 'reference' || !['mockup', 'watermark'].includes(reason))
      continue;
  }
  items.push({
    id: row.id,
    family: a.family,
    topics: a.topics,
    tags: a.tags,
    subjects: a.subjects,
    structures: a.structures,
    useCases: a.useCases,
    languages: a.languages,
    textDensity: a.textDensity,
    aspectRatio: row.aspectRatio,
    composition: a.composition,
    typography: a.typography,
    imagery: a.imagery,
    palette: a.palette,
    rules: a.transferableRules,
    craft: Math.round(craft * 100) / 100,
    ...(reason ? { detailEligible: false } : {}),
  });
}
if (missing.length)
  throw Error(
    `${missing.length} images lack a completed evaluation. Finish annotation before compiling.`,
  );
const evaluationText =
  evaluations.map((r) => JSON.stringify(r)).join('\n') + '\n';
let preferenceIdentity = '';
if (values['preference-model']) {
  if (!values['accept-preference-model'])
    throw Error(
      'Review the trained model and held-out slices, then pass --accept-preference-model to include its scores.',
    );
  const modelRoot = resolve(values['preference-model']);
  const report = JSON.parse(
    await readFile(join(modelRoot, 'training-report.json'), 'utf8'),
  );
  const hash = createHash('sha256').update(evaluationText).digest('hex');
  if (!report.metricGatePassed || report.datasetHash !== hash)
    throw Error(
      'Preference model failed its metric gate or belongs to a different dataset.',
    );
  const scores = (
    await readFile(join(modelRoot, 'preference-scores.jsonl'), 'utf8')
  )
    .trim()
    .split('\n')
    .map(JSON.parse);
  preferenceIdentity = JSON.stringify({ report, scores });
  const byId = new Map(scores.map((row) => [row.id, row]));
  for (const item of items) {
    const score = byId.get(item.id);
    if (!score || score.datasetHash !== hash)
      throw Error('Missing or mismatched preference score.');
    item.preference = score.preference;
  }
}
const catalog = posterTasteCatalogSchema.parse({
  version: POSTER_TASTE_VERSION,
  release: values.release,
  ownerId: values.owner,
  overview,
  corpusHash: createHash('sha256')
    .update(
      manifestText +
        annotationHashes.join('\n') +
        JSON.stringify(reviewFile) +
        preferenceIdentity +
        JSON.stringify(overview ?? null) +
        JSON.stringify(items),
    )
    .digest('hex'),
  items,
});
await writeFile(join(root, 'catalog.json'), JSON.stringify(catalog));
await writeFile(join(root, 'evaluations.jsonl'), evaluationText);
await writeFile(join(root, 'excluded.json'), JSON.stringify(excluded, null, 2));
const families = {},
  languages = {};
for (const row of evaluations) {
  families[row.annotation.family] = (families[row.annotation.family] ?? 0) + 1;
  for (const language of row.annotation.languages)
    languages[language] = (languages[language] ?? 0) + 1;
}
const summary = {
  images: rows.length,
  evaluated: evaluations.length,
  serving: items.length,
  detailEligible: items.filter((item) => item.detailEligible !== false).length,
  excluded: excluded.length,
  families,
  languages,
  mockups: evaluations.filter((r) => r.annotation.isMockup).length,
  watermarks: evaluations.filter((r) => r.annotation.hasWatermark).length,
  meanCraft:
    evaluations.reduce((sum, r) => sum + r.craft, 0) / evaluations.length,
  corpusHash: catalog.corpusHash,
};
await writeFile(
  join(root, 'evaluation-summary.json'),
  JSON.stringify(summary, null, 2),
);
const table = evaluations
  .map(
    (r) =>
      `| ${r.index} | [${r.sources[0].path.split(/[\\/]/).at(-1)}](${r.asset}) | ${r.annotation.family} | ${r.annotation.languages.join(', ')} | ${r.craft.toFixed(2)} | ${r.split} | ${r.annotation.weaknesses.join('; ').replaceAll('|', '/')} |`,
  )
  .join('\n');
const labelCounts = Object.fromEntries(
  [...new Set(rows.map((r) => r.label))].map((label) => [
    label,
    rows.filter((r) => r.label === label).length,
  ]),
);
await writeFile(
  join(root, 'evaluation-index.md'),
  `# Poster corpus evaluation\n\nEvery image has an individual cached visual assessment in annotations/. Scores are model observations, not human preference labels. Folder labels: ${JSON.stringify(labelCounts)}.\n\n${items.length} training-partition references are eligible for serving. Validation and test references are excluded from retrieval. Per-record source rights govern eligibility for weight training.\n\n| # | Source | Family | Languages | Mean craft / 5 | Split | Observed limitations |\n|---|---|---|---|---|---|---|\n${table}\n`,
);
console.log(JSON.stringify(summary));
