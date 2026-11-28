import { designPreview } from '/lib/design-pipeline.ts';
import { loadPosterFonts, browserTextMeasurer } from '/lib/typography.ts';
import { fitTextFrames } from '/lib/design-audit.ts';
import { exportSvg } from '/lib/export.ts';
import { layersForFormat } from '/lib/document.ts';

export async function renderReflowProbe(round,id){
  const host='http://127.0.0.1:3001';const folder='/artifacts/round-'+round+'/'+id;
  const put=async(path,value)=>{const r=await fetch(host+folder+'/'+path,{method:'POST',body:typeof value==='string'?value:JSON.stringify(value),headers:{'content-type':typeof value==='string'?'image/svg+xml':'application/json'}});if(!r.ok)throw Error('Save failed: '+r.status);};
  const outcomes=[];
  for(const model of ['gemini-3.8-flash','gemini-3.1-pro-preview']){
    const key=model.includes('flash')?'flash':'pro';
    const r=await fetch(host+folder+'/'+key+'-result.json');if(!r.ok)continue;
    const result=await r.json();await loadPosterFonts(result.document);
    result.document=fitTextFrames(result.document,result.formats,browserTextMeasurer());
    const log={model,formats:{}};
    for(const format of result.formats){
      const preview=await designPreview(result.document,format,640);
      const image=await fetch(preview.image).then(r=>r.blob());
      const response=await fetch(host+folder+'/'+key+'-'+format+'.jpg',{method:'POST',headers:{'content-type':'image/jpeg'},body:image});if(!response.ok)throw Error('Image save failed');
      await put(key+'-'+format+'.svg',await exportSvg(result.document,format));
      const actual=layersForFormat(result.document,format);
      log.formats[format]={issues:preview.issues,metrics:preview.metrics,artwork:preview.artwork,preservedContent:result.document.layers.every(l=>actual.some(a=>a.id===l.id&&a.type===l.type&&a.text===l.text&&a.src===l.src&&!a.hidden))};
    }
    await put(key+'-rendered.json',result);await put(key+'-evaluation.json',log);outcomes.push(log);
  }
  return outcomes.map(o=>({model:o.model,formats:Object.keys(o.formats)}));
}
