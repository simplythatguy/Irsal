// Paid transport/geometry experiment using an already approved native master.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { generateGeminiStructured } from '../lib/gemini.ts';
import { streamingGeminiRequest } from '../lib/gemini-stream.ts';
import { reflowLayoutSchema } from '../lib/reflow-contract.ts';
import { applyReflow, validateDesign, assetSet } from '../lib/design-engine.ts';
import { dimensions } from '../lib/document.ts';
import { REFLOW_INSTRUCTION } from '../lib/design-prompts.ts';
import { REPAIR_GUIDANCE } from '../lib/design-repair-guidance.ts';

const plainBounds = process.argv.includes('--plain-bounds');
const single = process.argv.includes('--single');
const newFormat = process.argv.includes('--response-format');
const [round,sourceRound,id] = process.argv.slice(2).filter(arg=>!arg.startsWith('--'));
if (!/^\d+$/.test(round??'') || !/^\d+$/.test(sourceRound??'') || !/^[a-z0-9-]+$/.test(id??'')) throw Error('Use NEW_ROUND SOURCE_ROUND CASE_ID');
process.loadEnvFile();
const root='work/benchmark';const folder=join(root,'round-'+round,id);
if (await access(join(root,'round-'+round)).then(()=>true,()=>false)) throw Error('Use a fresh round');
await mkdir(folder,{recursive:true});
const read=path=>readFile(path,'utf8').then(JSON.parse);
const save=(path,value)=>writeFile(path,JSON.stringify(value,null,2));
const source=join(root,'round-'+sourceRound,id);
const original=await read(join(source,'result.json'));
original.document.customSize={width:1600,height:900};
const master=await read(join(source,'compare-candidate-0.json'));
const preview={mimeType:'image/jpeg',data:(await readFile(join(source,'compare-candidate-0.jpg'))).toString('base64')};
const urls=[...new Set(original.document.layers.filter(l=>l.type==='image'&&l.src).map(l=>l.src))];
const assets=await Promise.all(urls.map(async url=>{
  const r=await fetch('http://localhost:3000'+url);if(!r.ok)throw Error('Saved asset missing');
  return {url,image:{mimeType:r.headers.get('content-type').split(';')[0],data:Buffer.from(await r.arrayBuffer()).toString('base64')}};
}));
const formats=single?['square']:['square','story','landscape','print','custom'];
const schema=reflowLayoutSchema(original.document.layers);
await save(join(folder,'request.json'),{sourceRound,id,mode:'Required per-type geometry contract, original artwork, streamed final output guard',formats,plainBounds,newFormat});
const comparisons=[];
for (const model of (single?['gemini-3.8-flash']:['gemini-3.8-flash','gemini-3.1-pro-preview'])) {
  const attempts=[];const layouts=[];let cursor=0;
  const started=performance.now();
  await Promise.all(Array.from({length:2},async()=>{
    while(cursor<formats.length){const format=formats[cursor++];const start=performance.now();let diagnostic;
      try{
        const output=await generateGeminiStructured(schema,REFLOW_INSTRUCTION+'\n'+REPAIR_GUIDANCE+'\nThe patches contract requires complete relevant geometry for every ID. Use unchanged geometry values where appropriate; [] clears prior line breaks. Preserve connected visual groups: the coloured cells, card fields and grid lines must stay aligned and coherent. All title glyphs must remain on their quiet field. Registration needs a clear gap from preceding facts.',{document:{...original.document,overrides:{}},master:{dimensions:dimensions(original.document,'portrait'),metrics:master.metrics,artworkGeometry:master.artwork},sourceArtwork:assets.map((a,i)=>({imageIndex:i+1,url:a.url})),requested:[{format,...dimensions(original.document,format)}]}, {apiKey:process.env.GEMINI_API_KEY,model,images:[preview,...assets.map(a=>a.image)],thinkingLevel:'low',timeoutMs:150000,onDiagnostics:d=>{diagnostic=d}},streamingGeminiRequest(async(url,init)=>{
          const body=JSON.parse(init.body);
          if(plainBounds){
            const strip=node=>{if(!node||typeof node!=='object')return;if(['number','integer'].includes(node.type)){const bounds=[];if(node.minimum!==undefined)bounds.push('Minimum '+node.minimum);if(node.maximum!==undefined)bounds.push('Maximum '+node.maximum);if(bounds.length)node.description=[node.description,...bounds].filter(Boolean).join('. ');delete node.minimum;delete node.maximum;}for(const value of Object.values(node))if(value&&typeof value==='object')strip(value);};
            strip(body.generationConfig.responseJsonSchema);
          }
          if(newFormat){body.generationConfig.responseFormat={text:{mimeType:'APPLICATION_JSON',schema:body.generationConfig.responseJsonSchema}};delete body.generationConfig.responseMimeType;delete body.generationConfig.responseJsonSchema;}
          const response=await fetch(url,{...init,body:JSON.stringify(body)});
          if(!response.ok){const failure=await response.clone().json().catch(()=>null);await save(join(folder,model+'-'+format+'-provider-error.json'),{status:response.status,message:String(failure?.error?.message??'').replaceAll(process.env.GEMINI_API_KEY,'[redacted]').slice(0,2500)});}
          return response;
        }));
        const layout={format,patches:Object.entries(output.patches).map(([id,geometry])=>({id,geometry}))};
        await save(join(folder,(model.includes('flash')?'flash':'pro')+'-'+format+'-patches.json'),layout);
        applyReflow(original.document,{layouts:[layout]},[format]);
        layouts.push(layout);
        attempts.push({format,status:'composed',elapsedMs:Math.round(performance.now()-start),diagnostic});
      }catch(error){attempts.push({format,status:'failed',elapsedMs:Math.round(performance.now()-start),diagnostic,error:error.message,httpStatus:error.status});}
      await save(join(folder,model+'-progress.json'),{attempts});
    }
  }));
  let document;
  if(layouts.length){document=applyReflow(original.document,{layouts},layouts.map(l=>l.format));validateDesign(document,assetSet(original.document));}
  comparisons.push({model,elapsedMs:Math.round(performance.now()-started),attempts,document});
  await save(join(folder,'comparison.json'),comparisons.map(({document: _document,...rest})=>rest));
  if(document)await save(join(folder,(model.includes('flash')?'flash':'pro')+'-result.json'),{event:original.event,document,formats:layouts.map(l=>l.format)});
  process.stdout.write(model+': '+layouts.length+'/'+formats.length+' sizes composed.\n');
}
