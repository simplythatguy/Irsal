import {mkdir,writeFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {generateGeminiImage} from '../lib/gemini.ts';
import {generateOpenAIImage} from '../lib/openai-image.ts';

process.loadEnvFile();
const [round]=process.argv.slice(2);
const imageSize=process.argv.includes('--2k')?'2K':'1K';
const size=imageSize==='2K'?'2048x2048':'1024x1024';
if(!/^\d+$/.test(round??''))throw Error('Use a fresh benchmark round number.');
if(!process.env.OPENAI_API_KEY?.trim())throw Error('OpenAI key is not configured.');
const folder=join('work/benchmark','round-'+round);
if(await access(folder).then(()=>true,()=>false))throw Error('Round already exists.');
await mkdir(folder,{recursive:true});
const cases=[
 {id:'conference-cities',prompt:'A commissioned editorial architectural photograph for a conference about housing, walkable neighbourhoods and public space. High oblique view across a believable contemporary pedestrian plaza, a generous crosswalk intersecting a planted central promenade, natural people at human scale using it, cyclists and seating, coherent practical urban geometry. The human use of the space must read immediately. Early-afternoon clear neutral daylight, deep cobalt-blue shadow accents, natural green trees, convincing paving and building materials. Sophisticated photographic composition with one dominant diagonal through the scene and visual breathing room. No fantasy landmarks, impossible buildings, dense fake crowds, sepia grading, beige paper frame, miniature toy city or computer schematic. Square artwork only. No words, lettering, numbers, signage, logos or poster layout. The editable event typography will be added separately.'},
 {id:'arabic-iftar',prompt:'A beautifully art-directed editorial food photograph for an Arabic community iftar called On One Table. A real dinner table set for six: an elegant deep-plum linen cloth, small plates of dates, water glasses, lentil soup bowls, flatbread and a few shared dishes arranged with believable hospitality and human warmth. Overhead-to-oblique camera angle with coherent perspective, realistic ceramic glaze, natural food surfaces and gentle directional evening light. One diagonal rhythm of place settings with deliberate quiet plum linen space. Contemporary food-magazine craft, rich plum and deep grape with restrained warm food accents, no overall sepia or beige wash. No people or hands, no lantern or crescent cliches, no primitive ellipses pretending to be a table, no impossible dishes, no excessive clutter. Square standalone photographic artwork only; no writing, calligraphy, logos or typography of any kind. Every Arabic word will be added separately using editable real fonts.'},
 {id:'cafe-coldbrew',prompt:'A striking contemporary specialty-cafe campaign photograph for a cold-brew tasting event. A low, close three-quarter view of one beautifully proportioned clear glass of dark cold brew with large translucent ice, finely observed condensation and a crisp coffee meniscus. The glass sits on a saturated cobalt-blue surface against a near-black navy field. Hard controlled studio light produces one deliberate long refracted amber shadow and precise specular highlights. Bold close crop, arresting material detail, realistic optics and scale. Colour is rich cobalt, espresso and clear ice, no beige backdrop, no cream frame, no terracotta wash, no rustic styling, beans scattered as filler or giant generic 3D shapes. Leave quiet dark space near one edge for flexible future framing. Square standalone artwork only, no lettering, numerals, logos, cups with writing or poster design; native event text will be composed separately.'},
];
const providers=[{id:'sunburst',model:'gpt-image-2.5-sunburst-2026-09-08'}];
await writeFile(join(folder,'manifest.json'),JSON.stringify({startedAt:new Date().toISOString(),purpose:'Matched standalone-artwork comparison; native poster and edit evaluation follow. One sample per case/provider is exploratory, not a benchmark-wide vendor verdict.',size,gemini:imageSize,openaiQuality:'high',providers,cases:cases.map(c=>({...c,sha256:createHash('sha256').update(c.prompt).digest('hex')}))},null,2));
const outcomes=[];
for(const entry of cases){
 const dest=join(folder,entry.id);await mkdir(dest,{recursive:true});
 await writeFile(join(dest,'request.json'),JSON.stringify(entry,null,2));
 const results=await Promise.all(providers.map(async provider=>{
  const started=performance.now();let diagnostic;
  try{
   const picture=provider.id==='gemini'?await generateGeminiImage(entry.prompt,{apiKey:process.env.GEMINI_API_KEY,model:provider.model,aspectRatio:'1:1',imageSize,onDiagnostics:d=>{diagnostic=d}}):await generateOpenAIImage(entry.prompt,{apiKey:process.env.OPENAI_API_KEY,model:provider.model,size,quality:'high'});
   diagnostic=picture.diagnostics??diagnostic;
   const filename=provider.id+'.'+(picture.mimeType==='image/png'?'png':'jpg');
   await writeFile(join(dest,filename),Buffer.from(picture.data,'base64'));
   const record={id:entry.id,provider:provider.id,status:'generated',filename,elapsedMs:Math.round(performance.now()-started),diagnostic,visuallyReviewed:false};
   await writeFile(join(dest,provider.id+'-evaluation.json'),JSON.stringify(record,null,2));
   process.stdout.write(entry.id+' '+provider.id+': generated in '+record.elapsedMs+'ms.\n');return record;
  }catch(error){const record={id:entry.id,provider:provider.id,status:'failed',elapsedMs:Math.round(performance.now()-started),error:error.message,httpStatus:error.status,requestId:error.requestId};await writeFile(join(dest,provider.id+'-evaluation.json'),JSON.stringify(record,null,2));process.stdout.write(entry.id+' '+provider.id+': '+record.error+'\n');return record;}
 }));outcomes.push(...results);await writeFile(join(folder,'comparison.json'),JSON.stringify(outcomes,null,2));
}
