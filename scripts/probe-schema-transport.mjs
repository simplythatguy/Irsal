import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { z } from 'zod';
import { generateGeminiStructured } from '../lib/gemini.ts';
import { editSchema, applyEdit } from '../lib/design-engine.ts';
import { EDIT_INSTRUCTION } from '../lib/design-prompts.ts';
import { sampleCampaign } from '../lib/document.ts';

const [round] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '')) throw Error('Use a fresh round');
process.loadEnvFile();
const root = resolve('work/benchmark'); const folder = join(root, 'round-' + round, 'cafe-latte');
if (await access(join(root, 'round-' + round)).then(() => true, () => false)) throw Error('Use a fresh round');
await mkdir(folder, { recursive: true });
const source = JSON.parse(await readFile(join(root, 'round-39/cafe-latte/generation.json'), 'utf8'));
const current = { ...sampleCampaign(), event: source.event, document: source.document };
const image = { mimeType: 'image/jpeg', data: (await readFile(join(root, 'round-39/cafe-latte/candidate-0.jpg'))).toString('base64') };
const brief = 'Change every supporting text layer to Instrument Sans (font=instrument-sans), normal tracking, textTransform=none, and natural sentence case with original proper names. Keep the complete bold title and all existing words/facts. Move the three decorative ribbons right enough that every title letter and every fact is on dark quiet background, and enlarge/widen frames where needed. Do not generate images, remove facts, add layers or change the core concept. Make the actual requested patches, not just a descriptive message.';
const input = { brief, current, assets: [], currentPreview: { format: 'portrait', imageIndex: 0, role: 'Actual current poster' } };
const ids = current.document.layers.map(l => l.id);
const patch = editSchema.shape.changes.element.shape.patch;
const keyed = z.object({ event: editSchema.shape.event, patches: z.object(Object.fromEntries(ids.map(id => [id, patch.nullable()]))).strict(), message: z.string() });
const attempts = [];
for (const variant of ['array-legacy', 'first-response-format', 'second-response-format']) {
  const usesKeys = variant.startsWith('keyed-');
  const schema = usesKeys ? keyed : editSchema;
  const started = performance.now(); let diagnostics;
  try {
    const raw = await generateGeminiStructured(schema, EDIT_INSTRUCTION + (usesKeys ? '\nReturn patches keyed by the exact existing layer ID. Every ID appears once, with null for unchanged layers; no changes array, additions or deletions.' : ''), input, { apiKey: process.env.GEMINI_API_KEY, model: 'gemini-3.8-flash', thinkingLevel: 'low', images: [image], onDiagnostics: d => { diagnostics = d; } }, async (url, init) => {
      const body = JSON.parse(init.body);
      if (variant.endsWith('response-format')) {
        body.generationConfig.responseFormat = { text: { mimeType: 'APPLICATION_JSON', schema: body.generationConfig.responseJsonSchema } };
        delete body.generationConfig.responseMimeType; delete body.generationConfig.responseJsonSchema;
      }
      const response = await fetch(url, { ...init, body: JSON.stringify(body) });
      if (!response.ok) {
        const error = await response.clone().json().catch(() => null);
        const message = String(error?.error?.message ?? '').replaceAll(process.env.GEMINI_API_KEY, '[redacted]').slice(0, 1800);
        await writeFile(join(folder, variant + '-provider-error.json'), JSON.stringify({ status: response.status, message }, null, 2));
      }
      return response;
    });
    const edit = usesKeys ? { event: raw.event, message: raw.message, changes: Object.entries(raw.patches).filter(([,p]) => p !== null).map(([id,patch]) => ({id,patch})) } : raw;
    await writeFile(join(folder, variant + '-edit.json'), JSON.stringify(edit, null, 2));
    const updated = applyEdit(current.document, edit);
    attempts.push({ variant, elapsedMs: Math.round(performance.now() - started), diagnostics, count: edit.changes.length, uniqueIds: new Set(edit.changes.map(c => c.id)).size, document: updated.document });
  } catch (error) { attempts.push({ variant, elapsedMs: Math.round(performance.now() - started), diagnostics, error: error.message, status: error.status }); }
  await writeFile(join(folder, 'comparison.json'), JSON.stringify({ attempts: attempts.map(({document: _document,...rest}) => rest) }, null, 2));
  process.stdout.write(variant + ': ' + (attempts.at(-1).error ?? attempts.at(-1).uniqueIds + ' unique edited IDs') + '\n');
}
const valid = attempts.filter(a => a.document);
await writeFile(join(folder, 'generation.json'), JSON.stringify({ event: source.event, document: valid[0]?.document, candidates: valid.map(a => a.document), diagnostics: { modelComparison: valid.map(({variant,elapsedMs},index) => ({index,model:'gemini-3.8-flash',variant,elapsedMs})) } }, null, 2));
