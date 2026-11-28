// Paid, explicit CLI experiment. Reuses saved studies/art; never generates images
// or writes to the user's campaign library. No model is changed in the app.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { generateGeminiStructured } from '../lib/gemini.ts';
import {
  compositionLayoutSchema,
  assembleComposition,
} from '../lib/design-composition.ts';
import { validateDesign } from '../lib/design-engine.ts';
import { CANDIDATE_INSTRUCTION } from '../lib/design-prompts.ts';
import { designGuidance } from '../lib/design-guidance.ts';

const flashLow = process.argv.includes('--flash-low');
const proLow = process.argv.includes('--pro-low');
const proOnly = process.argv.includes('--pro-only');
const captureFailures = process.argv.includes('--capture-failures');
const compactPaths = process.argv.includes('--compact-paths');
const responseFormat = process.argv.includes('--response-format');
const [round, ...sources] = process.argv
  .slice(2)
  .filter((arg) => !['--flash-low', '--pro-low', '--pro-only', '--capture-failures', '--compact-paths', '--response-format'].includes(arg));
if (
  !/^\d+$/.test(round ?? '') ||
  !sources.length ||
  sources.some((source) => !/^\d+:[a-z0-9-]+$/.test(source))
)
  throw Error(
    'Usage: node --experimental-strip-types scripts/compare-composition-models.mjs NEW_ROUND SOURCE_ROUND:CASE_ID ...',
  );
process.loadEnvFile();
if (!process.env.GEMINI_API_KEY)
  throw Error('GEMINI_API_KEY is not configured.');
const root = resolve('work/benchmark');
const destination = join(root, 'round-' + round);
if (
  await access(destination).then(
    () => true,
    () => false,
  )
)
  throw Error('Choose a fresh round; existing attempts are preserved.');
