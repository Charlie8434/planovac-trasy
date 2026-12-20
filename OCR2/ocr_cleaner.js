/* Conservative data cleaning + local register interface, no training or storage. */
(function(root){
 const C=root.OCR2Common;
 function editOne(a,b){if(Math.abs(a.length-b.length)>1)return false;let i=0,j=0,d=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++d>1)return false;if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++;}}return d+(i<a.length||j<b.length?1:0)<=1;}
 async function clean(rows,ctx={}){
  const normalized=rows.map(r=>({...r,name:C.clean(r.name),address:C.clean(r.address).replace(/\s*,\s*,+/g,',').replace(/\s*\/\s*/g,'/')})).filter(r=>r.name||r.address);
  const seen=new Set(),out=[];
  for(const r of normalized){
   const n=C.key(r.name),a=C.key(r.address);
   // Partial end-of-page repeats only, never merge different complete addresses.
   if(!a&&normalized.some(x=>x.source===r.source&&x.address&&Math.abs(x.page-r.page)<=1&&(C.key(x.name)===n||(n.length>=10&&x.page!==r.page&&editOne(C.key(x.name),n)))))continue;
   const k=r.source+'|'+n+'|'+a;if(seen.has(k))continue;seen.add(k);
   r.addressStatus='check';
   if(r.address&&r.source!=='packeta'&&ctx.lookupAddress){
    try{const match=await ctx.lookupAddress(r.address);if(match&&!match.registryAmbiguous&&match.formattedAddress){
      if(C.key(match.formattedAddress)===C.key(r.address)){r.address=match.formattedAddress;r.addressStatus='ok';}
      else r.addressStatus='check';
    }}catch(_){}
   }
   out.push(r);ctx.onProgress?.(out.length/Math.max(1,normalized.length));
  }
  return out;
 }
 root.OCR2Cleaner={clean};
})(globalThis);
