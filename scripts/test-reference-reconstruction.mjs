import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { generateOpenAIStructured } from '../lib/openai-structured.ts';
import {
  referenceReconstructionSchema,
  assembleReferenceComposition,
  RECONSTRUCTION_INSTRUCTION,
} from '../lib/reference-reconstruction.ts';
import { validateDesign } from '../lib/design-engine.ts';

process.loadEnvFile();
const [round] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '')) throw Error('Use fresh round.');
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
for (const id of ['tech-buildfest', 'arabic-iftar']) {
  const folder = join(root, id);
  await mkdir(folder, { recursive: true });
  const sourceRound = id === 'tech-buildfest' ? 62 : 66;
  const request = await read(
    `work/benchmark/round-${sourceRound}/${id}/request.json`,
  );
  const generation = await read(
    `work/benchmark/round-${id === 'tech-buildfest' ? 64 : 66}/${id}/generation.json`,
  );
  const direction = request.direction ?? generation.document.artDirection;
  direction.referenceBackground = true;
  const copy =
    request.copy ??
    generation.document.layers
      .filter((l) => l.type === 'text')
      .map(({ id, role, text }) => ({ id, role, text }));
  const corrections =
    id === 'tech-buildfest'
      ? [
          'Supporting copy needs dark ink on orange for strong contrast; preserve the light display headline.',
        ]
      : [
          'Preserve the study’s lighter supporting weights and the coherent phrase breaks. Keep details entirely on quiet purple pixels.',
        ];
  const input = {
    copy,
    corrections,
    reference: direction.referenceUrl,
    artwork: direction.artworkUrl,
  };
  await save(join(folder, 'request.json'), {
    brief: request.brief,
    sourceRound,
    ...input,
  });
  const images = await Promise.all(
    [direction.referenceUrl, direction.artworkUrl].map(async (url) => {
      if (!/^\/api\/assets\/[a-f0-9-]+$/.test(url))
        throw Error('Only saved local assets.');
      const response = await fetch('http://localhost:3000' + url);
      if (!response.ok) throw Error('Artwork unavailable.');
      return {
        mimeType: response.headers.get('content-type').split(';')[0],
        data: Buffer.from(await response.arrayBuffer()).toString('base64'),
      };
    }),
  );
  const results = await Promise.all(
    ['low', 'medium'].map(async (reasoningEffort) => {
      const started = performance.now();
      let diagnostics;
      try {
        const reconstruction = await generateOpenAIStructured(
          referenceReconstructionSchema(copy),
          RECONSTRUCTION_INSTRUCTION,
          input,
          {
            apiKey: process.env.OPENAI_API_KEY,
            model: 'gpt-6-astra',
            reasoningEffort,
            images,
            timeoutMs: 180000,
            onDiagnostics: (d) => {
              diagnostics = d;
            },
          },
        );
        const assembled = assembleReferenceComposition(
          copy,
          reconstruction,
          direction.artworkUrl,
          direction.palette[0],
        );
        const document = {
          version: 1,
          background: assembled.background,
          layers: assembled.layers,
          overrides: {},
          artDirection: { ...direction, layout: assembled.approach },
        };
        validateDesign(document, new Set([direction.artworkUrl]));
        return {
          reasoningEffort,
          status: 'composed',
          elapsedMs: Math.round(performance.now() - started),
          diagnostics,
          document,
        };
      } catch (error) {
        return {
          reasoningEffort,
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
    results: results.map(({ document: _document, ...rest }) => rest),
  });
  const valid = results.filter((result) => result.document);
  if (valid.length)
    await save(join(folder, 'generation.json'), {
      event: generation.event,
      document: valid[0].document,
      candidates: valid.map((r) => r.document),
      reflow: true,
      diagnostics: {
        modelComparison: valid.map(({ reasoningEffort, elapsedMs }, index) => ({
          index,
          model: 'gpt-6-astra ' + reasoningEffort,
          elapsedMs,
        })),
      },
    });
  console.log(
    JSON.stringify({
      id,
      results: results.map(({ reasoningEffort, status, elapsedMs }) => ({
        reasoningEffort,
        status,
        elapsedMs,
      })),
    }),
  );
}
