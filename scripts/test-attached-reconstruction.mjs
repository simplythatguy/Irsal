import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { generateOpenAIStructured } from '../lib/openai-structured.ts';
import { referenceReconstructionSchema, assembleReferenceComposition, RECONSTRUCTION_INSTRUCTION } from '../lib/reference-reconstruction.ts';
import { validateDesign, assetSet } from '../lib/design-engine.ts';
process.loadEnvFile();
const read = (path) => readFile(path,'utf8').then(JSON.parse);
const folder = 'work/benchmark/round-76/tech-buildfest';
if (await access(folder).then(()=>true,()=>false)) throw Error('Round already exists.');
await mkdir(folder,{recursive:true});
const save = (name,value) => writeFile(folder+'/'+name,JSON.stringify(value,null,2));
const source = await read('work/benchmark/round-74/tech-buildfest/generation.json');
const clean = await read('work/benchmark/round-75/tech-buildfest/cleanup-evaluation.json');
const direction = {...source.document.artDirection,artworkUrl:clean.asset.url};
const copy = source.document.layers.filter((l)=>l.type==='text').map(({id,role,text})=>({id,role,text}));
const input={copy,reference:direction.referenceUrl,artwork:direction.artworkUrl};
await save('request.json',{sourceRound:74,backgroundSourceRound:75,...input});
const images=await Promise.all([direction.referenceUrl,direction.artworkUrl].map(async(url)=>{
  if(!/^\/api\/assets\/[a-f0-9-]+$/.test(url))throw Error('Only local assets.');
  const r=await fetch('http://localhost:3000'+url);if(!r.ok)throw Error('Asset missing');
  return{mimeType:r.headers.get('content-type').split(';')[0],data:Buffer.from(await r.arrayBuffer()).toString('base64')};
}));
let diagnostics; const started=performance.now();
try{
  const reconstruction=await generateOpenAIStructured(referenceReconstructionSchema(copy),RECONSTRUCTION_INSTRUCTION,input,{apiKey:process.env.OPENAI_API_KEY,model:'gpt-6-astra',reasoningEffort:'low',images,timeoutMs:180000,onDiagnostics:d=>diagnostics=d});
  await save('reconstruction.json',reconstruction);
  const composition=assembleReferenceComposition(copy,reconstruction,direction.artworkUrl,source.document.background);
  const document={version:1,...composition,overrides:{},artDirection:direction};
  validateDesign(document,assetSet(document));
  await save('generation.json',{event:source.event,document,reflow:false,candidates:[document],selectionIssues:[],reviewed:[]});
  await save('evaluation.json',{status:'composed',elapsedMs:Math.round(performance.now()-started),diagnostics,annotationCount:document.layers.filter(l=>l.attachment).length,visuallyReviewed:false});
  console.log(JSON.stringify({status:'composed',elapsedMs:Math.round(performance.now()-started),annotations:reconstruction.annotations}));
}catch(error){await save('evaluation.json',{status:'failed',elapsedMs:Math.round(performance.now()-started),diagnostics,error:error.message});throw error;}
