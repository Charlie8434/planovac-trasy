/* RoutePilot DEV: bridge from raw local document text to the trained document AI. */
(function(root){
'use strict';
const modelURL=new URL('model.json',document.currentScript.src).href;
async function load(){
 const ai=root.RoutePilotAI;
 if(typeof ai?.extractStops!=='function')return {active:false,reason:'Chýba nový engine AI 1.5.0.'};
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000);
 try{
  const response=await fetch(modelURL,{cache:'no-store',signal:controller.signal});
  if(!response.ok)throw Error('HTTP '+response.status);
  const model=ai.validate(await response.json());
  if(!model.documentAI?.documents)throw Error('model.json neobsahuje naučený dokumentový modul.');
  return {active:true,ai,model,documents:model.documentAI.documents};
 }catch(e){return {active:false,reason:String(e.message||e)};}finally{clearTimeout(timeout);}
}
function extract(raw,loaded,source='file'){
 if(!loaded?.active)throw Error('AI dokumentov nedostupná: '+(loaded?.reason||'chýba model')+'. Skontroluj OCR2/model.json alebo použi pôvodný import.');
 const result=loaded.ai.extractStops(loaded.model,String(raw||''));
 const rows=result.records.map(r=>({name:r.name,address:r.address,source,addressStatus:'check',addressCheck:true,needsReview:true}));
 return {rows,review:result.review||[],layout:result.layout||'sequence',documents:loaded.documents};
}
// Fixed-width representation of OCR/PDF coordinates, no semantic field decisions.
function alignedCells(lines,unit=3){
 return lines.map(line=>{
  let s='';for(const c of line.cells||[]){
   const value=String(c.text||'').trim();if(!value)continue;
   const at=Math.max(0,Math.min(500,Math.round(c.x/unit)));
   s+=' '.repeat(Math.max(s?2:0,at-s.length))+value;
  }
  return s||String(line.text||'');
 }).join('\n');
}
function photoText(page){
 const lines=page.lines||[];
 const words=lines.flatMap(l=>l.words||[]).filter(w=>w.bbox&&String(w.text||'').trim());
 if(words.length<10)return String(page.text||'');
 const heights=words.map(w=>w.bbox.h).filter(x=>x>0).sort((a,b)=>a-b),h=heights[Math.floor(heights.length/2)]||15;
 const groups=[];
 for(const w of words.sort((a,b)=>(a.bbox.y+a.bbox.h/2)-(b.bbox.y+b.bbox.h/2)||a.bbox.x-b.bbox.x)){
  const y=w.bbox.y+w.bbox.h/2;let g=groups.at(-1);
  if(!g||Math.abs(y-g.y)>Math.max(3,h*.48)){g={y,words:[]};groups.push(g);}
  g.words.push(w);
 }
 const rows=groups.map(g=>{const cells=[];let prev=null;
  for(const w of g.words.sort((a,b)=>a.bbox.x-b.bbox.x)){
   const gap=prev?w.bbox.x-prev.bbox.x-prev.bbox.w:0;
   if(!prev||gap>h*1.25)cells.push({x:w.bbox.x,text:w.text});
   else cells.at(-1).text+=' '+w.text;prev=w;
  }
  return {cells};
 });
 return alignedCells(rows,Math.max(1,h*.34));
}
function matrixText(matrix){const widths=[];for(const row of matrix)row.forEach((v,i)=>{widths[i]=Math.max(widths[i]||0,Math.min(90,String(v??'').replace(/\s+/g,' ').trim().length));});
 return matrix.map(row=>{let text='';for(let i=0;i<widths.length;i++){const value=String(row[i]??'').replace(/\s+/g,' ').trim();text+=value.padEnd(Math.max(widths[i],value.length)+3,' ');}return text.trimEnd();}).join('\n');
}
function photoProcess(recognition,loaded){
 const rows=[],issues=[],review=[],seen=new Set();
 for(const page of recognition.pages||[]){
  if(page.error||!String(page.text||'').trim()){issues.push(page.number);continue;}
  const result=extract(photoText(page),loaded,'ai-photo');
  if(!result.rows.length)issues.push(page.number);
  for(const r of result.rows){const key=(r.name+'\n'+r.address).normalize('NFC').toLowerCase().replace(/\s+/g,' ');if(!seen.has(key)){seen.add(key);rows.push(r);}}
  for(const r of result.review)review.push({...r,page:page.number});
 }
 return {rows,issues,ignoredIncomplete:review.length,documentReview:review,ai:{status:'document',documents:loaded.documents},packeta:null};
}
root.RPDocumentImport={load,extract,alignedCells,photoText,matrixText,photoProcess};
})(globalThis);
