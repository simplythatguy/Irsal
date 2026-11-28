import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { generateOpenAIImage } from '../lib/openai-image.ts';
import { posterStudyBrief } from '../lib/poster-study-brief.ts';

process.loadEnvFile();
const [round, sourceRound = '66'] = process.argv.slice(2);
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
const save = (path, data) => writeFile(path, JSON.stringify(data, null, 2));
const read = (path) => readFile(path, 'utf8').then(JSON.parse);
const manifest = [];
for (const id of ['tech-buildfest', 'conference-cities', 'arabic-iftar']) {
  const folder = join(root, id);
  await mkdir(folder, { recursive: true });
  const generation = await read(
    `work/benchmark/round-${sourceRound}/${id}/generation.json`,
  );
  const request = await read(
    `work/benchmark/round-${sourceRound}/${id}/request.json`,
  );
  const copy = generation.document.layers
    .filter((l) => l.type === 'text')
    .map(({ id, role, text }) => ({ id, role, text }));
  const prompt = posterStudyBrief({ brief: request.brief, copy });
  const input = {
    id,
    sourceRound,
    brief: request.brief,
    copy,
    prompt,
    promptHash: createHash('sha256').update(prompt).digest('hex'),
  };
  manifest.push(input);
  await save(join(folder, 'request.json'), input);
  const results = await Promise.all(
    ['sunburst'].map(async (provider) => {
      const started = performance.now();
      try {
        const result = await generateOpenAIImage(prompt, {
          apiKey: process.env.OPENAI_API_KEY,
          model: `gpt-image-2.5-${provider}-2026-09-08`,
          size: '928x1152',
          quality: 'high',
        });
        const filename =
          provider + (result.mimeType === 'image/png' ? '.png' : '.jpg');
        await writeFile(
          join(folder, filename),
          Buffer.from(result.data, 'base64'),
        );
        const record = {
          provider,
          status: 'generated',
          filename,
          elapsedMs: Math.round(performance.now() - started),
          diagnostic: result.diagnostics,
          visuallyReviewed: false,
          notDeliverable: true,
        };
        await save(join(folder, provider + '-evaluation.json'), record);
        return record;
      } catch (error) {
        const record = {
          provider,
          status: 'failed',
          elapsedMs: Math.round(performance.now() - started),
          error: error.message,
        };
        await save(join(folder, provider + '-evaluation.json'), record);
        return record;
      }
    }),
  );
  console.log(
    JSON.stringify({
      id,
      results: results.map(({ provider, status, elapsedMs }) => ({
        provider,
        status,
        elapsedMs,
      })),
    }),
  );
}
await save(join(root, 'manifest.json'), {
  purpose:
    'Same copy as live round66. Direct image-model art direction, without a text-model-selected layout. Actual Irsal provider adapter.',
  cases: manifest,
});
