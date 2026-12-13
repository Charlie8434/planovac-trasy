/* TOPTRANS OCR module – version 0.4.3
 * Extracted from Plánovač trás 2.1.16; parser improved after seven-photo field test.
   TOPTRANS parser update: resilient customer blocks, multi-line names and page-safe parsing.
   Dependencies used by the parser (uid, cleanAddress, correctKnownLocalityOCR)
   remain provided by the main application. */
(function(global){
'use strict';
async function loadTesseract(){
 if(global.OCREngine && typeof global.OCREngine.getTesseract==='function') return global.OCREngine.getTesseract();
 throw new Error('Chýba spoločné OCR jadro. Načítaj OCR/ocr_engine.js pred TOPTRANS modulom.');
}
function cleanOCRLine(value){
 let s=String(value||'').normalize('NFKC').replace(/\s+/g,' ').trim();
 // Remove common OCR artifacts around text, including tilde-like marks and
 // stray control/icon characters, without stripping normal address punctuation.
 s=s.replace(/[~〜～^`´¨˙·•▪■□◆◇※©®™_]+/g,' ');
 s=s.replace(/^[^A-Za-z0-9À-ž]+/u,'').replace(/[^A-Za-z0-9À-ž.,:/()\-+&'’"№\s]+$/u,'');
 s=s.replace(/[ \t]+([,.:])/g,'$1').replace(/([,.:]){2,}/g,'$1');
 // Green checkmarks and their OCR fragments are outside the address column.
 // Remove only detached one/two-letter uppercase tails, never attached house suffixes.
 s=s.replace(/\s+(?:\(?GZ\)?|\(?GY\)?|\(?ZG\)?|\(?MA\)?|[A-Z]|\(V\/?|\(?V\/?\))$/,'');
 s=s.replace(/\s+/g,' ').trim();
 // A line made only of punctuation/icons is not useful OCR content.
 if(!/[A-Za-zÀ-ž0-9]/u.test(s))return '';
 return s;
}
function loadOCRImage(file){
 return new Promise(async (resolve,reject)=>{
  const details=' ('+(file.name||'fotografia')+')';
  const fail=()=>reject(new Error('Obrázok sa nedá dekódovať'+details));
  if(file&&file.dataUrl){
   const img=new Image();
   img.onload=()=>resolve(img);
   img.onerror=fail;
   img.src=file.dataUrl;
   return;
  }
  // First try the Android/browser native image decoder. This can handle
  // gallery-provider files that fail when assigned directly to an <img>.
  if(typeof createImageBitmap==='function'){
   try{
    const bitmap=await createImageBitmap(file);
    const canvas=document.createElement('canvas');
    canvas.width=bitmap.width;
    canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d');
    if(!ctx){bitmap.close&&bitmap.close();throw new Error('Canvas context unavailable')}
    ctx.drawImage(bitmap,0,0);
    bitmap.close&&bitmap.close();
    resolve(canvas);
    return;
   }catch(e){
    console.warn('createImageBitmap failed; trying Image/FileReader fallback:',e);
   }
  }
  const img=new Image();
  let objectUrl=null,finished=false;
  const cleanup=()=>{if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null}};
  const done=()=>{if(finished)return;finished=true;cleanup();resolve(img)};
  const failImage=()=>{if(finished)return;finished=true;cleanup();fail()};
  img.onload=done;
  img.onerror=()=>{
   cleanup();
   const reader=new FileReader();
   reader.onload=()=>{
    img.onload=done;
    img.onerror=failImage;
    img.src=String(reader.result||'');
   };
   reader.onerror=failImage;
   try{reader.readAsDataURL(file)}catch(e){failImage()}
  };
  try{objectUrl=URL.createObjectURL(file);img.src=objectUrl}catch(e){
   const reader=new FileReader();
   reader.onload=()=>{img.onload=done;img.onerror=failImage;img.src=String(reader.result||'')};
   reader.onerror=failImage;
   try{reader.readAsDataURL(file)}catch(err){failImage()}
  }
 });
}
function preprocessOCRImage(source){
 const sw=source.naturalWidth||source.width,sh=source.naturalHeight||source.height;
 if(!sw||!sh)throw new Error('Fotografia nemá platné rozmery');
 const base=document.createElement('canvas');base.width=sw;base.height=sh;
 const bctx=base.getContext('2d',{willReadFrequently:true});bctx.drawImage(source,0,0,sw,sh);
 const pixels=bctx.getImageData(0,0,sw,sh).data;
 // Detect the bright display area in a photo of the scanner/tablet.
 // Use row/column occupancy so dark surroundings are cropped away without
 // relying on fixed device dimensions.
 const rowHits=new Uint32Array(sh),colHits=new Uint32Array(sw);
 const x0=Math.floor(sw*.04),x1=Math.ceil(sw*.96),y0=Math.floor(sh*.02),y1=Math.ceil(sh*.98);
 const step=Math.max(2,Math.floor(Math.min(sw,sh)/700));
 for(let y=y0;y<y1;y+=step){
  for(let x=x0;x<x1;x+=step){
   const k=(y*sw+x)*4,r=pixels[k],g=pixels[k+1],b=pixels[k+2];
   const lum=.299*r+.587*g+.114*b;
   if(lum>62){
    rowHits[y]+=step;
    colHits[x]+=step;
   }
  }
 }
 let top=-1,bottom=-1,left=-1,right=-1;
 const rowNeed=(x1-x0)*.17,colNeed=(y1-y0)*.20;
 for(let y=y0;y<y1;y++)if(rowHits[y]>=rowNeed){if(top<0)top=y;bottom=y}
 for(let x=x0;x<x1;x++)if(colHits[x]>=colNeed){if(left<0)left=x;right=x}
 // Only crop when a clearly dominant display-like rectangle was detected.
 if(left>=0&&top>=0&&(right-left)>sw*.24&&(bottom-top)>sh*.42){
  const padX=Math.round((right-left)*.025),padY=Math.round((bottom-top)*.012);
  left=Math.max(0,left-padX);right=Math.min(sw,right+padX);
  top=Math.max(0,top-padY);bottom=Math.min(sh,bottom+padY);
 }else{left=0;top=0;right=sw-1;bottom=sh-1}
 const cw=right-left+1,ch=bottom-top+1;
 const scale=Math.min(1.8,2200/Math.max(cw,ch));
 const out=document.createElement('canvas');
 out.width=Math.max(1,Math.round(cw*scale));out.height=Math.max(1,Math.round(ch*scale));
 const ctx=out.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(base,left,top,cw,ch,0,0,out.width,out.height);
 const image=ctx.getImageData(0,0,out.width,out.height),d=image.data;
 // Grayscale + moderate contrast; preserve antialiasing rather than hard
 // thresholding, which can destroy small characters and diacritics.
 for(let i=0;i<d.length;i+=4){
  const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2];
  const v=Math.max(0,Math.min(255,(gray-128)*1.32+128));
  d[i]=d[i+1]=d[i+2]=v;
 }
 ctx.putImageData(image,0,0);
 return out;
}
function splitToptransBlocks(img){const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,scale=Math.min(1,900/w),cw=Math.max(1,Math.round(w*scale)),ch=Math.max(1,Math.round(h*scale)),c=document.createElement('canvas');c.width=cw;c.height=ch;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,cw,ch);const data=ctx.getImageData(0,0,cw,ch).data;let lines=[];for(let y=Math.floor(ch*.08);y<Math.floor(ch*.94);y++){let dark=0;for(let x=Math.floor(cw*.08);x<Math.floor(cw*.92);x++){let k=(y*cw+x)*4,lum=(data[k]*.299+data[k+1]*.587+data[k+2]*.114);if(lum<105)dark++}if(dark/(cw*.84)>.58)lines.push(y)}let runs=[];for(let y of lines){let last=runs[runs.length-1];if(last&&y-last[1]<=3)last[1]=y;else runs.push([y,y])}let cuts=runs.filter(r=>r[1]-r[0]<=5).map(r=>Math.round((r[0]+r[1])/2)/scale);let bounds=[Math.round(h*.08),...cuts.filter(y=>y>h*.1&&y<h*.93),Math.round(h*.94)];bounds=bounds.filter((v,i)=>!i||v-bounds[i-1]>h*.035);let out=[];for(let i=0;i<bounds.length-1;i++){let top=Math.max(0,bounds[i]-8),bottom=Math.min(h,bounds[i+1]+8);if(bottom-top<h*.055)continue;let crop=document.createElement('canvas');crop.width=w;crop.height=bottom-top;crop.getContext('2d').drawImage(img,0,top,w,bottom-top,0,0,w,bottom-top);out.push(crop)}return out.length>=2?out:[img]}
function cleanAddressOCR(value){
 let s=cleanOCRLine(value);
 // A small number of photos produce a detached badge fragment before the
 // locality (e.g. "Bl Dolný Kubín..."). Remove it only before known
 // locality names; do not touch genuine street or house-number content.
 s=s.replace(/^(?:(?:bl|b1)|[Il1])\s+(?=(?:doln|orav|medzibrod|vy[sš]n|p[aá]rnic|terchov|z[aá]zriv|veli[cč]n|istebn|pribi))/iu,'');
 // Mobile photos often produce a detached glyph after the house number.
 s=s.replace(/\s+(?:&|[|¦]+|GZ|GY|ZG|MA|VZ|\(m\)?|\(?VZ\)?)\s*$/iu,'').trim();
 s=s.replace(/(^|\s)[()[\]](?=\s|$)/g,' ').replace(/[\s(\[]+$/g,'').trim();
 s=s.replace(/[\s,;:]+$/,'').trim();
 return s;
}
function cleanToptransName(value){
 let s=cleanOCRLine(value);
 // Remove an isolated leading OCR stroke before a capitalized customer name;
 // normal names such as Irena remain unchanged.
 s=s.replace(/^[Il1]\s+(?=[A-ZÀ-Ž0-9])/u,'');
 s=s.replace(/\bs\.r\.\s*(?:0|o)\.?$/iu,'s.r.o.');
 return s;
}
function makeThresholdVariant(source){
 const w=source.width,h=source.height;
 const out=document.createElement('canvas');out.width=w;out.height=h;
 const ctx=out.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);
 const image=ctx.getImageData(0,0,w,h),d=image.data,hist=new Uint32Array(256);let total=0,sum=0;
 for(let i=0;i<d.length;i+=4){const g=Math.max(0,Math.min(255,Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2])));hist[g]++;total++;sum+=g;}
 let sumB=0,wB=0,best=-1,threshold=150;
 for(let t=0;t<256;t++){wB+=hist[t];if(!wB)continue;const wF=total-wB;if(!wF)break;sumB+=t*hist[t];const mB=sumB/wB,mF=(sum-sumB)/wF;const between=wB*wF*(mB-mF)*(mB-mF);if(between>best){best=between;threshold=t;}}
 // Keep a little gray around the Otsu threshold to avoid erasing thin diacritics.
 threshold=Math.max(105,Math.min(205,threshold));
 for(let i=0;i<d.length;i+=4){const g=.299*d[i]+.587*d[i+1]+.114*d[i+2];const v=g>threshold?255:(g>threshold-18?105:0);d[i]=d[i+1]=d[i+2]=v;}
 ctx.putImageData(image,0,0);return out;
}
function parseToptransOCR(raw, pageBoldHints){
 const source=String(raw||'');
 const chunks=source.split(/(?=^###\s*STRANA\s+\d+\s*###\s*$)/im);
 const pages=[];let pageIndex=0;
 for(const chunk of chunks){
  const page=chunk.replace(/^###\s*STRANA\s+\d+\s*###\s*/im,'').trim();
  if(page)pages.push(parseToptransOCRPage(page, Array.isArray(pageBoldHints)?pageBoldHints[pageIndex++]||[]:[]));
 }
 const combined=[],seen=new Map();
 for(const rows of pages.length?pages:[parseToptransOCRPage(source, Array.isArray(pageBoldHints)?pageBoldHints[0]||[]:[])]){
  for(const row of rows){
   const nameKey=normaliseDuplicateKey(row.name,'name');
   const addressKey=normaliseDuplicateKey(row.address,'address').replace(/\b(?:g|gz|ma|gy|gz|a|v)\b$/,'').trim();
   // TOPTRANS photo overlaps can produce the same customer twice with a
   // truncated address on one page. Merge only when the customer name is
   // identical and the shorter address is a literal fragment of the longer
   // one; keep two complete, conflicting addresses as separate records.
   const sameNamePartial=combined.find(x=>{
    const existingName=normaliseDuplicateKey(x.name,'name');
    const incomingName=nameKey;
    const sameName=existingName===incomingName ||
      stripToptransLeadingNoise(existingName)===stripToptransLeadingNoise(incomingName);
    return sameName && (
      addressesAreOverlappingPartial(x.address,row.address) ||
      addressesHaveSameIdentity(x.address,row.address)
    );
   });
   if(sameNamePartial){
    // Prefer the clean customer heading when another photo contains a noisy
    // leading OCR fragment (for example "NE MABKA" versus "MABKA").
    const oldName=normaliseDuplicateKey(sameNamePartial.name,'name');
    if(stripToptransLeadingNoise(oldName)!==oldName && stripToptransLeadingNoise(nameKey)===nameKey){
     sameNamePartial.name=row.name;
    }
    if(row.address && (!sameNamePartial.address || (sameNamePartial.addressStatus!=='ok' && row.addressStatus==='ok'))){
     sameNamePartial.address=row.address;
     sameNamePartial.addressStatus=row.addressStatus;
    }
    continue;
   }
   // In this scanner font, the leading letters "NE" can be noise before
   // MABKA. Collapse that variant only when the complete address is equal.
   const sameAddressNameNoise=combined.find(x=>
    normaliseDuplicateKey(x.address,'address')===addressKey && addressKey &&
    (stripToptransLeadingNoise(normaliseDuplicateKey(x.name,'name'))===nameKey ||
     stripToptransLeadingNoise(nameKey)===normaliseDuplicateKey(x.name,'name'))
   );
   if(sameAddressNameNoise){
    if(stripToptransLeadingNoise(normaliseDuplicateKey(sameAddressNameNoise.name,'name'))===nameKey)sameAddressNameNoise.name=row.name;
    continue;
   }
   // A screen capture can begin/end halfway through a customer card. If the
   // next photo repeats the same heading with its address, enrich the partial
   // record instead of importing it twice.
   const priorPartial=combined.find(x=>normaliseDuplicateKey(x.name,'name')===nameKey&&!x.address&&row.address);
   if(priorPartial){priorPartial.address=row.address;priorPartial.addressStatus=row.addressStatus;continue;}
   if(!row.address){
    const priorComplete=combined.find(x=>normaliseDuplicateKey(x.name,'name')===nameKey&&x.address);
    if(priorComplete)continue;
   }
   const key=nameKey+'|'+addressKey;
   if(!seen.has(key)){seen.set(key,row);combined.push(row);}
  }
 }
 return combined;
}
function stripToptransLeadingNoise(value){
 return String(value||'').replace(/^(?:ne|[il1])\s+/,'').trim();
}
// Compare a complete address independently of OCR word order and punctuation.
// A merge is allowed only when both rows have the same house number and the
// same locality/street token set. This handles SELECT's reversed wrapped line
// and MABKA's spacing/leading-glyph variants without merging nearby customers.
function addressIdentity(value){
 const key=normaliseDuplicateKey(cleanAddressOCR(value),'address');
 if(!key)return null;
 const numbers=key.match(/\b\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?\b/gi)||[];
 if(!numbers.length)return null;
 const house=numbers[numbers.length-1].replace(/\s+/g,'');
 const tokens=key.replace(/\b\d+[a-z]?(?:\s*\/\s*\d+[a-z]?)?\b/gi,' ')
   .split(/\s+/).filter(t=>t.length>1).sort();
 return {house,tokens,signature:house+'|'+tokens.join(' ')};
}
function addressesHaveSameIdentity(a,b){
 const aa=addressIdentity(a),bb=addressIdentity(b);
 return !!aa&&!!bb&&aa.signature===bb.signature;
}
function addressesAreOverlappingPartial(a,b){
 const ka=normaliseDuplicateKey(a,'address'),kb=normaliseDuplicateKey(b,'address');
 if(!ka||!kb||ka===kb)return !!ka&&!!kb;
 const shorter=ka.length<=kb.length?ka:kb;
 const longer=ka.length<=kb.length?kb:ka;
 // A partial address must be a whole-word prefix/substring and must not
 // itself contain a house number; this avoids merging two complete addresses.
 const hasHouseNumber=/\b\d+[a-z]?(?:\/\d+[a-z]?)?\s*$/i.test(shorter);
 return !hasHouseNumber && shorter.length>=10 && longer.includes(shorter);
}
function normaliseDuplicateKey(value, kind){
 let raw=String(value||'').normalize('NFKC').trim();
 // The first MABKA card in the field sample was read as "I MABKA" and its
 // address as "Bl Dolný Kubín...". Treat these detached OCR fragments as
 // noise for matching only; do not remove legitimate initials inside names.
 if(kind==='name'){
  raw=raw.replace(/^[Il1]\s+(?=[A-ZÀ-Ž0-9])/u,'');
 }else if(kind==='address'){
  raw=raw.replace(/^(?:bl|b1|[Il1])\s+(?=(?:doln|orav|medzibrod|vy[sš]n|p[aá]rnic|terchov|z[aá]zriv|veli[cč]n|istebn|pribi))/iu,'');
 }
 return raw.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('sk')
  .replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ')
  .replace(/\b([a-z])\s+(?=[a-z]\b)/g,'$1')
  .replace(/\bs r 0\b/g,'s r o');
}
function parseToptransOCRPage(raw, boldLineIndexes){
 const lines=String(raw||'').split(/\r?\n/).map(cleanOCRLine).filter(Boolean);
 const boldLines=new Set(Array.isArray(boldLineIndexes)?boldLineIndexes:[]);
 // TOPTRANS uses bold type for the customer heading. Counter variants include
 // the common OCR loss of the leading zero (e.g. 2/2 instead of 0/2/2).
 const startRe=/^(.*?)\s*[\[\(]?\s*(?:\d+\s*\/\s*\d+\s*\/\s*\d+|\/\s*\d+\s*\/\s*\d+|\d+\s*\/\s*\d+)\s*[\]\)]?\s*$/;
 const isLogistics=s=>/^(?:po[cč]et\s*pl|dobierk|sk[eé]novat|uzavrie[tť]|zoradi[tť]\s+pod[lľ]a|na\s+cest[eé]|vytvoren[aá]|rs\d+)/i.test(s)
  || /\b(?:po[cč]et\s*pl|dobierk(?:y|a)?\s*[:：]?\s*(?:áno|ano|nie|yes|no))\b/i.test(s)
  || /^\d{1,2}:\d{2}\b/.test(s)
  || /^\d+\s*\/\s*\d+\s*\/\s*\d+\s*(?:\([^)]*\))?$/i.test(s)
  || /\bRS\d{6,}\b/i.test(s)
  || /\b\d{1,2}\.\d{1,2}\.\d{4}\b/.test(s);
 const isAddress=s=>{
  if(!s||startRe.test(s)||isLogistics(s))return false;
  if(!s.includes(','))return false;
  const parts=s.split(',').map(x=>x.trim());
  const left=parts[0],right=parts.slice(1).filter(Boolean).join(' ');
  if(parts.length<2)return false;
  if(/\d/.test(s))return true;
  // Without a house number, accept only a recognizable locality prefix.
  // This prevents recipient lines such as "A Pucikova, Denisa" from
  // being mistaken for an address.
  return /(?:doln[yý]\s*k[uú]b[ií]n|oravsk[aá]\s+poruba|medzibrodie|v[yý]sn[yý]\s*k[uú]b[ií]n|p[aá]rnica|terchov[aá]|z[aá]zriv[aá]|veli[cč]n[aá]|istebn[eé]|pribi[sš])/i.test(left);
 };
 const isAddressLead=s=>!!s && !isNoise(s) && s.includes(',') && /(?:doln[yý]\s*k[uú]b[ií]n|oravsk[aá]\s+poruba|medzibrodie|v[yý]sn[yý]\s*k[uú]b[ií]n|p[aá]rnica|terchov[aá]|z[aá]zriv[aá]|veli[cč]n[aá]|istebn[eé]|pribi[sš])/i.test(s.split(',')[0]) && !/\d/.test(s);
 const isNoise=s=>!s||isLogistics(s)||/^(?:###\s*STRANA|strana\b|zoradi[tť]\s+pod[lľ]a|[\d:]+\s*)$/i.test(s)
  || /^\d{1,2}:\d{2}\b/.test(s) || /^RS\d{5,}/i.test(s)
  || /^[^A-Za-zÀ-ž0-9]*$/u.test(s)
  || /^(?:tab\s*p\d+|sk[eé]novat|uzavrie[tť])\b/i.test(s);
 const isNameContinuation=s=>{
  if(!s||s.length>90||isNoise(s)||isAddress(s)||s.includes(',')||/\d/.test(s))return false;
  if(/^(?:s\.?\s*r\.?\s*o\.?|a\.?\s*s\.?)$/i.test(s))return true;
  // A lower-case continuation commonly completes long company/institution names.
  return s===s.toLocaleLowerCase('sk') && !/[.]/.test(s) && /[a-zá-ž]{3}/i.test(s) && s.split(/\s+/).length<=6;
 };
 const starts=[];
 for(let i=0;i<lines.length;i++){
  const m=startRe.exec(lines[i]);
  if(!m)continue;
  let name=cleanToptransName(m[1].replace(/^[«‹<c]+/i,'').replace(/[»›>]+$/,'').replace(/[\/\s]+$/,'').trim());
  name=name.replace(/^A\s+(?=[a-zá-ž].*\bs\.?\s*r\.?\s*o\.?$)/i,'');
  if(name.length>=2&&!isNoise(name)&&!isAddress(name)&&!/^\d/.test(name))starts.push({index:i,name,kind:'counter'});
 }
 // TOPTRANS customer headings are printed in bold. A bold line is a strong
 // heading candidate even when the counter is missing or unreadable. Commas
 // and colons are valid in company/branch names (e.g. HAGARD: HAL, Pobočka...).
 for(let i=0;i<lines.length;i++){
  if(!boldLines.has(i)||starts.some(x=>x.index===i))continue;
  const candidate=lines[i];
  if(isNoise(candidate)||isAddress(candidate)||/^\d/.test(candidate)||candidate.length<2||candidate.length>110)continue;
  if(/^(?:po[cč]et\s*pl|dobierk)/i.test(candidate))continue;
  starts.push({index:i,name:cleanToptransName(candidate),kind:'bold'});
 }
 // A weak heading without the x/y counter is accepted only when a clear
 // address follows before the next strong heading. COD is deliberately not
 // required: the scanner may omit or garble that field in OCR.
 for(let i=0;i<lines.length;i++){
  if(starts.some(x=>x.index===i))continue;
  const previousStrong=starts.filter(x=>x.index<i).sort((a,b)=>b.index-a.index)[0];
  if(previousStrong && !lines.slice(previousStrong.index+1,i).some(isAddress))continue;
  const candidate=lines[i];
  if(isNoise(candidate)||isAddress(candidate)||/^\d/.test(candidate)||candidate.length<3||candidate.length>90||candidate.includes(',')||/[:;]$/.test(candidate))continue;
  if(!/\s/.test(candidate)&&!/(?:s\.?\s*r\.?\s*o\.?|a\.?\s*s\.?)/i.test(candidate))continue;
  const next=starts.filter(x=>x.index>i).reduce((n,x)=>Math.min(n,x.index),lines.length);
  if(lines.slice(i+1,Math.min(next,i+7)).some(isAddress))starts.push({index:i,name:candidate});
 }
 starts.sort((a,b)=>a.index-b.index);
 const rows=[];
 for(let si=0;si<starts.length;si++){
  const current=starts[si],stop=starts[si+1]?starts[si+1].index:lines.length;
  const block=lines.slice(current.index+1,stop);
  let addressIndex=block.findIndex(isAddress);
  let addressPrefix='';
  // Some scanner photos split a street over two OCR lines. Accept a locality
  // lead (e.g. "Dolný Kubín, NÁMESTIE") and join the adjacent street/number
  // fragment, including the reverse visual order seen at a page boundary.
  if(addressIndex<0){
   const lead=block.findIndex(isAddressLead);
   if(lead>=0){
    const prev=lead>0?block[lead-1]:'';
    const next=block[lead+1]||'';
    if(prev && /\d/.test(prev) && !isNoise(prev)){addressIndex=lead;addressPrefix=prev;}
    else if(next && /\d/.test(next) && !isNoise(next)){addressIndex=lead;}
   }
  }
  // Keep a recognized customer even when OCR did not capture the address.
  // Mark it for manual review; never borrow data from the next block/page.
  if(addressIndex<0){
   if(current.name && !isNoise(current.name)){
    rows.push({id:'',name:current.name,address:'',addressStatus:'check',needsAddressCheck:true});
   }
   continue;
  }
  let name=cleanToptransName(current.name);
  let contact='';
  for(let i=0;i<addressIndex;i++){
   const line=block[i];
   if(isNoise(line)||/^\s*[,.;:-]+\s*$/.test(line))continue;
   if(isNameContinuation(line)){
    const a=normaliseDuplicateKey(name),b=normaliseDuplicateKey(line);
    if(!a.includes(b))name=cleanOCRLine(name+' '+line);
   }else if(!contact){
    contact=line.replace(/^[,;:\s]+|[,;:\s]+$/g,'').trim();
   }
  }
  const addressParts=[];
  if(addressPrefix)addressParts.push(addressPrefix.replace(/[:;]+$/,'').trim());
  addressParts.push(block[addressIndex]);
  // Some scanner addresses wrap the locality and street/house number onto
  // consecutive lines. Join only a directly following address-like line.
  for(let j=addressIndex+1;j<block.length&&addressParts.length<3;j++){
   const line=block[j];
   if(/^\d{1,5}[A-Za-z]?$/.test(line) && !/\d/.test(addressParts.join(' '))){addressParts.push(line);continue;}
   if(isNoise(line))continue;
   if(isAddress(line)){addressParts.push(line);continue;}
   if(addressParts.length===1 && !/\d/.test(addressParts[0]) && /\d/.test(line) && !/dobierk|po[cč]et\s*pl/i.test(line)){
    addressParts.push(line);continue;
   }
   break;
  }
  let address=cleanAddressOCR(addressParts.join(' '));
  address=address.replace(/\s+G(?=\s+\d)/g,'');
  address=address.replace(/^NI\s+(?=(?:doln[yý]\s*k[uú]b[ií]n|oravsk[aá]|p[aá]rnica|terchov[aá]|z[aá]zriv[aá]|veli[cč]n[aá]|istebn[eé]|pribi[sš]))/i,'');
  try{if(typeof cleanAddress==='function')address=cleanAddress(address)||address;}catch(e){}
  address=cleanAddressOCR(address);
  try{if(typeof correctKnownLocalityOCR==='function')address=correctKnownLocalityOCR(address)||address;}catch(e){}
  if(!name||!address||isNoise(name)||isNoise(address))continue;
  if(/\b\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\b/.test(address)||/\bRS\d{6,}\b/i.test(address))continue;
  // Logistics fields (parcel count and COD) are intentionally not interpreted.
  const addressHasHouseNumber=/\b\d+[a-zA-Z]?(?:\/\d+[a-zA-Z]?)?\s*[.,;:)]*\s*$/.test(cleanAddressOCR(address));
  rows.push({id:typeof uid==='function'?uid():('tt-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8)),name,address,
   packages:'',hasCod:false,type:'dorucenie',done:false,retry:false,contact,
   addressStatus:addressHasHouseNumber?'ok':'check',needsAddressCheck:!addressHasHouseNumber});
 }
 // Deduplicate only when BOTH the customer name and the complete address match.
 const unique=[],seen=new Set();
 for(const row of rows){
  const key=normaliseDuplicateKey(row.name,'name')+'|'+normaliseDuplicateKey(row.address,'address');
  if(seen.has(key))continue;
  seen.add(key);unique.push(row);
 }
 return unique;
}


function detectBoldLineIndexes(data, image){
 // Tesseract's plain text drops font weight. Estimate stroke thickness directly
 // from each OCR line crop: bold glyphs retain a larger share of dark pixels
 // after a 3x3 erosion. This is used as a supporting cue, never as the only cue.
 const lines=Array.isArray(data&&data.lines)?data.lines:[];
 const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
 const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
 if(!ctx||!w||!h)return [];
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const c=canvas.getContext('2d',{willReadFrequently:true});c.drawImage(image,0,0);
 const pixels=c.getImageData(0,0,w,h).data;
 const scores=[];let textIndex=0;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];if(!cleanOCRLine(line&&line.text))continue;
  const currentTextIndex=textIndex++;
  const b=line&&line.bbox;if(!b)continue;
  const x0=Math.max(0,Math.floor(b.x0)),x1=Math.min(w,Math.ceil(b.x1));
  const y0=Math.max(0,Math.floor(b.y0)),y1=Math.min(h,Math.ceil(b.y1));
  if(x1-x0<5||y1-y0<5)continue;
  const mask=new Uint8Array((x1-x0)*(y1-y0));let ink=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const k=(y*w+x)*4,gray=.299*pixels[k]+.587*pixels[k+1]+.114*pixels[k+2];
   if(gray<150){mask[(y-y0)*(x1-x0)+(x-x0)]=1;ink++;}
  }
  if(ink<12)continue;
  let survived=0,ww=x1-x0,hh=y1-y0;
  for(let y=1;y<hh-1;y++)for(let x=1;x<ww-1;x++){
   const q=y*ww+x;if(!mask[q])continue;
   if(mask[q-ww-1]&&mask[q-ww]&&mask[q-ww+1]&&mask[q-1]&&mask[q+1]&&mask[q+ww-1]&&mask[q+ww]&&mask[q+ww+1])survived++;
  }
  scores.push({index:currentTextIndex,score:survived/ink});
 }
 if(scores.length<3)return [];
 const sorted=scores.map(x=>x.score).sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)];
 return scores.filter(x=>x.score>=Math.max(.22,median+.075)).map(x=>x.index);
}

async function recognize(files, options){
 options=options||{};
 files=Array.from(files||[]);
 if(!files.length)throw new Error('Najprv odfoť alebo vyber fotografie skenera.');
 const onProgress=typeof options.onProgress==='function'?options.onProgress:function(){};
 const T=await loadTesseract();
 const worker=await T.createWorker('slk+eng',1,{
  workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@v5.0.0/dist/worker.min.js',
  corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.0.0',
  langPath:'https://tessdata.projectnaptha.com/4.0.0',
  logger:m=>onProgress(m),
  cacheMethod:'refresh',
  workerBlobURL:true
 });
 const all=[],pageBoldHints=[];
 try{
  // The TOPTRANS scanner is a fixed, text-heavy screen; PSM 6 keeps
  // each card's lines in reading order more reliably than auto layout.
  if(typeof worker.setParameters==='function')await worker.setParameters({tessedit_pageseg_mode:'6'});
  for(let i=0;i<files.length;i++){
   global.__ocrPage=i+1;
   onProgress({status:'Rozpoznávam celú stranu '+(i+1)+'/'+files.length+'…'});
   const img=await loadOCRImage(files[i]);
   onProgress({status:'Pripravujem fotografiu '+(i+1)+'/'+files.length+' (orez a zvýraznenie textu)…'});
   const prepared=preprocessOCRImage(img);
   const variants=[prepared,makeThresholdVariant(prepared)];
   let bestResult=null,bestHints=[],bestScore=-Infinity;
   for(let v=0;v<variants.length;v++){
    onProgress({status:'Rozpoznávam fotografiu '+(i+1)+'/'+files.length+' – priechod '+(v+1)+'/2…'});
    const candidate=await worker.recognize(variants[v]);
    const candidateLines=(candidate.data.lines||[]).map(l=>cleanOCRLine(l.text)).filter(Boolean);
    const candidateText=candidateLines.join('\n');
    const candidateHints=detectBoldLineIndexes(candidate.data,variants[v]);
    const candidateRows=parseToptransOCR('### STRANA '+(i+1)+' ###\n'+candidateText,[candidateHints]);
    const confidence=Number(candidate.data.confidence)||0;
    const score=confidence+(Math.min(candidateRows.length,24)*1.8)+(Math.min(candidateLines.length,60)*0.08);
    if(score>bestScore){bestScore=score;bestResult=candidate;bestHints=candidateHints;}
   }
   const lines=(bestResult.data.lines||[]).map(l=>({text:cleanOCRLine(l.text),y:l.bbox?l.bbox.y0:0})).filter(l=>l.text).sort((a,b)=>a.y-b.y);
   all.push('### STRANA '+(i+1)+' ###\n'+lines.map(l=>l.text).join('\n'));
   // Store indexes against the final selected OCR line order for page parsing.
   pageBoldHints[i]=bestHints;
  }
 }finally{
  await worker.terminate();
 }
 return {text:all.join('\n\n'),rows:parseToptransOCR(all.join('\n\n'),pageBoldHints)};
}
function toCanonicalRows(rows){
 return (rows||[]).map(row=>({
  name:String(row.name||'').trim(),
  address:String(row.address||'').trim(),
  addressStatus:row.addressStatus==='ok'?'ok':'check'
 })).filter(row=>row.name||row.address);
}
global.ToptransOCR={
 version:'0.4.3', contractVersion:'1.0', source:'TOPTRANS',
 recognize:recognize,
 parse:parseToptransOCR,
 parseRecords:function(text){return toCanonicalRows(parseToptransOCR(text));},
 cleanLine:cleanOCRLine
};
})(window);
