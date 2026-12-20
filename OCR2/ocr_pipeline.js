/* OCR2 pipeline 0.1.3 — optional local structural AI stage. */
(function(root){
 'use strict';
 const modelURL=new URL('model.json',document.currentScript.src).href;
 async function loadModel(){
  const ai=root.RoutePilotAI;
  if(!ai||typeof ai.validate!=='function')return {status:'unavailable'};
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),5000);
  try{
   const response=await fetch(modelURL,{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error('HTTP '+response.status);
   const model=ai.validate(await response.json());
   if(model.classes.N.n<3||model.classes.A.n<3)throw Error('Model ešte nie je vytrénovaný.');
   return {status:'active',model,ai,stats:ai.stats(model)};
  }catch(_){return {status:'unavailable'};}finally{clearTimeout(timeout);}
 }
 // Last-stage invariant: a stop needs a meaningful name and address.
 function hasCompleteFields(row){
  const name=String(row?.name??'').trim(),address=String(row?.address??'').trim();
  const missing=/^\[?\s*ch[ýy]ba\s+(?:n[áa]zov|adresa)\s*\]?$/iu;
  return /[\p{L}\p{N}]/u.test(name)&&/\p{L}/u.test(address)&&!missing.test(name)&&!missing.test(address);
 }
 async function process(recognition,ctx={}){
  if(!recognition||!Array.isArray(recognition.pages))throw Error('Chýba výstup OCR.');
  const rows=[],issues=[];
  for(const page of recognition.pages){
   if(page.error||!String(page.text||'').trim()){issues.push(page.number);continue;}
   const source=root.OCR2Detector.detect(page);
   const parser={toptrans:root.OCR2Toptrans,packeta:root.OCR2Packeta,generic:root.OCR2Generic}[source];
   let found=parser.parse(page,ctx);if(!found.length&&source!=='generic')found=root.OCR2Generic.parse(page,ctx);if(!found.length)issues.push(page.number);rows.push(...found);
  }
  // One import-local cache, no persistence. The strict callback distinguishes
  // notFound from unavailability, missing coordinates and ambiguous matches.
  const cache=new Map();
  const registryLookup=typeof ctx.registryLookup==='function'?address=>{if(!cache.has(address))cache.set(address,Promise.resolve().then(()=>ctx.registryLookup(address)));return cache.get(address);}:null;
  let diagnostics={status:'skipped',reviewed:0,changed:0,addressCorrected:0};let finalRows=rows;
  if(rows.length){
   const loaded=await loadModel();diagnostics.status=loaded.status;
   if(loaded.status==='active'){
    diagnostics={...diagnostics,...loaded.stats};
    try{
     const reviewed=[];
     for(const row of rows){
      // Preserve the established Packeta label and GPS lookup input verbatim.
      if(!hasCompleteFields(row)||row.source==='packeta'||/^\s*(?:packeta\s+)?z\s*[-–—]?\s*box\b/i.test(row.name||'')){reviewed.push(row);continue;}
      // The parser supplies known roles. No uncertain AI classification may
      // remove, merge, or invent stops. Registry lookup remains in Cleaner.
      const next=await loaded.ai.reviewRecord(loaded.model,row,registryLookup?{registryLookup}:{});
      if((row.name&&!next.name)||(row.address&&!next.address))throw Error('AI cleared a field');
      diagnostics.reviewed++;if(next.addressCorrection)diagnostics.addressCorrected++;
      if(next.name!==row.name||next.address!==row.address)diagnostics.changed++;
      reviewed.push(next);
     }
     finalRows=reviewed;
    }catch(_){diagnostics={status:'unavailable',reviewed:0,changed:0,addressCorrected:0};finalRows=rows;}
   }
  }
  const cleaned=await root.OCR2Cleaner.clean(finalRows,registryLookup?{...ctx,lookupAddress:registryLookup}:ctx);
  // Filter after page-overlap deduplication and AI correction, including
  // fallback OCR when the AI model is unavailable. No guessing missing fields.
  const complete=cleaned.filter(hasCompleteFields);
  return {rows:complete,issues,ignoredIncomplete:cleaned.length-complete.length,ai:diagnostics};
 }
 root.OCR2Pipeline={version:'0.1.3',process,hasCompleteFields};
})(globalThis);
