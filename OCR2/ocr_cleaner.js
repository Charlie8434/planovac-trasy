/* Conservative data cleaning + local register interface, no training or storage. */
(function(root){
 const C=root.OCR2Common;
 function editOne(a,b){if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,d=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++d>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++;}}return d+(i<a.length||j<b.length?1:0)<=1;}
 // The national lookup already requires a single exact locality/street/number match.
 // Its official formatted label can include an extra orientation number or locality part.
 // Never infer correctness from string equality alone; accept only a precise registry point.
 async function verifyAddress(address,ctx={}){
  const result={address:String(address??''),addressStatus:'check'};
  if(!result.address.trim()||typeof ctx.lookupAddress!=='function')return result;
  try{
   const match=await ctx.lookupAddress(result.address);
   if(!match||match.registryAmbiguous||match.partialMatch||match.approx!==false||!(match.registryOnline===true&&['SK','CZ','AT','PL'].includes(match.registryCountry)&&Number.isFinite(match.lat)&&Number.isFinite(match.lon)||match.source==='Register adries SR'&&Number.isFinite(match.lat)&&Number.isFinite(match.lon)&&match.lat>=47&&match.lat<=50&&match.lon>=16&&match.lon<=23)||!String(match.formattedAddress||'').trim())return result;
   // Keep the user's valid alternative spelling/number rather than silently modifying it.
   if(C.key(match.formattedAddress)===C.key(result.address))result.address=match.formattedAddress;
   result.addressStatus='ok';
  }catch(_){}
  return result;
 }
 async function clean(rows,ctx={}){
  const normalized=rows.map(r=>({...r,name:C.clean(r.name),address:C.clean(r.address).replace(/\s*,\s*,+/g,',').replace(/\s*\/\s*/g,'/')})).filter(r=>r.name||r.address);
  const seen=new Set(),out=[];
  for(const r of normalized){
   const n=C.key(r.name),a=C.key(r.address);
   // The photos can be supplied out of order. An exact normalized TOPTRANS
   // name with a unique complete address on a different photo explains a
   // clipped name-only entry. Do not discard it if several addresses exist.
   if(!a&&n&&r.source==='toptrans'){
    const full=normalized.filter(x=>x.source===r.source&&C.key(x.name)===n&&C.key(x.address));
    const addresses=new Set(full.map(x=>C.key(x.address)));
    if(addresses.size===1&&full.some(x=>x.page!==r.page))continue;
   }
   // Keep the existing narrowly scoped adjacent-page correction for other
   // sources and for a one-character OCR difference on adjacent photos.
   // Never apply approximate matching to a TOPTRANS exact-name ambiguity.
   if(!a&&n&&r.source!=='toptrans'&&normalized.some(x=>x.source===r.source&&x.address&&Math.abs(x.page-r.page)<=1&&(C.key(x.name)===n||(n.length>=10&&x.page!==r.page&&editOne(C.key(x.name),n)))))continue;
   if(!a&&n.length>=10&&r.source==='toptrans'&&!normalized.some(x=>x.source===r.source&&C.key(x.name)===n&&C.key(x.address))){
    const near=normalized.filter(x=>x.source===r.source&&C.key(x.address)&&Math.abs(x.page-r.page)===1&&editOne(C.key(x.name),n));
    const identities=new Set(near.map(x=>C.key(x.name)+'|'+C.key(x.address)));
    if(identities.size===1)continue;
   }
   const k=r.source+'|'+n+'|'+a;if(seen.has(k))continue;seen.add(k);
   r.addressStatus='check';
   if(r.address&&r.source!=='packeta')Object.assign(r,await verifyAddress(r.address,ctx));
   out.push(r);ctx.onProgress?.(out.length/Math.max(1,normalized.length));
  }
  return out;
 }
 root.OCR2Cleaner={version:'0.1.3',clean,verifyAddress};
})(globalThis);
