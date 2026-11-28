// Explicit paid experiment on internal visual studies, with saved copy only.
// No user campaigns, application model settings or final artwork are changed.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { generateGeminiImage } from '../lib/gemini.ts';
import { designReferencePrompt } from '../lib/design-reference.ts';
import { FONT_CATALOG } from '../lib/fonts.ts';

const [round, ...sources] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !sources.length || sources.some(source => !/^\d+:[a-z0-9-]+$/.test(source))) throw Error('Use NEW_ROUND followed by SOURCE_ROUND:CASE_ID.');
process.loadEnvFile();
if (!process.env.GEMINI_API_KEY) throw Error('Gemini is not configured.');
const root = resolve('work/benchmark');
const dest = join(root, 'round-' + round);
if (await access(dest).then(() => true, () => false)) throw Error('Choose a new round.');
await mkdir(dest, { recursive: true });
const dataset = JSON.parse(await readFile('docs/poster-benchmark-60.json', 'utf8'));
for (const source of sources) {
  const [sourceRound, id] = source.split(':');
  const entry = dataset.cases.find(c => c.id === id);
  if (!entry) throw Error('Unknown brief.');
  const folder = join(root, 'round-' + sourceRound, id);
  const result = JSON.parse(await readFile(join(folder, 'generation.json'), 'utf8'));
  const plan = { communication: { event: result.event, context: entry.brief }, artDirection: result.document.artDirection, copy: result.document.layers.filter(l => l.type === 'text').map(({ id, role, text }) => ({ id, role, text })) };
  const compact = `Create a finished, exceptional 4:5 social event announcement. This is a serious graphic design commission: an original concept, beautifully considered typography, a memorable overall silhouette, coherent color and a purposeful relationship between the image and words. Make the invitation understandable immediately. Choose the medium and composition freely to serve this event. Every line must sit on a quiet, strongly contrasting field and remain comfortable to read on a phone.
Use only the poster copy below. Preserve facts and do not invent logos, sponsors or people. This will be rebuilt as editable graphic design, so use straight real typography with considered line breaks, simple vector geometry and separate photographic or illustrated artwork. Do not create words out of objects, warp letters or make a mockup. Work with these real font families: ${Object.values(FONT_CATALOG).map(f => f.label).join(', ')}. Arabic must be connected, with a confident display voice and a quieter detail face.
Event context (not additional poster copy): ${entry.brief}
Exact poster copy: ${JSON.stringify(plan.copy.map(c => c.text))}`;
  const output = join(dest, id);
  await mkdir(output, { recursive: true });
  const prompts = [designReferencePrompt(plan), compact];
  await writeFile(join(output, 'request.json'), JSON.stringify({ sourceRound, id, promptHash: entry.sha256, prompts }, null, 2));
  const attempts = await Promise.all(prompts.map(async (prompt, index) => {
    const start = performance.now();
    try {
      const image = await generateGeminiImage(prompt, { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_IMAGE_MODEL ?? 'gemini-3-pro-image', aspectRatio: '4:5', imageSize: '1K' });
      await writeFile(join(output, 'study-' + index + (image.mimeType === 'image/jpeg' ? '.jpg' : '.png')), Buffer.from(image.data, 'base64'));
      return { index, elapsedMs: Math.round(performance.now() - start), status: 'generated', prompt: index === 0 ? 'current long instruction' : 'compact commission without preselected direction' };
    } catch (error) { return { index, elapsedMs: Math.round(performance.now() - start), status: 'failed', error: error.message, httpStatus: error.status }; }
  }));
  await writeFile(join(output, 'evaluation.json'), JSON.stringify({ id, kind: 'internal-study comparison only', attempts }, null, 2));
  process.stdout.write(id + ': study comparison saved.\n');
  if (attempts.some(a => a.httpStatus === 429)) break;
}
