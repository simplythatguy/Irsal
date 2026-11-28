// Internal colour studies only; final posters still require native reconstruction.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { generateGeminiImage } from '../lib/gemini.ts';
import { designReferencePrompt } from '../lib/design-reference.ts';
import { COLOR_DIRECTION_GUIDANCE, alternateColorStudy } from '../lib/color-direction.ts';
import { SUPPORTING_TYPE_GUIDANCE } from '../lib/supporting-typography.ts';
const [round,...ids]=process.argv.slice(2);
if(!/^\d+$/.test(round??'')||!ids.length||ids.some(id=>!/^[a-z0-9-]+$/.test(id)))throw Error('Use NEW_ROUND CASE_ID ...');
process.loadEnvFile();const root='work/benchmark';const dest=join(root,'round-'+round);
if(await access(dest).then(()=>true,()=>false))throw Error('Use a fresh round');
await mkdir(dest,{recursive:true});
const dataset=JSON.parse(await readFile('docs/poster-benchmark-60.json','utf8'));
for(const id of ids){
  const folder=join(dest,id);await mkdir(folder,{recursive:true});
  const original=await readFile(join(root,'round-30',id,'result.json'),'utf8').catch(()=>readFile(join(root,'round-30',id,'generation.json'),'utf8')).then(JSON.parse);
  const copy=original.document.layers.filter(l=>l.type==='text').map(({id,role,text})=>({id,role,text}));
  const entry=dataset.cases.find(c=>c.id===id);if(!entry)throw Error('Unknown case');
  const plan={artDirection:original.document.artDirection,copy,communication:{firstRead:original.event.title,captionDetails:original.event.description,readingOrder:copy.map(c=>c.id)}};
  const prompt=designReferencePrompt(plan)+'\n'+COLOR_DIRECTION_GUIDANCE+'\n'+SUPPORTING_TYPE_GUIDANCE+'\n'+alternateColorStudy(plan.artDirection.palette)+'\nThis is a fresh independent colour-direction study. The earlier artwork is not locked: choose photography, illustration or native graphic geometry that fits the invitation. The event facts and exact editable-copy plan are locked. Avoid sepia grading, warm paper texture and isolated generic geometric objects. Use a clear, confident colour relationship appropriate to THIS event. Keep every word on quiet contrasting pixels. A bigger title is not a substitute for an intentional composition.\nOriginal brief: '+entry.brief;
  await writeFile(join(folder,'request.json'),JSON.stringify({id,sourceRound:30,brief:entry.brief,promptHash:entry.sha256,prompt,mode:'Independent chromatic study; native reconstruction required'},null,2));
  const start=performance.now();let diagnostic;
  try{
    const picture=await generateGeminiImage(prompt,{apiKey:process.env.GEMINI_API_KEY,model:process.env.GEMINI_IMAGE_MODEL??'gemini-3-pro-image',aspectRatio:'4:5',imageSize:'1K',onDiagnostics:d=>{diagnostic=d}});
    await writeFile(join(folder,'study.'+(picture.mimeType==='image/jpeg'?'jpg':'png')),Buffer.from(picture.data,'base64'));
    await writeFile(join(folder,'evaluation.json'),JSON.stringify({id,status:'study-generated',elapsedMs:Math.round(performance.now()-start),diagnostic,notDeliverable:true},null,2));
    process.stdout.write(id+': colour study ready for inspection.\n');
  }catch(error){await writeFile(join(folder,'evaluation.json'),JSON.stringify({id,status:'failed',error:error.message,elapsedMs:Math.round(performance.now()-start)},null,2));}
}
