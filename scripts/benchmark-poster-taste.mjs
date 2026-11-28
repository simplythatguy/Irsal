import {
  readFile,
  writeFile,
  appendFile,
  mkdir,
  access,
} from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import { createHash } from 'node:crypto';
import { imageDesignPrompt, imageOutputSize } from '../lib/image-design.ts';
import { blankCampaign } from '../lib/document.ts';
import { generateRunwareImage } from '../lib/runware-image.ts';
import { RUNWARE_SUNBURST_MODEL } from '../lib/image-provider.ts';
import {
  selectPosterTaste,
  posterTastePrompt,
  posterTasteCatalogSchema,
} from '../lib/poster-taste.ts';
import {
  commissionPosterDirection,
  posterArtDirectionPrompt,
} from '../lib/poster-art-direction.ts';

const { values } = parseArgs({
  options: {
    cases: { type: 'string' },
    corpus: { type: 'string' },
    out: { type: 'string' },
    variant: { type: 'string', default: 'taste' },
    repeat: { type: 'string', default: '1' },
    concurrency: { type: 'string', default: '3' },
    limit: { type: 'string', default: '1000' },
    run: { type: 'boolean', default: false },
    director: { type: 'boolean', default: false },
    partition: { type: 'string', default: 'all' },
    'case-ids': { type: 'string' },
    'director-provider': { type: 'string', default: 'openai' },
    'retry-direction-failures': { type: 'boolean', default: false },
  },
});
if (
  !values.cases ||
  !values.out ||
  !['baseline', 'taste'].includes(values.variant)
)
  throw Error(
    'Use --cases JSON --out FRESH_FOLDER --corpus PATH --variant baseline|taste [--run].',
  );
if (!['openai', 'gemini'].includes(values['director-provider']))
  throw Error('Invalid art direction provider.');
if (values.director && values.variant === 'baseline')
  throw Error(
    'Baseline must use the original image prompt without art direction.',
  );
const repeats = Number(values.repeat),
  concurrency = Number(values.concurrency),
  limit = Number(values.limit);
if (
  !Number.isInteger(repeats) ||
  repeats < 1 ||
  repeats > 10 ||
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  concurrency > 4 ||
  !Number.isInteger(limit) ||
  limit < 1
)
  throw Error('Invalid benchmark limits.');
const corpus = values.corpus ? resolve(values.corpus) : null;
const catalog =
  values.variant === 'baseline'
    ? null
    : posterTasteCatalogSchema.parse(
        JSON.parse(await readFile(join(corpus, 'catalog.json'), 'utf8')),
      );
if (!['all', 'development', 'test'].includes(values.partition))
  throw Error('Invalid benchmark partition.');
const requestedIds = values['case-ids']?.split(',');
const cases = JSON.parse(await readFile(resolve(values.cases), 'utf8'))
  .cases.filter(
    (entry) =>
      (values.partition === 'all' ||
        (entry.partition ?? 'test') === values.partition) &&
      (!requestedIds || requestedIds.includes(entry.id)),
  )
  .slice(0, limit);
if (
  !cases.length ||
  requestedIds?.some((id) => !cases.some((entry) => entry.id === id))
)
  throw Error('No cases, or an unknown case ID.');
const out = resolve(values.out);
await mkdir(out, { recursive: true });
const jobs = [];
for (const entry of cases)
  for (let repeat = 0; repeat < repeats; repeat++) {
    if (!/^[a-z0-9-]+$/.test(entry.id)) throw Error('Invalid case ID.');
    const document = {
      ...blankCampaign().document,
      customSize: { width: entry.width ?? 1080, height: entry.height ?? 1350 },
    };
    const basePrompt = imageDesignPrompt({
      brief: entry.brief,
      editing: false,
      format: 'portrait',
      document,
      comments: [],
      annotated: false,
      hasSource: false,
    });
    const selected = catalog
      ? selectPosterTaste({
          catalog,
          brief: entry.brief,
          aspectRatio: document.customSize.width / document.customSize.height,
          variation: entry.id + '-' + repeat,
        })
      : [];
    const prompt =
      basePrompt + (selected.length ? posterTastePrompt(selected) : '');
    const size = imageOutputSize(
      document.customSize.width,
      document.customSize.height,
    );
    jobs.push({
      id: entry.id + '-' + repeat,
      case: entry,
      repeat,
      variant: values.variant,
      prompt,
      size,
      referenceIds: selected.map((item) => item.id),
      directionIds: selected.map((item) => item.id),
      catalogHash: catalog?.corpusHash,
    });
  }
const recipeHash = createHash('sha256');
for (const name of [
  'image-design.ts',
  'poster-taste.ts',
  'poster-art-direction.ts',
])
  recipeHash.update(await readFile(new URL('../lib/' + name, import.meta.url)));
const plan = {
  model: RUNWARE_SUNBURST_MODEL,
  quality: 'high',
  director: values.director,
  directorProvider: values['director-provider'],
  partition: values.partition,
  recipeHash: recipeHash.digest('hex'),
  jobs: jobs.map(({ prompt, ...job }) => ({
    ...job,
    templatePromptHash: createHash('sha256').update(prompt).digest('hex'),
  })),
};
const previous = await readFile(join(out, 'plan.json'), 'utf8').then(
  JSON.parse,
  () => null,
);
if (previous && JSON.stringify(previous) !== JSON.stringify(plan))
  throw Error(
    'This output directory belongs to a different benchmark recipe. Use a fresh directory.',
  );
