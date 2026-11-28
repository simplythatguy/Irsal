import {mkdir,writeFile,readFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {generateGeminiImage} from '../lib/gemini.ts';
import {generateOpenAIImage} from '../lib/openai-image.ts';
import {SUPPORTING_TYPE_GUIDANCE} from '../lib/supporting-typography.ts';
import {ARTWORK_MEDIUM_GUIDANCE} from '../lib/artwork-medium.ts';
process.loadEnvFile();
const [round]=process.argv.slice(2);if(!/^\d+$/.test(round??''))throw Error('Use a fresh round.');
const root=join('work/benchmark','round-'+round);if(await access(root).then(()=>true,()=>false))throw Error('Existing round.');await mkdir(root,{recursive:true});
const entries=[
 {id:'conference-cities',reference:'work/benchmark/round-55/conference-cities/flare.jpg',direction:'An original contemporary urban culture campaign. Integrate this supplied plausible plaza photograph with bold, carefully composed native typography. The event should feel human and civic, with a purposeful architectural rhythm and a vivid confident colour relationship. Give the headline a distinctive silhouette, not a generic title above a framed stock photo and a tiny footer. Do not put words over busy paving or people. Practical details need deliberate grouped space. Do not invent maps or schematic linework.'},
 {id:'arabic-iftar',reference:'work/benchmark/round-55/arabic-iftar/sunburst.jpg',direction:'A beautiful contemporary Arabic editorial invitation, using this real-looking plum-linen communal table photograph. Develop a purposeful dialogue between large expressive but naturally joined Arabic typography and the table. Treat the complete title as a considered phrase with comfortable letter shaping; suitable native faces include Rakkas, Aref Ruqaa or a bold Cairo headline, paired with readable IBM Plex Sans Arabic or Noto Sans Arabic details. An uninterrupted plum/ink field can carry text with quiet contrast. Do not default to a cream framed picture. Respect the supplied dates and prices exactly.'},
 {id:'tech-buildfest',direction:'Create an original high-energy but sophisticated campaign for builders and founders. The event is a 36-hour hackathon, not a blacksmith workshop. Use rich electric orange with a controlled ink/white relationship where it helps the concept, a powerful but deliberately shaped type composition, confident negative space and one meaningful crafted visual gesture. You may choose an entirely typographic idea if stronger. Avoid code brackets, mouse cursors, generic circuits, wireframe grids, scaffolds, sparks, tools, primitive object piles and fake logos. No slogan written around curved objects. No sponsor/organizer attribution is authorized.'},
];
const manifest=[];
for(const entry of entries){
 const source=JSON.parse(await readFile('work/benchmark/round-30/'+entry.id+'/result.json','utf8'));
 const copy=source.document.layers.filter(l=>l.type==='text').map(({id,role,text})=>({id,role,text}));
 const prompt='Design a finished 4:5 event poster as an INTERNAL visual study. It will be rebuilt using real editable typography and separate artwork. Aim for the memorable visual communication, optical spacing and refined hierarchy of an excellent contemporary design studio. All text must remain straight and reproducible with actual fonts. Use every exact copy block below once; line breaks may change but no facts, sponsors or extra claims may be added. Reserve comfortable space for logistics before giving the rest to imagery. Give every phrase one coherent quiet high-contrast background. No mockup, border frame by default, UI, fake clickable buttons or planning labels. '+SUPPORTING_TYPE_GUIDANCE+' '+ARTWORK_MEDIUM_GUIDANCE+'\nArt direction: '+entry.direction+'\nExact copy: '+JSON.stringify(copy);
 const reference=entry.reference?{mimeType:'image/jpeg',data:(await readFile(entry.reference)).toString('base64')}:undefined;
 const folder=join(root,entry.id);await mkdir(folder,{recursive:true});
 const request={id:entry.id,prompt,promptHash:createHash('sha256').update(prompt).digest('hex'),reference:entry.reference,copy,notDeliverable:true};manifest.push(request);await writeFile(join(folder,'request.json'),JSON.stringify(request,null,2));
 await Promise.all(['sunburst'].map(async provider=>{
  const started=performance.now();let diagnostic;
  try{
   const picture=provider==='gemini'?await generateGeminiImage(prompt,{apiKey:process.env.GEMINI_API_KEY,model:process.env.GEMINI_IMAGE_MODEL??'gemini-3-pro-image',images:reference?[reference]:[],aspectRatio:'4:5',imageSize:'1K',onDiagnostics:d=>{diagnostic=d}}):await generateOpenAIImage(prompt,{apiKey:process.env.OPENAI_API_KEY,model:'gpt-image-2.5-'+provider+'-2026-09-08',size:'928x1152',quality:'high',reference});
   const filename=provider+'.'+(picture.mimeType==='image/png'?'png':'jpg');await writeFile(join(folder,filename),Buffer.from(picture.data,'base64'));
   const record={provider,status:'generated',filename,elapsedMs:Math.round(performance.now()-started),diagnostic:picture.diagnostics??diagnostic,notDeliverable:true,visuallyReviewed:false};await writeFile(join(folder,provider+'-evaluation.json'),JSON.stringify(record,null,2));console.log(entry.id+' '+provider+': '+record.elapsedMs+'ms');
  }catch(error){await writeFile(join(folder,provider+'-evaluation.json'),JSON.stringify({provider,status:'failed',elapsedMs:Math.round(performance.now()-started),error:error.message,httpStatus:error.status},null,2));console.log(entry.id+' '+provider+' failed: '+error.message);}
 }));
}
await writeFile(join(root,'manifest.json'),JSON.stringify({purpose:'Same exact copy, direction and source asset per provider. Internal studies require native reconstruction before acceptance.',cases:manifest},null,2));
