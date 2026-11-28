import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { generateGeminiImage } from '../lib/gemini.ts';
import { SUPPORTING_TYPE_GUIDANCE } from '../lib/supporting-typography.ts';
const [round]=process.argv.slice(2);if(!/^\d+$/.test(round??''))throw Error('Use a new round');
process.loadEnvFile();const root='work/benchmark';const folder=join(root,'round-'+round,'conference-cities');
if(await access(join(root,'round-'+round)).then(()=>true,()=>false))throw Error('Existing round');
await mkdir(folder,{recursive:true});
const source=JSON.parse(await readFile(join(root,'round-30/conference-cities/result.json'),'utf8'));
const entry=JSON.parse(await readFile('docs/poster-benchmark-60.json','utf8')).cases.find(c=>c.id==='conference-cities');
const copy=source.document.layers.filter(l=>l.type==='text').map(({id,role,text})=>({id,role,text}));
const directions=[
  'A contemporary urban-design campaign using believable documentary-style architectural photography. A high oblique view of a pedestrian plaza where a generous crosswalk, planted public space and people at human scale show a city designed for living. Clear late-afternoon daylight with neutral white balance, vivid cobalt shadows and natural green planting; no sepia wash, no cream paper frame. Crop boldly so the geometry of real urban space has purpose. Compose the native headline in a large uninterrupted dark-blue or bright-white quiet field related to the photograph, with practical details comfortably grouped. No transit-map SVG, symbolic primitive pile, code icons or imaginary landmark. The photo should show a plausible lived-in city rather than a sterile impossible render.',
  'A sophisticated abstract urban-design campaign that feels crafted by an experienced graphic artist: one large flowing continuous city-block ribbon folded in convincing perspective, with a restrained deep-ink and electric-lime colour relationship. Crisp edges and coherent geometry, strong empty space, no collection of disconnected primitive objects, no circuit board or tangle of arbitrary paths. Let a controlled juxtaposition of organic public space and orthogonal urban rhythm carry the idea. Native straight typography is large and clear on quiet colour fields. Avoid cream, terracotta, sepia grading, gratuitous mini-icons and text crossing the visual. This is an original abstract poster, not a dashboard or a speculative diagram.'
];
for(const [index,direction] of directions.entries()){
  const prompt='Create a finished 4:5 internal graphic-design study for this exact event. This will be reconstructed with native editable typography and separate high-quality artwork, not delivered as a flat poster. All writing must be straight, reproducible with real fonts, high contrast and comfortably readable. No mockup. No decorative lettering or logos. '+SUPPORTING_TYPE_GUIDANCE+'\nArt direction: '+direction+'\nUse exactly this approved copy, with a deliberate title silhouette and room allocated for all factual text before the image: '+JSON.stringify(copy)+'\nOriginal event: '+entry.brief;
  await writeFile(join(folder,'request-'+index+'.json'),JSON.stringify({brief:entry.brief,promptHash:entry.sha256,index,prompt},null,2));
  const start=performance.now();let diagnostic;
  const picture=await generateGeminiImage(prompt,{apiKey:process.env.GEMINI_API_KEY,model:process.env.GEMINI_IMAGE_MODEL??'gemini-3-pro-image',aspectRatio:'4:5',imageSize:'1K',onDiagnostics:d=>{diagnostic=d}});
  await writeFile(join(folder,'study-'+index+'.'+(picture.mimeType==='image/jpeg'?'jpg':'png')),Buffer.from(picture.data,'base64'));
  await writeFile(join(folder,'evaluation-'+index+'.json'),JSON.stringify({elapsedMs:Math.round(performance.now()-start),diagnostic,notDeliverable:true},null,2));
  process.stdout.write('Cities '+index+': study generated for actual inspection.\n');
}