await writeFile(join(out, 'plan.json'), JSON.stringify(plan, null, 2));
console.log(
  JSON.stringify({
    variant: values.variant,
    planned: jobs.length,
    run: values.run,
  }),
);
if (!values.run) process.exit(0);
const env = {
  ...parseEnv(await readFile('.env', 'utf8')),
  ...parseEnv(await readFile('.env.local', 'utf8')),
};
if (!env.RUNWARE_STAGING_API_KEY) throw Error('Missing staging Runware key.');
let stop = false;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (jobs.length && !stop) {
      const job = jobs.shift();
      const folder = join(out, job.id);
      if (
        await access(join(folder, 'request.json')).then(
          () => true,
          () => false,
        )
      ) {
        const failed = await readFile(join(folder, 'result.json'), 'utf8').then(
          JSON.parse,
          () => null,
        );
        const hasDirection = await access(join(folder, 'direction.json')).then(
          () => true,
          () => false,
        );
        const hasImage = await access(join(folder, 'poster.jpg')).then(
          () => true,
          () => false,
        );
        const canRetryDirection =
          values['retry-direction-failures'] &&
          values.director &&
          failed?.status === 'failed' &&
          failed.httpStatus >= 500 &&
          failed.diagnostic?.model ===
            (env.OPENAI_DESIGN_MODEL ?? 'gpt-6-astra') &&
          !failed.diagnostic?.taskUUID &&
          !failed.diagnostic?.provider &&
          !hasDirection &&
          !hasImage;
        if (!canRetryDirection) {
          console.log(job.id + ': already submitted; not replaying');
          continue;
        }
        const previousRequest = JSON.parse(
          await readFile(join(folder, 'request.json'), 'utf8'),
        );
        if (previousRequest.prompt !== job.prompt)
          throw Error(
            'Cannot retry an altered or already-commissioned request.',
          );
        await appendFile(
          join(folder, 'direction-failures.jsonl'),
          JSON.stringify(failed) + '\n',
        );
        console.log(
          job.id +
            ': retrying failed direction; no image was previously submitted',
        );
      }
      await mkdir(folder, { recursive: true });
      await writeFile(
        join(folder, 'request.json'),
        JSON.stringify(
          { ...job, submittedAt: new Date().toISOString() },
          null,
          2,
        ),
      );
      let failedStage = values.director ? 'direction' : 'image';
      try {
        const references = await Promise.all(
          job.referenceIds.map(async (id) => ({
            mimeType: 'image/jpeg',
            data: (
              await readFile(join(corpus, 'assets', id + '.jpg'))
            ).toString('base64'),
          })),
        );
        if (values.director) {
          const provider = values['director-provider'];
          const planned = await commissionPosterDirection(
            {
              brief: job.case.brief,
              aspectRatio: (job.case.width ?? 1080) / (job.case.height ?? 1350),
              items: job.directionIds.map((id) =>
                catalog.items.find((item) => item.id === id),
              ),
              references,
            },
            {
              provider,
              apiKey:
                provider === 'openai' ? env.OPENAI_API_KEY : env.GEMINI_API_KEY,
              model:
                provider === 'openai'
                  ? (env.OPENAI_DESIGN_MODEL ?? 'gpt-6-astra')
                  : (env.GEMINI_MODEL ?? 'gemini-3.8-flash'),
            },
          );
          await writeFile(
            join(folder, 'direction.json'),
            JSON.stringify(planned, null, 2),
          );
          job.prompt += posterArtDirectionPrompt(planned.direction);
          await writeFile(
            join(folder, 'request.json'),
            JSON.stringify(
              { ...job, submittedAt: new Date().toISOString() },
              null,
              2,
            ),
          );
        }
        failedStage = 'image';
        const result = await generateRunwareImage(job.prompt, {
          apiKey: env.RUNWARE_STAGING_API_KEY,
          model: RUNWARE_SUNBURST_MODEL,
          size: job.size,
          references,
        });
        await writeFile(
          join(folder, 'poster.jpg'),
          Buffer.from(result.data, 'base64'),
        );
        await writeFile(
          join(folder, 'result.json'),
          JSON.stringify(
            {
              status: 'complete',
              diagnostic: result.diagnostics,
              completedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
        );
        console.log(job.id + ': complete');
      } catch (error) {
        await writeFile(
          join(folder, 'result.json'),
          JSON.stringify(
            {
              status: 'failed',
              failedStage,
              error: error.message,
              httpStatus: error.status,
              diagnostic: error.diagnostics ?? error.diagnostic,
            },
            null,
            2,
          ),
        );
        console.log(
          job.id + ': failed (' + (error.status ?? 'transport') + ')',
        );
        process.exitCode = 1;
        if ([401, 402, 403, 429].includes(error.status)) stop = true;
      }
    }
  }),
);
