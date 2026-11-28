import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { generateGeminiImage } from '../lib/gemini.ts';

// Isolated art-direction probes. These do not change the fixed briefs, the app,
// or its native output. Each study still requires reconstruction and review.
const [round] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '')) throw Error('Use a fresh round number.');
process.loadEnvFile();
const root = resolve('work/benchmark'); const destination = join(root, 'round-' + round);
if (await access(destination).then(() => true, () => false)) throw Error('Use a fresh round.');
await mkdir(destination, { recursive: true });
const commissions = {
  'tech-buildfest': [
    `An audacious typographic festival broadside in saturated vermilion, warm white and near-black. The event name is the hero, set in very large tightly spaced grotesk type, with a deliberate asymmetrical relationship to one enormous simple black pointer/cursor silhouette entering from the lower right. The pointer is a graphic gesture pointing towards the invitation, not a button, screenshot, interface or pattern. Use type at dramatically different scales, small-but-readable factual clusters aligned with the large name, and decisive empty areas. This should look like a contemporary independent technology festival identity commissioned from a leading graphic studio. Absolutely flat color and crisp native typography. No gradients, circuits, wireframe grids, glow, 3D objects, construction, arrows scattered everywhere, isolated text cards, stock icons or centered stack. Draw only one pointer and design the entire composition around its diagonal tension. Every word must remain fully readable.`,
    `An editorial technology-festival announcement whose material is the first rough idea: a close, art-directed still life of a few large blank tangerine paper sheets, one folded and one held together by a plain black binder clip, on a beautifully lit warm-white table. Shoot from directly above with decisive shadows and tactile matte paper. No written marks on paper. The paper arrangement forms a bold off-center orange field occupying the lower/right half, not a centered pile. Native black grotesk event-name typography has commanding scale in the upper/left negative space, and small practical groups fit cleanly around the paper field. Creative energy from physical making, photographed with the clarity and confidence of a design-studio identity. No circuit boards, devices, dashboards, grids, neon, floating 3D primitives or more props. Avoid the routine title/photo/footer sandwich; align type and the paper's edges into a unified composition.`,
  ],
  'cafe-latte': [
    `A bold, tactile cafe competition poster in deep espresso, milky ivory and burnt orange. The central visual is an extreme macro of a single beautifully controlled milk pour creating a heart-shaped pale fold inside dark espresso, photographed overhead. Crop close enough that it reads as rich fluid material, with no cup rim, hands or tabletop. Set the whole title in a confident dark brown editorial serif on a large uninterrupted ivory area; integrate that area with the curved edge of the coffee rather than placing type over foam. Practical details are short, orderly groups with comfortable spacing on calm ivory. Let the material fill the opposite part of the sheet dramatically. A contemporary food-art magazine's restrained confidence; no cute script, ornaments, clip art, coffee beans, boxes or generic cup-centered flyer. Type and the boundary of the pour should feel composed together.`,
    `An expressive two-ink contemporary cafe competition identity. Warm pale-pink field, deep oxblood typography and a single oversized hand-drawn cream milk-pitcher silhouette spilling a broad fluid shape diagonally into the negative space. The pitcher illustration is spare and graphic, like a skilled editorial illustrator's woodcut, not clip art or a mascot. Native heavy grotesk title arranged in two or three purposeful lines with excellent optical spacing, integrated with the curve of the pour. Supporting facts are quieter oxblood groups on pink; the graphic must not run behind any words. Use dramatic scale and asymmetric rhythm, no drop shadows, no gradients, no decorative frame, no coffee-bean border, no centered heading/photo/list.`,
  ],
  'arabic-iftar': [
    `An inviting, contemporary Arabic community-table announcement. The visual idea is an intimate overhead close-up of a round table dressed in aubergine linen, with warm matte cream plates, a small bowl of dates and one folded terracotta napkin; the round table is dramatically cropped off the right edge, with most of the setting out of view. Deep plum negative space on the left connects naturally to the linen. Native Arabic Aref Ruqaa title in generous warm-cream letterforms, bold and beautifully joined, with IBM Plex Sans Arabic facts in three clear groups. All type is optically right-aligned within its own generous quiet field. The headline and curve of the table should relate through deliberate spacing and scale. Warm side light reveals real textile and ceramic detail. Contemporary editorial hospitality, not a generic Ramadan flyer: no crescent, mosque, lantern, arch, ornamental gold border or generated calligraphic decoration.`,
    `A visually confident native Arabic typographic poster about sharing one table. Warm burnt-orange background and deep aubergine type; use an oversized Rakkas Arabic headline as the principal shape. One long simple cream ribbon-like line evokes a communal table and links two opposing edges of the composition without crossing text. The line should be one distinctive curved geometric gesture, native-vector simple, not a pattern. Facts set in calm cream IBM Plex Sans Arabic groups, fully readable, balanced asymmetrically around the headline. Let the natural Arabic letter shapes carry the identity. Flat inks, exceptionally considered negative space, expressive title scale, contemporary editorial restraint. No photos, textures, mosque/crescent/arch/lantern symbols, ornamental borders, invented calligraphy, Latin-style spaced Arabic, boxes or a generic centered text list.`,
  ],
};
for (const [id, directions] of Object.entries(commissions)) {
  const original = JSON.parse(await readFile(join(root, 'round-16', id, 'generation.json'), 'utf8'));
  const copy = original.document.layers.filter(l => l.type === 'text').map(({ id, text }) => ({ id, text }));
  const folder = join(destination, id); await mkdir(folder, { recursive: true });
  const attempts = [];
  for (const [index, direction] of directions.entries()) {
    const prompt = `Create one finished 4:5 event poster, flat artwork filling the image, never a photographed poster or mockup.\nArt direction: ${direction}\nUse only this exact event copy; every title and fact will later become real editable text. Keep all essential lettering straight, complete, legible and reproducible with real fonts. Native fonts include Archivo Black, Inter, DM Sans, Bebas Neue, Fraunces, DM Serif Display, Aref Ruqaa, Rakkas and IBM Plex Sans Arabic.\nExact copy: ${JSON.stringify(copy)}\nDeliver a polished, cohesive, publication-quality design. Every word needs a quiet high-contrast background and should read on a phone. Information must belong to the composition through scale, spacing and alignment. Do not add extra labels, facts, logos or ornamental lettering.`;
    const started = performance.now(); let diagnostics;
    await writeFile(join(folder, `request-${index}.json`), JSON.stringify({ id, index, copy, prompt, sourceRound: 16, mode: 'Explicit agent art-direction experiment; fixed event facts, two new concepts, internal study only' }, null, 2));
    try {
      const image = await generateGeminiImage(prompt, { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_IMAGE_MODEL ?? 'gemini-3-pro-image', imageSize: '1K', aspectRatio: '4:5', onDiagnostics: value => { diagnostics = value; } });
      await writeFile(join(folder, `study-${index}.${image.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`), Buffer.from(image.data, 'base64'));
      attempts.push({ index, status: 'generated', elapsedMs: Math.round(performance.now() - started), diagnostics });
    } catch (error) { attempts.push({ index, status: 'failed', httpStatus: error.status, error: error.message, elapsedMs: Math.round(performance.now() - started), diagnostics }); }
    await writeFile(join(folder, 'evaluation.json'), JSON.stringify({ id, attempts }, null, 2));
    process.stdout.write(id + ' study ' + index + ': ' + attempts.at(-1).status + '\n');
    if (attempts.at(-1).httpStatus === 429) process.exit(1);
  }
}
