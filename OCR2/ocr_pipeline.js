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

 // AI can propose corrections, but the live Z-BOX register is the only
 // authority for identity. Never change a number, choose by fuzzy rank, or
 // overwrite a valid original with a different candidate.
 async function reviewPacketa(row,loaded,lookup){
  const base={...row,packetaVerified:false,packetaStrict:true};
  const num=s=>(String(s||'').match(/\d+/g)||[]).join('|');
  const variants=new Map();
  const add=(name,address)=>{
   if(!name||!address||num(address)!==num(row.address)||num(name)!==num(row.name))return;
   const k=name+'\n'+address;if(!variants.has(k))variants.set(k,{name,address});
  };
  if(loaded.status==='active'){
   const {ai,model}=loaded;
   try{
    const n=ai.cleanText(model,'N',row.name),a=ai.cleanText(model,'A',row.address);
    const names=[row.name,n.text,n.suggestion].filter(Boolean);
    const addresses=[row.address,a.text,a.suggestion,...ai.registryAddressCandidates(model,row.address)].filter(Boolean);
    const shop=row.name.match(/\s*(\([^)]*\))\s*$/)?.[1]||'';
    const nameAddress=name=>String(name).replace(/^Z-BOX\s+/i,'').replace(/\s*\([^)]*\)\s*$/,'').trim();
    const coherent=nameAddress(row.name)===row.address.trim();
    if(coherent){
     for(const address of addresses)add('Z-BOX '+address+(shop?' '+shop:''),address);
     for(const name of names)if(/^Z-BOX\s+/i.test(name)&&(!shop||name.endsWith(shop)))add(name,nameAddress(name));
    }else{
     for(const address of addresses)for(const name of names)
      if(root.OCR2Common.key(nameAddress(name))===root.OCR2Common.key(address))add(name,address);
    }
   }catch(_){}
  }
  try{
   const exact=await lookup(row);
   let match=exact;
   if(exact.status==='notFound'){
    const shop=/\s*\(([^)]*)\)\s*$/.exec(row.name);
    if(shop){
     const bare=await lookup({name:'Z-BOX '+row.address,address:row.address});
     const official=/\(([^)]*)\)\s*$/.exec(bare.box?.labelName||bare.box?.name||'');
     if(bare.status==='matched'&&!bare.near&&official){
      const a=root.OCR2Common.key(shop[1]),b=root.OCR2Common.key(official[1]);
      // Same length and exactly one letter wrong: not a missing or changed number.
      if(a.length>=4&&a.length===b.length&&num(a)===num(b)&&[...a].filter((c,i)=>c!==b[i]).length===1)match=bare;
     }
    }
   }
   if(match.status==='notFound'&&variants.size<=48){
    const hits=new Map();
    for(const v of variants.values()){
     if(v.name===row.name&&v.address===row.address)continue;
     const r=await lookup(v);
     if(r.status==='ambiguous')return base;
     if(r.status==='matched')hits.set(r.box.id,r);
    }
    if(hits.size===1){const candidate=[...hits.values()][0];if(!candidate.near)match=candidate;}
   }
   if(match.status!=='matched')return base;
   const canonicalName=match.box.labelName||match.box.name;
   const canonicalAddress=match.box.city+', '+match.box.street;
   // Do not turn a bare shared address into an implied specific shop.
   return {...base,name:canonicalName,address:canonicalAddress,packetaVerified:true,packetaNear:!!match.near,packetaBoxId:match.box.id,
    packetaChanged:row.name!==canonicalName||row.address!==canonicalAddress};
  }catch(_){return base;}
 }
 async function process(recognition,ctx={}){
  if(!recognition||!Array.isArray(recognition.pages))throw Error('Chýba výstup OCR.');
  const rows=[],issues=[];
  for(const page of recognition.pages){
   if(page.error||(!String(page.text||'').trim()&&!page.packetaProbeConfirmed)){issues.push(page.number);continue;}
   const detected=root.OCR2Detector.detect(page);
   // Only override the generic source after the cropped photo produced a real Z-BOX label.
   const source=detected==='toptrans'?detected:page.packetaProbeConfirmed?'packeta':detected;
   if(source==='generic'&&root.OCR2Packeta.scannerHint(page)){issues.push(page.number);continue;}
   const parser={toptrans:root.OCR2Toptrans,packeta:root.OCR2Packeta,generic:root.OCR2Generic}[source];
   let found=parser.parse(page,ctx);if(!found.length&&source!=='generic'&&source!=='packeta')found=root.OCR2Generic.parse(page,ctx);if(!found.length)issues.push(page.number);rows.push(...found);
   if(source==='packeta')for(const alt of page.packetaRetries||[])rows.push(...parser.parse(alt,ctx).map(r=>({...r,packetaRetry:true})));
  }
  // One import-local cache, no persistence. The strict callback distinguishes
  // notFound from unavailability, missing coordinates and ambiguous matches.
  const cache=new Map();
  const registryLookup=typeof ctx.registryLookup==='function'?address=>{if(!cache.has(address))cache.set(address,Promise.resolve().then(()=>ctx.registryLookup(address)));return cache.get(address);}:null;
  // Populate the unique-address cache in windows. Packeta uses its own exact GPS register.
  if(registryLookup){
   const addresses=[...new Set(rows.filter(r=>hasCompleteFields(r)&&r.source!=='packeta'&&!/^\s*(?:packeta\s+)?z\s*[-–—]?\s*box\b/i.test(r.name||'')).map(r=>r.address))];
   for(let i=0;i<addresses.length;i+=40)await Promise.allSettled(addresses.slice(i,i+40).map(registryLookup));
  }
  let diagnostics={status:'skipped',reviewed:0,changed:0,addressCorrected:0};let finalRows=rows;
  let loaded={status:'unavailable'};
  if(rows.length){
   loaded=await loadModel();diagnostics.status=loaded.status;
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
  const packeta={reviewed:0,verified:0,changed:0,near:0,unverified:0,ai:loaded.status,unique:0,duplicates:0,unresolved:[],recoveredPages:[]};
  if(finalRows.some(r=>r.source==='packeta')){
   let registry=null;
   try{registry=await root.PacketaZboxLookup.loadRegistry(false);}catch(_){}
   const lookup=row=>registry?root.PacketaZboxLookup.matchOCR(row,registry):{status:'unavailable'};
   const reviewed=[];
   for(const row of finalRows){
    if(row.source!=='packeta'){reviewed.push(row);continue;}
    let r;
    if(row.packetaAlternatives?.length){
     // Treat the competing numbers as one physical OCR row, not as two
     // stops. All candidates were read from the photograph, never invented.
     const choices=[row,...row.packetaAlternatives];
     const hits=new Map();
     let uncertain=false;
     for(const choice of choices){
      let exact;try{exact=await lookup(choice);}catch(_){uncertain=true;continue;}
      if(exact.status==='ambiguous'||exact.status==='unavailable')uncertain=true;
      if(exact.status==='matched')hits.set(exact.box.id,{choice,exact});
     }
     if(hits.size===1&&!uncertain){
      const {choice,exact}=hits.values().next().value;
      r=await reviewPacketa({...row,name:choice.name,address:choice.address},loaded,lookup);
      // A near-name collision must never be auto-selected from alternatives.
      if(exact.near||!r.packetaVerified)r=null;
     }
     if(!r){
      for(const choice of choices)if(choice.address)packeta.unresolved.push({page:row.page,name:choice.name,address:choice.address});
      continue;
     }
    }else r=await reviewPacketa(row,loaded,lookup);
    if(!r.packetaVerified){
     if(r.address)packeta.unresolved.push({page:r.page,name:r.name,address:r.address});
     if(row.packetaRetry||! /\d/.test(r.address||''))continue;
    }
    packeta.reviewed++;
    if(r.packetaVerified){packeta.verified++;if(r.packetaChanged)packeta.changed++;if(r.packetaNear)packeta.near++;}
    else packeta.unverified++;
    reviewed.push(r);
   }
   const seenBox=new Set();
   const recovered=new Set(reviewed.filter(r=>r.packetaVerified&&r.packetaRetry&&issues.includes(r.page)).map(r=>r.page));
   packeta.recoveredPages=[...recovered];
   for(let i=issues.length-1;i>=0;i--)if(recovered.has(issues[i]))issues.splice(i,1);
   finalRows=reviewed.filter(r=>{if(!r.packetaBoxId)return true;if(seenBox.has(r.packetaBoxId))return false;seenBox.add(r.packetaBoxId);return true;});
  }
  const cleaned=await root.OCR2Cleaner.clean(finalRows,registryLookup?{...ctx,lookupAddress:registryLookup}:ctx);
  // Filter after page-overlap deduplication and AI correction, including
  // fallback OCR when the AI model is unavailable. No guessing missing fields.
  for(const r of cleaned)if(r.source==='packeta')r.addressStatus=r.packetaVerified&&!r.packetaNear?'ok':'check';
  const complete=cleaned.filter(hasCompleteFields);
  const boxes=complete.filter(r=>r.source==='packeta'&&r.packetaVerified);
  packeta.unique=boxes.length;packeta.duplicates=Math.max(0,packeta.verified-boxes.length);
  packeta.uniqueChanged=boxes.filter(r=>r.packetaChanged).length;packeta.uniqueNear=boxes.filter(r=>r.packetaNear).length;
  packeta.unresolved=packeta.unresolved.filter((r,i,all)=>all.findIndex(x=>x.page===r.page&&x.name===r.name&&x.address===r.address)===i);
  return {rows:complete,issues,ignoredIncomplete:cleaned.length-complete.length,ai:diagnostics,packeta};
 }
 root.OCR2Pipeline={version:'0.1.7',process,hasCompleteFields};
})(globalThis);
