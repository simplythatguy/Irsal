/** Paid, isolated mask/review probe. Reads local evidence; never accesses D1/R2. */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { generateOpenAIStructured } from '../lib/openai-structured.ts';

const [phase, evidenceDirectory, candidateName = 'lama-semantic-1024.png'] = process.argv.slice(2);
if (!['regions', 'review'].includes(phase) || !evidenceDirectory)
  throw new Error('Use regions|review <evidence-directory> [candidate.png]. Regions invokes OpenAI; review invokes the configured production reviewer. Both use paid APIs.');
if (!/^[a-zA-Z0-9_-]+\.png$/.test(candidateName))
  throw new Error('Use a local PNG candidate basename.');
if (existsSync('.env')) process.loadEnvFile();
const root = resolve(evidenceDirectory);
const { cases } = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
const ids = cases.map(item => item.id);
if (new Set(ids).size !== ids.length || ids.some(id => !/^[a-z0-9-]{1,80}$/.test(id)))
  throw new Error('Use unique short lowercase case IDs.');

// Only the environment is supplied, without either persistence binding.
// Production review dispatch and its pixel-alignment check remain in use.
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers')
    return { url: 'data:text/javascript,export const env=process.env;', shortCircuit: true };
  if (specifier.startsWith('.') && context.parentURL?.startsWith('file:') && !extname(specifier)) {
    const url = new URL(specifier + '.ts', context.parentURL);
    if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
  }
  return next(specifier, context);
} });
const { reviewArtworkCleanup } = await import('../lib/design-artwork-review.ts');
const { cleanupAccepted } = await import('../lib/artwork-cleanup.ts');

const regionSchema = z.object({ regions: z.array(z.object({
  kind: z.enum(['missed-text', 'icon', 'logo', 'text-backing', 'divider']),
  x: z.number().int().min(0).max(1000),
  y: z.number().int().min(0).max(1000),
  width: z.number().int().min(1).max(1000),
  height: z.number().int().min(1).max(1000),
})).max(30) });
const instruction = 'Locate only ADDITIONAL areas to erase to turn this poster into its original artwork without ANY event lettering, logos or small functional event information marks. OCR already covers the supplied polygons. Return compact additional rectangles for missed text, small calendar/pin/people/trophy icons, tiny adjacent divider rules, complete logo badges including the backing, and close-fitting text highlight strips or registration pills including their whole backing. Include a few pixels of margin. Preserve large creative shapes, broad color fields, all photographs and subjects, and nonverbal marks intrinsic to photographed objects such as a paper wireframe. Do not mask artwork or invent rectangles around empty areas. A narrow text rectangle is insufficient when a larger logo badge or colored text pill also needs erasure. Keep every rectangle tight and within the image. Return no explanation.';

for (const id of ids) {
  const folder = resolve(root, id);
  const output = resolve(folder, phase === 'regions' ? 'regions.json' : candidateName.replace('.png', '-review.json'));
  if (existsSync(output)) throw new Error('Preserve existing evidence; use a fresh attempt directory.');
  const originalBytes = await readFile(resolve(folder, 'source.png'));
  const original = { mimeType: 'image/png', data: originalBytes.toString('base64') };
  const started = performance.now();
  let evidence;
  try {
    if (phase === 'regions') {
      const detection = JSON.parse(await readFile(resolve(folder, 'detection.json'), 'utf8'));
      const [width, height] = detection.dimensions;
      const input = {
        coordinateSystem: 'x,y,width,height all normalized 0-1000 relative to full image. x,y are top-left.',
        alreadyMaskedTextPolygons: detection.boxes.map(box => box.map(([x, y]) => [Math.round(x / width * 1000), Math.round(y / height * 1000)])),
      };
      let diagnostic;
      const result = await generateOpenAIStructured(regionSchema, instruction, input, {
        apiKey: process.env.OPENAI_API_KEY,
        model: process.env.OPENAI_REVIEW_MODEL || 'gpt-6-astra',
        reasoningEffort: 'low', maxOutputTokens: 2500, timeoutMs: 60000,
        images: [original], onDiagnostics: value => { diagnostic = value; },
      });
      if (result.regions.some(box => box.x + box.width > 1000 || box.y + box.height > 1000))
        throw new Error('The mask regions extended outside the original image.');
      evidence = { ...result, diagnostic, input, instruction, maskSource: 'Automatic vision addition to RapidOCR polygons; a separate call in this probe' };
    } else {
      const bytes = await readFile(resolve(folder, candidateName));
      const review = await reviewArtworkCleanup(original, { mimeType: 'image/png', data: bytes.toString('base64') });
      evidence = { review, modelAccepted: cleanupAccepted(review), visuallyAccepted: null, candidate: candidateName };
    }
  } catch (error) {
    evidence = { error: error.message, httpStatus: error.status, modelAccepted: false, visuallyAccepted: false };
  }
  evidence.elapsedMs = Math.round(performance.now() - started);
  await writeFile(output, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({
    id, phase, elapsedMs: evidence.elapsedMs,
    regions: evidence.regions?.length,
    modelAccepted: evidence.modelAccepted,
    error: evidence.error,
  }));
}