await mkdir(destination, { recursive: true });
const dataset = JSON.parse(
  await readFile('docs/poster-benchmark-60.json', 'utf8'),
);
const read = (path) => readFile(path, 'utf8').then(JSON.parse);
const save = (path, value) => writeFile(path, JSON.stringify(value, null, 2));
for (const source of sources) {
  const [sourceRound, id] = source.split(':');
  const entry = dataset.cases.find((c) => c.id === id);
  if (!entry) throw Error('Unknown benchmark case.');
  const folder = join(root, 'round-' + sourceRound, id);
  const original = await read(join(folder, 'result.json')).catch(() =>
    read(join(folder, 'generation.json')),
  );
  const document = original.document;
  const urls = [
    ...new Set(
      document.layers.flatMap((layer) => (layer.src ? [layer.src] : [])),
    ),
  ];
  const assets = urls.map((url) => ({
    url,
    name: document.layers.find((layer) => layer.src === url)?.name ?? 'Artwork',
  }));
  const reference = document.artDirection?.referenceUrl;
  const images = await Promise.all(
    [...(reference ? [reference] : []), ...urls].map(async (url) => {
      if (!/^\/(?:api\/assets\/[a-f0-9-]+|assets\/[a-zA-Z0-9_.-]+)$/.test(url))
        throw Error('Use saved local artwork only.');
      const response = await fetch('http://localhost:3000' + url);
      if (!response.ok) throw Error('Saved artwork unavailable.');
      return {
        mimeType:
          response.headers.get('content-type')?.split(';')[0] ?? 'image/png',
        data: Buffer.from(await response.arrayBuffer()).toString('base64'),
      };
    }),
  );
  const plan = {
    event: original.event,
    artDirection: document.artDirection,
    copy: document.layers
      .filter((layer) => layer.type === 'text')
      .map(({ id, role, text }) => ({ id, role, text })),
  };
  const input = {
    brief: entry.brief,
    plan,
    assets,
    variant:
      'Reconstruct the strongest relationships of the visual study faithfully, correcting concrete legibility and spacing defects.',
    visualReference: reference
      ? {
          imageIndex: 0,
          role: 'Composition study only. Not an allowed layer asset.',
        }
      : undefined,
    guidance: designGuidance('composition', entry.brief),
  };
  const outputFolder = join(destination, id);
  await mkdir(outputFolder, { recursive: true });
  await save(join(outputFolder, 'request.json'), {
    sourceRound,
    id,
    brief: entry.brief,
    promptHash: entry.sha256,
    mode: 'matched composition-only model comparison',
    input,
    compactPaths,
    responseFormat,
  });
  const models = proOnly ? ['gemini-3.1-pro-preview'] : ['gemini-3.1-pro-preview', 'gemini-3.8-flash'];
  if (randomInt(2)) models.reverse();
  const attempts = await Promise.all(
    models.map(async (model) => {
      const started = performance.now();
      const thinkingLevel = (model === 'gemini-3.8-flash' ? flashLow : proLow)
        ? 'low'
        : 'medium';
      let diagnostics;
      try {
        let layoutSchema = compositionLayoutSchema(plan.copy, urls);
        if (compactPaths) {
          const options = layoutSchema.shape.visuals.element.options.map(option => option.shape.path ? option.extend({ path: option.shape.path.max(1400).describe('Compact SVG d, at most 1400 characters and 40 commands. Draw each segment only once; never repeat identical subpaths. Use H/V for straight segments and closed paths for filled forms.') }) : option);
          layoutSchema = layoutSchema.extend({ visuals: z.array(z.discriminatedUnion('type', options)).max(60 - plan.copy.length) });
        }
        const layout = await generateGeminiStructured(
          layoutSchema,
          CANDIDATE_INSTRUCTION + (compactPaths ? '\nNative vector geometry must be economical: at most 40 commands and 1400 characters per path. A grid needs one segment per visible line, never the same segment repeated. Use short H/V commands and simple purposeful geometry; retain the intended design and exact copy.' : ''),
          input,
          {
            apiKey: process.env.GEMINI_API_KEY,
            model,
            images,
            thinkingLevel,
            timeoutMs: 150000,
            onDiagnostics: (value) => {
              diagnostics = value;
            },
          },
          captureFailures || responseFormat ? async (url, init) => {
            if (responseFormat) {
              const body = JSON.parse(init.body);
              body.generationConfig.responseFormat = { text: { mimeType: 'APPLICATION_JSON', schema: body.generationConfig.responseJsonSchema } };
              delete body.generationConfig.responseMimeType;
              delete body.generationConfig.responseJsonSchema;
              init = { ...init, body: JSON.stringify(body) };
            }
            const response = await fetch(url, init);
            const body = await response.clone().json().catch(() => null);
            const candidate = body?.candidates?.[0];
            if (captureFailures && (!response.ok || candidate?.finishReason !== 'STOP')) {
              // Only the attempted final structured response, never thought parts.
              const output = (candidate?.content?.parts ?? []).filter(part => !part.thought).map(part => part.text ?? '').join('');
              const message = String(body?.error?.message ?? '').replaceAll(process.env.GEMINI_API_KEY, '[redacted]').replace(/AIza[\w-]+/g, '[redacted]').slice(0, 1200);
              await save(join(outputFolder, model + '-failure-output.json'), { httpStatus: response.status, finishReason: candidate?.finishReason, providerCode: body?.error?.status, providerMessage: message, attemptedFinalJson: output.slice(0, 180000) });
            }
            return response;
          } : fetch,
        );
        const assembled = assembleComposition(plan.copy, layout);
        const candidate = {
          ...document,
          background: assembled.background,
          layers: assembled.layers,
          overrides: {},
          artDirection: {
            ...document.artDirection,
            layout: assembled.approach,
          },
        };
        validateDesign(candidate, new Set(urls));
        return {
          model,
          thinkingLevel,
          diagnostics,
          elapsedMs: Math.round(performance.now() - started),
          document: candidate,
        };
      } catch (error) {
        return {
          model,
          thinkingLevel,
          diagnostics,
          elapsedMs: Math.round(performance.now() - started),
          error: error.message,
          httpStatus: error.status,
          validationIssues: error.validationIssues,
        };
      }
    }),
  );
  const valid = attempts.filter((attempt) => attempt.document);
  await save(join(outputFolder, 'comparison.json'), {
    sourceRound,
    attempts: attempts.map(({ document: _document, ...metadata }) => metadata),
  });
  if (valid.length)
    await save(join(outputFolder, 'generation.json'), {
      event: original.event,
      document: valid[0].document,
      candidates: valid.map((attempt) => attempt.document),
      reflow: true,
      message: '',
      diagnostics: {
        modelComparison: valid.map(
          ({ model, thinkingLevel, elapsedMs }, index) => ({
            index,
            model,
            thinkingLevel,
            elapsedMs,
          }),
        ),
      },
    });
  process.stdout.write(
    id +
      ': ' +
      valid.length +
      '/' + models.length + ' compositions saved; awaiting rendered comparison.\n',
  );
  if (attempts.some((attempt) => attempt.httpStatus === 429)) break;
}
