// Paid internal-study experiment, isolated from application model configuration.
// Reference artwork stays in research artifacts and is never a poster asset.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { generateGeminiImage } from '../lib/gemini.ts';
import { FONT_CATALOG } from '../lib/fonts.ts';

const [round, ...sources] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !sources.length || sources.some(value => !/^\d+:[a-z0-9-]+$/.test(value))) throw Error('Use NEW_ROUND SOURCE_ROUND:CASE_ID ...');
process.loadEnvFile();
const root = resolve('work/benchmark');
const destination = join(root, 'round-' + round);
if (await access(destination).then(() => true, () => false)) throw Error('Use a fresh round.');
await mkdir(destination, { recursive: true });
const read = path => readFile(path, 'utf8').then(JSON.parse);
const save = (path, value) => writeFile(path, JSON.stringify(value, null, 2));
const dataset = await read('docs/poster-benchmark-60.json');
const references = [
  { path: 'work/design-research/references/notion-15.png', mimeType: 'image/png', source: 'https://order.design/project/make-with-notion', lesson: 'A practical invitation grouped apart from a confident, expressive title; spacious rhythm.' },
  { path: 'work/design-research/references/ldf-1.webp', mimeType: 'image/webp', source: 'https://londondesignfestival.com/stories/framing-ldf-by-pentagram', lesson: 'Typographic scale and one coherent graphic idea carried across different compositions.' },
  { path: 'work/design-research/references/microsoft.png', mimeType: 'image/png', source: 'Existing Microsoft campaign research reference', lesson: 'Human warmth, considered photographic framing and quiet places for concise words.' },
];
const images = await Promise.all(references.map(async reference => ({ mimeType: reference.mimeType, data: (await readFile(reference.path)).toString('base64') })));
for (const source of sources) {
  const [sourceRound, id] = source.split(':');
  const entry = dataset.cases.find(c => c.id === id);
  if (!entry) throw Error('Unknown benchmark brief.');
  const original = await read(join(root, 'round-' + sourceRound, id, 'generation.json'));
  const copy = original.document.layers.filter(layer => layer.type === 'text').map(({ id, text }) => ({ id, text }));
  const prompt = `Create ONE exceptional finished 4:5 event announcement. The result is the flat poster itself, never a mockup, screen, wall, photograph of a poster, moodboard or set of options.
Treat this as a real graphic-design commission. Choose the visual idea and medium freely from the invitation. Decide what a stranger sees first, how the title's shape engages the eye and how the practical information is grouped. Create one coherent composition with optical alignment, expressive native typography, deliberate contrast, specific imagery where useful, and confident negative space. A compelling visual relationship matters more than accumulating decoration.
If reference images are attached, they show the level of craft and the range possible. Learn from their hierarchy, optical spacing, image/type relationship and confident scale; invent a fresh answer for THIS event. Do not copy their layouts, logos, words, letter replacements, framing motif, palette or identifiable graphic devices. Their photographs/people are not event assets. Do not imitate a branded advertisement. The output must contain only the exact event copy below, with no extra facts, labels or logos.
The complete headline and all information will be rebuilt with real editable text. Use straight, reproducible fonts with purposeful phrase breaks; no warped/cut-out letters, word shapes made of objects, curved baseline text or incomplete lettering. Every detail must read comfortably at 360px wide and sit on a quiet contrasting field. Use expressive sizes but do not turn practical details into microtype. No fake interface buttons. Arabic must stay connected and use native Arabic families.
Native fonts available: ${Object.values(FONT_CATALOG).map(font => font.label).join(', ')}.
Event context, not additional poster copy: ${entry.brief}
Exact poster copy: ${JSON.stringify(copy)}
Do not be constrained by any previous poster for this event. Deliver a strong fresh visual concept.`;
  const folder = join(destination, id); await mkdir(folder, { recursive: true });
  await save(join(folder, 'request.json'), { id, sourceRound, brief: entry.brief, promptHash: entry.sha256, prompt, references });
  const attempts = [];
  for (const index of [0, 1]) {
    const started = performance.now(); let diagnostics;
    try {
      const generated = await generateGeminiImage(prompt, { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_IMAGE_MODEL ?? 'gemini-3-pro-image', imageSize: '1K', aspectRatio: '4:5', images: index ? images : [], onDiagnostics: value => { diagnostics = value; } });
      await writeFile(join(folder, `study-${index}.${generated.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`), Buffer.from(generated.data, 'base64'));
      attempts.push({ index, referenceImages: index ? references.length : 0, status: 'generated', elapsedMs: Math.round(performance.now() - started), diagnostics });
    } catch (error) { attempts.push({ index, status: 'failed', error: error.message, httpStatus: error.status, elapsedMs: Math.round(performance.now() - started), diagnostics }); }
    await save(join(folder, 'evaluation.json'), { id, mode: 'Internal-study experiment only; no native reconstruction yet', attempts });
    if (attempts.at(-1).httpStatus === 429) process.exit(1);
  }
  process.stdout.write(id + ': two reference conditions tested.\n');
}
