import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { generateGeminiStructured, generateGeminiImage } from '../lib/gemini.ts';
import { compositionLayoutSchema, assembleComposition } from '../lib/design-composition.ts';
import { validateDesign } from '../lib/design-engine.ts';
import { CANDIDATE_INSTRUCTION } from '../lib/design-prompts.ts';
import { SUPPORTING_FONT_IDS, SUPPORTING_TYPE_GUIDANCE } from '../lib/supporting-typography.ts';

const [round, ...ids] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !ids.length || ids.some(id => !['tech-buildfest','cafe-latte','arabic-iftar'].includes(id))) throw Error('Use NEW_ROUND CASE_ID ...');
process.loadEnvFile();
const root = resolve('work/benchmark'); const destination = join(root, 'round-' + round);
if (await access(destination).then(() => true, () => false)) throw Error('Use a fresh round.');
await mkdir(destination, { recursive: true });
const read = path => readFile(path, 'utf8').then(JSON.parse);
const save = (path, data) => writeFile(path, JSON.stringify(data, null, 2));
const dataset = await read('docs/poster-benchmark-60.json');
const upload = async (bytes, mimeType, name) => {
  const body = new FormData(); body.set('file', new File([bytes], name, { type: mimeType }));
  const response = await fetch('http://localhost:3000/api/assets', { method: 'POST', headers: { origin: 'http://localhost:3000' }, body });
  if (!response.ok) throw Error('Local research asset upload failed: ' + response.status);
  return response.json();
};
const artInstructions = {
  'cafe-latte': 'Keep the exact rich, tactile macro heart-shaped milk fold and dark espresso from the attached study. The curved dark coffee field occupies the upper and left areas and flows down the left edge. The right/lower region is a perfectly quiet warm ivory field. This is a close macro of fluid, no cup rim or hands. Remove ALL text completely and rebuild the empty ivory background with no letters or shadows of letters. Preserve the beautiful heart, detailed crema texture, photographic character and natural curved boundary. Do not create a whole poster. Standalone full-size source artwork only.',
  'arabic-iftar': 'Keep the exact overhead photographic table setting from the attached study: rich plum/aubergine linen round table, cream ceramic plates, a small bowl of real dates and a folded terracotta napkin. The table curves in from the right, leaving broad uninterrupted deep-plum negative space on the left. Keep the tangible textile, ceramic and date detail and warm natural side light. Remove ALL Arabic/Latin lettering and numbers completely; the left field is plain deep plum. No abstract vector table, icons, crescent, mosque, lantern or ornamental pseudo-calligraphy. No words anywhere. Standalone photographic asset only.',
};
for (const id of ids) {
  const entry = dataset.cases.find(c => c.id === id);
  const folder = join(destination, id); await mkdir(folder, { recursive: true });
  const original = await read(join(root, 'round-16', id, 'generation.json'));
  const commission = await read(join(root, 'round-35', id, 'request-0.json'));
  const bytes = await readFile(join(root, 'round-35', id, 'study-0.jpg'));
  const reference = { mimeType: 'image/jpeg', data: bytes.toString('base64') };
  const referenceAsset = await upload(bytes, reference.mimeType, id + '-internal-study.jpg');
  const timings = {}; const images = []; const assets = [];
  const artworkChecks = [];
  if (artInstructions[id]) {
    const start = performance.now(); let picture;
    for (let attempt = 0; attempt < 2; attempt++) {
      picture = await generateGeminiImage(artInstructions[id] + (attempt ? '\nThe previous attempt retained lettering. Remove every trace of text and restore clean background.' : ''), { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_IMAGE_MODEL ?? 'gemini-3-pro-image', images: [reference], aspectRatio: '4:5', imageSize: '2K' });
      await writeFile(join(folder, `art-${attempt}.${picture.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`), Buffer.from(picture.data, 'base64'));
      const check = await generateGeminiStructured(z.object({ hasLettering: z.boolean(), evidence: z.string() }), 'Inspect this standalone artwork. Is there visible writing, lettering, numbers, typographic silhouettes or remnants? Plain plates, textures and abstract non-letter forms are allowed. Report actual visible evidence only.', {}, { apiKey: process.env.GEMINI_API_KEY, model: 'gemini-3.8-flash', thinkingLevel: 'low', images: [picture], maxOutputTokens: 1000 });
      artworkChecks.push(check);
      if (!check.hasLettering) break;
      if (attempt) throw Error('Artwork still contains lettering.');
    }
    const art = await upload(Buffer.from(picture.data, 'base64'), picture.mimeType, id + '-standalone-art.jpg');
    images.push(picture); assets.push({ url: art.url, name: id + ' standalone artwork' });
    timings.artwork_ms = Math.round(performance.now() - start);
  }
  const direction = {
    ...original.document.artDirection,
    name: id === 'cafe-latte' ? 'The curve of the pour' : id === 'arabic-iftar' ? 'A place at the table' : 'A decisive invitation',
    concept: commission.prompt.split('Art direction: ')[1].split('\nUse only')[0].slice(0, 1500),
    artworkMode: assets.length ? 'generate' : 'none',
    artworkUrl: assets[0]?.url ?? '',
    referenceUrl: referenceAsset.url,
    artworkRatio: '4:5',
    artworkPrompt: artInstructions[id] ?? '',
  };
  const sourceCopy = original.document.layers.filter(l => l.type === 'text').map(({id,role,text}) => ({id,role,text}));
  await save(join(folder, 'request.json'), { id, sourceRound: 35, study: 0, originalBrief: entry.brief, promptHash: entry.sha256, sourceCopy, direction, assets, mode: 'Agent-directed reference reconstruction; short-description versus no-description; same artwork and facts' });
  const attempts = [];
  for (const variant of ['short', 'none']) {
    const copy = sourceCopy.filter(item => variant !== 'none' || !['subtitle','description'].includes(item.id));
    let schema = compositionLayoutSchema(copy, assets.map(a => a.url));
    schema = schema.extend({ typography: z.object(Object.fromEntries(copy.map(item => [item.id, item.role === 'title' ? schema.shape.typography.shape[item.id] : schema.shape.typography.shape[item.id].extend({ font: z.enum(SUPPORTING_FONT_IDS), textTransform: z.literal('none').optional(), tracking: z.number().min(-0.25).max(0.4).optional() })]))) });
    const start = performance.now(); let diagnostics;
    try {
      const composition = await generateGeminiStructured(schema, CANDIDATE_INSTRUCTION + '\n' + SUPPORTING_TYPE_GUIDANCE + '\nUse the supplied study as the visual foundation; correct its mistakes and restore exact native wording. The factual groups need comfortable room, not microtype. No faux terminal typography. For the Arabic title choose Aref Ruqaa or Rakkas with natural joining and careful measured spacing. For the latte title choose a strong editorial serif with deliberate phrase breaks; ensure every word stays on the quiet ivory field. Use a generous text field and reframe the photograph around it. No writing may disappear against matching background. For vector-only work, concise meaningful geometry only; do not trace letters as paths.', { brief: entry.brief, plan: { event: original.event, artDirection: direction, copy }, assets, visualReference: { imageIndex: 0, role: 'Internal study only, forbidden as a layer asset' }, variant: variant === 'none' ? 'No descriptive subtitle or paragraph: express the invitation through title, artwork and essential facts. Do not invent substitute prose.' : 'Retain only the supplied brief category/description line; do not elaborate it into a paragraph.' }, { apiKey: process.env.GEMINI_API_KEY, model: 'gemini-3.8-flash', thinkingLevel: 'low', images: [reference, ...images], onDiagnostics: d => { diagnostics = d; } });
      const assembled = assembleComposition(copy, composition);
      const document = { version: 1, background: assembled.background, layers: assembled.layers, overrides: {}, artDirection: { ...direction, layout: assembled.approach } };
      validateDesign(document, new Set(assets.map(a => a.url)));
      attempts.push({ variant, status: 'composed', elapsedMs: Math.round(performance.now() - start), diagnostics, document });
    } catch (error) { attempts.push({ variant, status: 'failed', elapsedMs: Math.round(performance.now() - start), diagnostics, error: error.message }); }
    await save(join(folder, 'comparison.json'), { id, timings, artworkChecks, attempts: attempts.map(({document: _document,...rest}) => rest) });
  }
  const valid = attempts.filter(a => a.document);
  if (valid.length) await save(join(folder, 'generation.json'), { event: original.event, document: valid[0].document, candidates: valid.map(a => a.document), reflow: true, diagnostics: { modelComparison: valid.map(({variant,elapsedMs},index) => ({index,model:'gemini-3.8-flash',variant,elapsedMs})) } });
  process.stdout.write(id + ': ' + valid.length + ' native variants composed for rendering.\n');
}
