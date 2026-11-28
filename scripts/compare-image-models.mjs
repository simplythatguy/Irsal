import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { generateGeminiImage } from '../lib/gemini.ts';

const [round, model, ...sources] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !/^gemini-[a-z0-9.-]+$/.test(model ?? '') || !sources.length || sources.some(s => !/^\d+:[a-z0-9-]+$/.test(s))) throw Error('Use NEW_ROUND MODEL SOURCE_ROUND:CASE_ID ...');
process.loadEnvFile();
const root = resolve('work/benchmark');
const destination = join(root, 'round-' + round);
if (await access(destination).then(() => true, () => false)) throw Error('Use a fresh round.');
await mkdir(destination, { recursive: true });
for (const source of sources) {
  const [sourceRound, id] = source.split(':');
  const original = JSON.parse(await readFile(join(root, 'round-' + sourceRound, id, 'request.json'), 'utf8'));
  if (!original.prompt) throw Error('Source must have the exact image prompt recorded.');
  const folder = join(destination, id); await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'request.json'), JSON.stringify({ ...original, sourceRound, model, referenceImages: 0, mode: 'Identical prompt/resolution/no-reference image-model comparison; original study-0 is the Pro baseline' }, null, 2));
  const started = performance.now(); let diagnostics;
  let evaluation;
  try {
    const generated = await generateGeminiImage(original.prompt, { apiKey: process.env.GEMINI_API_KEY, model, aspectRatio: '4:5', imageSize: '1K', onDiagnostics: value => { diagnostics = value; } });
    await writeFile(join(folder, `study-0.${generated.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`), Buffer.from(generated.data, 'base64'));
    evaluation = { id, model, sourceRound, status: 'generated', elapsedMs: Math.round(performance.now() - started), diagnostics };
  } catch (error) {
    evaluation = { id, model, sourceRound, status: 'failed', httpStatus: error.status, error: error.message, elapsedMs: Math.round(performance.now() - started), diagnostics };
  }
  await writeFile(join(folder, 'evaluation.json'), JSON.stringify(evaluation, null, 2));
  process.stdout.write(id + ': ' + evaluation.status + ' in ' + evaluation.elapsedMs + 'ms\n');
  if (evaluation.httpStatus === 429) break;
}
