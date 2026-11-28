// Paid native reconstruction experiment. Writes benchmark artifacts and local
// research assets; never writes campaigns or delivers flattened poster text.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { generateOpenAIImage } from '../lib/openai-image.ts';
import { generateGeminiStructured } from '../lib/gemini.ts';
import {
  compositionLayoutSchema,
  assembleComposition,
} from '../lib/design-composition.ts';
import { validateDesign } from '../lib/design-engine.ts';
import { CANDIDATE_INSTRUCTION } from '../lib/design-prompts.ts';

process.loadEnvFile();
const [round] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '')) throw Error('Use a fresh numbered round.');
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
const save = (path, value) => writeFile(path, JSON.stringify(value, null, 2));
const dataset = await read('docs/poster-benchmark-60.json');
async function upload(image, name) {
  const form = new FormData();
  form.set(
    'file',
    new File([Buffer.from(image.data, 'base64')], name, {
      type: image.mimeType,
    }),
  );
  const response = await fetch('http://localhost:3000/api/assets', {
    method: 'POST',
    headers: { origin: 'http://localhost:3000' },
    body: form,
  });
  if (!response.ok)
    throw Error('Research asset upload failed: ' + response.status);
  return response.json();
}
const jobs = [
  {
    id: 'tech-buildfest',
    study: 'work/benchmark/round-59/tech-buildfest/flare.jpg',
    direction:
      'Preserve the selected study’s confident orange field, single sculpted ribbon, optical alignment and open space. Keep YC BuildFest the first read: choose intelligent phrase breaks so 2026 does not dominate the invitation. Supporting copy must be dark ink on uninterrupted orange, with real separation between date, venue and registration. Keep all letters clear of the cream ribbon. Retain the exact approved words, not the study’s raster type. No extra geometry or UI buttons.',
    extract:
      'Remove ALL lettering, words, numbers and their remnants from this poster, keeping only its single elegant sculpted white/cream ribbon on the vivid orange field. Preserve the exact ribbon’s smooth sweeping flow, position, material, lighting, subtle texture and negative space. Restore perfectly clean orange wherever text was removed. No alternative symbols, new objects, shadows of lettering or mockup. This is a standalone artwork asset; every word will be added as editable native text.',
  },
  {
    id: 'conference-cities',
    asset: 'work/benchmark/round-57/conference-cities/flare.jpg',
    direction:
      'A contemporary civic design conference about streets for people. Use the supplied detailed photograph of a planted, active plaza as a purposeful large crop, preserving crossing lines and believable human scale. Create a considered relationship between its diagonal geometry and the native title. A confident deep green or saturated cobalt field with white type can provide quiet contrast; choose a coherent image/field rhythm, not a cream title/photo/footer stack. Reserve comfortably readable groups for the actual logistics. No invented maps, building primitives, leaf symbols or extra ornament.',
  },
  {
    id: 'arabic-iftar',
    asset: 'work/benchmark/round-57/arabic-iftar/sunburst.jpg',
    direction:
      'A contemporary Arabic editorial invitation around a real communal dinner table. Use the rich plum-linen food photograph with a deliberate crop; let the large naturally joined Arabic phrase and table create one balanced composition. Choose Rakkas or Aref Ruqaa for the expressive title and Plex Arabic or Noto Sans Arabic for comfortable practical details. A rich aubergine field with pale type can provide quiet space; retain an intimate warm photographic character without cream framing. Group the exact facts and leave breathing room. No lanterns, crescents, ornamental icons, diagrams or primitive vector table.',
  },
];
for (const job of jobs) {
  const folder = join(root, job.id);
  await mkdir(folder, { recursive: true });
  const entry = dataset.cases.find((c) => c.id === job.id);
  const source = await read(
    'work/benchmark/round-30/' + job.id + '/result.json',
  );
  const copy = (
    await read('work/benchmark/round-59/' + job.id + '/request.json')
  ).copy;
  const study = job.study
    ? {
        mimeType: 'image/jpeg',
        data: (await readFile(job.study)).toString('base64'),
      }
    : undefined;
  let image;
  if (job.extract) {
    const started = performance.now();
    image = await generateOpenAIImage(job.extract, {
      apiKey: process.env.OPENAI_API_KEY,
      model: 'gpt-image-2.5-sunburst-2026-09-08',
      quality: 'high',
      size: '1856x2304',
      reference: study,
    });
    await writeFile(
      join(folder, 'standalone.jpg'),
      Buffer.from(image.data, 'base64'),
    );
    await save(join(folder, 'artwork-evaluation.json'), {
      elapsedMs: Math.round(performance.now() - started),
      diagnostics: image.diagnostics,
      visuallyReviewed: false,
    });
  } else
    image = {
      mimeType: 'image/jpeg',
      data: (await readFile(job.asset)).toString('base64'),
    };
  const asset = await upload(image, job.id + '-standalone.jpg');
  const reference = study
    ? await upload(study, job.id + '-internal-study.jpg')
    : undefined;
  const direction = {
    ...source.document.artDirection,
    name: 'Native reconstruction — ' + job.id,
    concept: job.direction,
    layout: job.direction,
    artworkMode: 'generate',
    artworkUrl: asset.url,
    artworkPrompt: job.extract ?? job.direction,
    artworkRatio: job.extract ? '4:5' : '1:1',
    referenceUrl: reference?.url,
  };
  const assets = [{ url: asset.url, name: job.id + ' standalone artwork' }];
  await save(join(folder, 'request.json'), {
    id: job.id,
    sourceRound: 30,
    brief: entry.brief,
    promptHash: entry.sha256,
    copy,
    direction,
    sourceAsset: job.asset,
    sourceStudy: job.study,
    assets,
    mode: 'Native text and separate artwork. Same approved copy; matched Flash LOW versus Pro LOW composition.',
  });
  const attempts = await Promise.all(
    ['gemini-3.8-flash', 'gemini-3.1-pro-preview'].map(async (model) => {
      const started = performance.now();
      let diagnostic;
      try {
        const layout = await generateGeminiStructured(
          compositionLayoutSchema(copy, [asset.url]),
          CANDIDATE_INSTRUCTION,
          {
            brief: entry.brief,
            plan: { event: source.event, artDirection: direction, copy },
            assets,
            visualReference: study
              ? {
                  imageIndex: 0,
                  role: 'Internal study only; never an allowed image layer',
                }
              : undefined,
            variant: job.direction,
          },
          {
            apiKey: process.env.GEMINI_API_KEY,
            model,
            thinkingLevel: 'low',
            guardRepeatedOutput: true,
            images: study ? [study, image] : [image],
            timeoutMs: 150000,
            onDiagnostics: (d) => {
              diagnostic = d;
            },
          },
        );
        const built = assembleComposition(copy, layout);
        const document = {
          version: 1,
          background: built.background,
          layers: built.layers,
          overrides: {},
          artDirection: { ...direction, layout: built.approach },
        };
        validateDesign(document, new Set([asset.url]));
        return {
          model,
          status: 'composed',
          elapsedMs: Math.round(performance.now() - started),
          diagnostic,
          document,
        };
      } catch (error) {
        return {
          model,
          status: 'failed',
          elapsedMs: Math.round(performance.now() - started),
          error: error.message,
          diagnostic,
        };
      }
    }),
  );
  await save(join(folder, 'comparison.json'), {
    id: job.id,
    attempts: attempts.map(({ document: _document, ...rest }) => rest),
  });
  const valid = attempts.filter((x) => x.document);
  if (valid.length)
    await save(join(folder, 'generation.json'), {
      event: source.event,
      document: valid[0].document,
      candidates: valid.map((x) => x.document),
      reflow: true,
      diagnostics: {
        modelComparison: valid.map(({ model, elapsedMs }, index) => ({
          index,
          model,
          elapsedMs,
        })),
      },
    });
  console.log(job.id + ': ' + valid.length + ' native candidates saved.');
}
