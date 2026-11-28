// Concrete user-requested native repairs. No AI call and no library mutation.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { validateDesign, assetSet } from '../lib/design-engine.ts';

const [round] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '')) throw Error('Choose a fresh round.');
const folder = join('work/benchmark', 'round-' + round, 'tech-a11y');
if (await access(join('work/benchmark', 'round-' + round)).then(()=>true,()=>false)) throw Error('Existing rounds are preserved.');
await mkdir(folder, {recursive:true});
const source = JSON.parse(await readFile('work/benchmark/round-30/tech-a11y/result.json', 'utf8'));
const doc = structuredClone(source.document);
doc.overrides = {};
doc.layers = doc.layers.filter(layer => !['visual-18','visual-19'].includes(layer.id));
const byId = id => doc.layers.find(layer => layer.id === id);
// The actual background varies from near-white to black. A text colour change
// alone cannot make all title letters legible, so provide a coherent quiet field.
doc.layers.splice(1, 0, {id:'title-field', name:'Quiet title field', type:'rect',role:'decoration',x:0,y:0,width:1,height:0.325,color:'#001B4D'});
byId('title').color = '#FFFFFF';
byId('visual-14').height = 0.31;
byId('visual-15').height = 0.31;
Object.assign(byId('visual-16'), {y:0.864,height:0.05});
byId('cta').y = 0.875;
Object.assign(byId('visual-17'), {height:0.58,path:'M 87.5 0 V 1000 M 337.5 0 V 206.897 M 500 0 V 206.897 M 662.5 0 V 206.897 M 837.5 0 V 206.897 M 0 86.207 H 1000 M 0 206.897 H 1000 M 0 310.345 H 87.5 M 0 465.517 H 1000 M 0 0 H 1000 V 1000 H 0 Z'});
validateDesign(doc,assetSet(doc));
const light = structuredClone(doc);
light.layers.find(l=>l.id==='title-field').color='#F0F4F8';
light.layers.find(l=>l.id==='title').color='#001133';
await writeFile(join(folder,'generation.json'),JSON.stringify({event:source.event,document:doc,candidates:[doc,light],reflow:true,diagnostics:{mode:'Native repair from specific user critique; no AI',variants:['Dark quiet title field','Light quiet title field']}},null,2));
await writeFile(join(folder,'request.json'),JSON.stringify({sourceRound:30,id:'tech-a11y',method:'Explicit native geometry repair, no paid generation',changes:['Remove code symbol and mouse cursor','Put every title glyph on a quiet contrasting field','Extend lower card and create 0.041 of canvas height above registration block'],preserved:'Every text fact, all source artwork, full colour-grid direction and typeface'},null,2));
