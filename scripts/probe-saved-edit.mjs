import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { generateGeminiStructured } from '../lib/gemini.ts';
import { editSchema, applyEdit } from '../lib/design-engine.ts';
import { EDIT_INSTRUCTION } from '../lib/design-prompts.ts';
import { sampleCampaign } from '../lib/document.ts';

const [round, sourceRound, id] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !/^\d+$/.test(sourceRound ?? '') || !/^[a-z0-9-]+$/.test(id ?? '')) throw Error('Use NEW_ROUND SOURCE_ROUND CASE_ID');
process.loadEnvFile();
const root = resolve('work/benchmark'); const folder = join(root, 'round-' + round, id);
if (await access(join(root, 'round-' + round)).then(() => true, () => false)) throw Error('Use a fresh round');
await mkdir(folder, { recursive: true });
const source = JSON.parse(await readFile(join(root, 'round-' + sourceRound, id, 'generation.json'), 'utf8'));
const current = { ...sampleCampaign(), event: source.event, document: source.document };
const imagePath = join(root, 'round-' + sourceRound, id, 'candidate-0.jpg');
const image = { mimeType: 'image/jpeg', data: (await readFile(imagePath)).toString('base64') };
const brief = 'Change every supporting text layer to Instrument Sans (font=instrument-sans), normal tracking, textTransform=none, and natural sentence case with original proper names. Keep the complete bold title and all existing words/facts. Move the three decorative ribbons right enough that every title letter and every fact is on dark quiet background, and enlarge/widen frames where needed. Do not generate images, remove facts, add layers or change the core concept. Make the actual requested patches, not just a descriptive message.';
const attempts = [];
for (const model of ['gemini-3.1-pro-preview', 'gemini-3.8-flash']) {
  const started = performance.now(); let diagnostics;
  try {
    const edit = await generateGeminiStructured(editSchema, EDIT_INSTRUCTION, { brief, current, assets: [], currentPreview: { format: 'portrait', imageIndex: 0, role: 'Actual current poster' } }, { apiKey: process.env.GEMINI_API_KEY, model, thinkingLevel: 'low', images: [image], onDiagnostics: value => { diagnostics = value; } });
    const updated = applyEdit(current.document, edit);
    await writeFile(join(folder, model + '-edit.json'), JSON.stringify(edit, null, 2));
    attempts.push({ model, elapsedMs: Math.round(performance.now() - started), diagnostics, changed: JSON.stringify(updated.document) !== JSON.stringify(current.document), document: updated.document, message: edit.message });
  } catch (error) { attempts.push({ model, elapsedMs: Math.round(performance.now() - started), diagnostics, error: error.message }); }
  await writeFile(join(folder, 'comparison.json'), JSON.stringify({ attempts: attempts.map(({ document: _document, ...rest }) => rest) }, null, 2));
}
const valid = attempts.filter(a => a.document);
await writeFile(join(folder, 'generation.json'), JSON.stringify({ event: source.event, document: valid[0]?.document, candidates: valid.map(a => a.document), diagnostics: { modelComparison: valid.map(({model,elapsedMs},index) => ({index,model,elapsedMs})) } }, null, 2));
process.stdout.write(id + ': edits saved for actual rendering.\n');
