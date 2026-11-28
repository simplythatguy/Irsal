import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { generateOpenAIStructured } from '../lib/openai-structured.ts';
import {
  compositionLayoutSchema,
  assembleComposition,
} from '../lib/design-composition.ts';
import { validateDesign } from '../lib/design-engine.ts';
import { CANDIDATE_INSTRUCTION } from '../lib/design-prompts.ts';
process.loadEnvFile();
const [round, sourceRound = '62'] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !/^\d+$/.test(sourceRound))
  throw Error('Use fresh round and source round.');
const root = join('work/benchmark', 'round-' + round);
if (
  await access(root).then(
    () => true,
    () => false,
  )
)
  throw Error('Existing round.');
await mkdir(root, { recursive: true });
const read = (path) => readFile(path, 'utf8').then(JSON.parse);
const save = (path, data) => writeFile(path, JSON.stringify(data, null, 2));
for (const id of ['tech-buildfest', 'conference-cities', 'arabic-iftar']) {
  const folder = join(root, id);
  await mkdir(folder, { recursive: true });
  const request = await read(
    'work/benchmark/round-' + sourceRound + '/' + id + '/request.json',
  );
  const original = await read('work/benchmark/round-30/' + id + '/result.json');
  const { copy, direction, assets } = request;
  const urls = [
    ...(direction.referenceUrl ? [direction.referenceUrl] : []),
    ...assets.map((a) => a.url),
  ];
  const images = await Promise.all(
    urls.map(async (url) => {
      if (!/^\/api\/assets\/[a-f0-9-]+$/.test(url))
        throw Error('Only local saved assets.');
      const response = await fetch('http://localhost:3000' + url);
      if (!response.ok) throw Error('Saved artwork missing.');
      return {
        mimeType: response.headers.get('content-type').split(';')[0],
        data: Buffer.from(await response.arrayBuffer()).toString('base64'),
      };
    }),
  );
  await save(join(folder, 'request.json'), {
    ...request,
    sourceRound,
    mode: 'OpenAI native composition, same copy and saved artwork, no new image requests',
  });
  const attempts = await Promise.all(
    ['gpt-5.6-luna', 'gpt-6-astra'].map(async (model) => {
      const started = performance.now();
      let diagnostics;
      try {
        const layout = await generateOpenAIStructured(
          compositionLayoutSchema(
            copy,
            assets.map((a) => a.url),
          ),
          CANDIDATE_INSTRUCTION,
          {
            brief: request.brief,
            plan: { event: original.event, artDirection: direction, copy },
            assets,
            visualReference: direction.referenceUrl
              ? { imageIndex: 0, role: 'Reference only; never a layer asset' }
              : undefined,
            variant: direction.concept,
          },
          {
            apiKey: process.env.OPENAI_API_KEY,
            model,
            images,
            reasoningEffort: 'medium',
            timeoutMs: 180000,
            onDiagnostics: (d) => {
              diagnostics = d;
            },
          },
        );
        const result = assembleComposition(copy, layout);
        const document = {
          version: 1,
          background: result.background,
          layers: result.layers,
          overrides: {},
          artDirection: { ...direction, layout: result.approach },
        };
        validateDesign(document, new Set(assets.map((a) => a.url)));
        return {
          model,
          status: 'composed',
          elapsedMs: Math.round(performance.now() - started),
          diagnostics,
          document,
        };
      } catch (error) {
        return {
          model,
          status: 'failed',
          elapsedMs: Math.round(performance.now() - started),
          diagnostics,
          error: error.message,
          validationIssues: error.validationIssues,
        };
      }
    }),
  );
  await save(join(folder, 'comparison.json'), {
    id,
    attempts: attempts.map(({ document: _document, ...rest }) => rest),
  });
  const valid = attempts.filter((a) => a.document);
  if (valid.length)
    await save(join(folder, 'generation.json'), {
      event: original.event,
      document: valid[0].document,
      candidates: valid.map((a) => a.document),
      reflow: true,
      diagnostics: {
        modelComparison: valid.map(({ model, elapsedMs }, index) => ({
          index,
          model,
          elapsedMs,
        })),
      },
    });
  console.log(id + ': ' + valid.length + ' native compositions saved.');
}
