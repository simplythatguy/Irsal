import {mkdir,writeFile,readFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {generateGeminiImage} from '../lib/gemini.ts';
import {generateOpenAIImage} from '../lib/openai-image.ts';
process.loadEnvFile();
const [round]=process.argv.slice(2);if(!/^\d+$/.test(round??''))throw Error('Use a fresh round.');
const folder=join('work/benchmark','round-'+round,'conference-cities');
if(await access(join('work/benchmark','round-'+round)).then(()=>true,()=>false))throw Error('Existing round.');
await mkdir(folder,{recursive:true});
const sourcePath='work/benchmark/round-55/conference-cities/flare.jpg';
const bytes=await readFile(sourcePath);const reference={mimeType:'image/jpeg',data:bytes.toString('base64')};
const prompt='Edit this exact photograph. In the long central planted bed between the left pedestrian path and the right cycle lane, replace ONLY the low mixed shrubs with flowering lavender plants in natural muted violet. Preserve every existing tree, bench, person, bicycle, building, paving pattern and crosswalk, the camera angle, crop, shadows and photographic character. The bed retains its exact shape and position. Do not add any other object or improve/redesign the scene. No text or logos. Return the same square composition.';
await writeFile(join(folder,'request.json'),JSON.stringify({prompt,sourcePath,sourceSha256:createHash('sha256').update(bytes).digest('hex'),size:'1024x1024',purpose:'All providers receive the identical existing source, one scoped edit, no masks or subsequent repair.'},null,2));
await Promise.all(['sunburst'].map(async provider=>{
 const start=performance.now();let diagnostic;
 try{
  const picture=provider==='gemini'?await generateGeminiImage(prompt,{apiKey:process.env.GEMINI_API_KEY,model:process.env.GEMINI_IMAGE_MODEL??'gemini-3-pro-image',images:[reference],aspectRatio:'1:1',imageSize:'1K',onDiagnostics:d=>{diagnostic=d}}):await generateOpenAIImage(prompt,{apiKey:process.env.OPENAI_API_KEY,model:'gpt-image-2.5-'+provider+'-2026-09-08',size:'1024x1024',quality:'high',reference});
  const filename=provider+'.'+(picture.mimeType==='image/png'?'png':'jpg');await writeFile(join(folder,filename),Buffer.from(picture.data,'base64'));
  const record={provider,status:'generated',filename,elapsedMs:Math.round(performance.now()-start),diagnostic:picture.diagnostics??diagnostic,visuallyReviewed:false};
  await writeFile(join(folder,provider+'-evaluation.json'),JSON.stringify(record,null,2));console.log(provider+' edit '+record.elapsedMs+'ms');
 }catch(error){await writeFile(join(folder,provider+'-evaluation.json'),JSON.stringify({provider,status:'failed',elapsedMs:Math.round(performance.now()-start),error:error.message,httpStatus:error.status},null,2));console.log(provider+' edit failed: '+error.message);}
}));
