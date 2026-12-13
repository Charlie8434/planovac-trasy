/* TOPTRANS OCR module – version 0.4.7
 * Extracted from Plánovač trás 2.1.16; parser update: resilient heading fallback and fixed customer-card row parsing.
   TOPTRANS parser update: strict bold-heading + fixed-row address extraction.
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
      normaliseDuplicateKey(x.address,'address')===normaliseDuplicateKey(row.address,'address')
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
   const sameAddressNameNoise=null; // only exact customer-name + address duplicates are merged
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
 // TOPTRANS cards have a fixed visual structure:
 // 1) bold customer heading, 2) irrelevant recipient/contact line,
 // 3) address, 4) optional address continuation. PL/COD and other
 // scanner metadata are never part of a customer record.
 const lines=String(raw||'').split(/\r?\n/).map(rawLine=>{const cleaned=cleanOCRLine(rawLine);return cleaned||(/^\s*[,，;:]+\s*$/.test(rawLine)?',':'');});
 const boldLines=new Set(Array.isArray(boldLineIndexes)?boldLineIndexes:[]);
 const counterRe=/\s*[\[\(]?\s*(?:\d+\s*\/\s*\d+\s*\/\s*\d+|\/\s*\d+\s*\/\s*\d+|\d+\s*\/\s*\d+)\s*[\]\)]?\s*$/;
 const isLogistics=s=>/^(?:po[cč]et\s*pl|dobierk|sk[eé]novat|uzavrie[tť]|zoradi[tť]\s+pod[lľ]a|na\s+cest[eé]|vytvoren[aá]|rs\d+)/i.test(s)
  || /\b(?:po[cč]et\s*pl|dobierk(?:y|a)?\s*[:：]?\s*(?:áno|ano|nie|yes|no))\b/i.test(s)
  || /^\d{1,2}:\d{2}\b/.test(s)
  || /^\d+\s*\/\s*\d+\s*\/\s*\d+\s*(?:\([^)]*\))?$/i.test(s)
  || /\bRS\d{6,}\b/i.test(s)
  || /\b\d{1,2}\.\d{1,2}\.\d{4}\b/.test(s);
 const isLikelyContactLine=s=>{
  if(!s)return false;
  // Scanner's second row is a contact/recipient line. Common OCR form is
  // "Jurigová), Ivana" (sometimes followed by a detached badge digit).
  // Such person-name rows must never be accepted as an address or continuation.
  const t=String(s).replace(/[)\]]/g,'').replace(/\s+\d{1,2}$/,'').trim();
  const personComma=/^[A-ZÀ-Ž][A-Za-zÀ-ž'’.-]{1,30}\s*,\s*[A-ZÀ-Ž][A-Za-zÀ-ž'’.-]{1,30}$/u.test(t);
  const hasAddressSignal=/\d{1,2}\s*\/\s*\d|\b(?:ul(?:ica)?|n[aá]bre[zž]ie|priemyseln[aá]|dru[zž]stevn[aá]|[aá]lej[aá]|[sš]t[uú]ra|m\.?r\.?\s*\.?[sš]tef[aá]nika)\b/i.test(t);
  return personComma&&!hasAddressSignal;
 };
 const isAddressLine=s=>{
  if(!s||isLogistics(s))return false;
  // The scanner's third row is the address row by layout. A locality pair
  // such as "Žaškov, Tepeľ" can look like a person-name pair to a generic
  // contact detector, so do not reject it on that basis here. The contact
  // row is already excluded structurally as row two.
  return s.includes(',') && /[A-Za-zÀ-ž]/u.test(s);
 };
 const isAddressLead=s=>!!s&&!isLogistics(s)&&!isLikelyContactLine(s)&&s.includes(',')&&!/\d/.test(s)&&
   /(?:doln[yý]\s*k[uú]b[ií]n|oravsk[aá]\s+poruba|medzibrodie|v[yý]sn[yý]\s*k[uú]b[ií]n|p[aá]rnica|terchov[aá]|z[aá]zriv[aá]|veli[cč]n[aá]|istebn[eé]|pribi[sš])/i.test(s.split(',')[0]);
 const isNoise=s=>!s||isLogistics(s)||/^###\s*STRANA|^strana\b|^zoradi[tť]\s+pod[lľ]a/i.test(s)||/^[^A-Za-zÀ-ž0-9]*$/u.test(s);
 const starts=[];
 const addStart=i=>{
  if(i<0||i>=lines.length)return;
  const candidate=lines[i];
  if(isNoise(candidate)||candidate.length<2||candidate.length>110)return;
  const name=cleanToptransName(candidate.replace(counterRe,'').replace(/[\/\s]+$/,'').trim());
  if(name.length>=2&&!isNoise(name)&&!/^[0-9]/.test(name)&&!starts.some(x=>x.index===i))starts.push({index:i,name});
 };
 // Prefer visual bold-line hints. If the detector returns no usable lines,
 // recover headings from the delivery-counter suffix. Contact rows do not
 // carry these counters and therefore cannot become headings by this fallback.
 for(const i of boldLines)addStart(i);
 if(!starts.length){
  for(let i=0;i<lines.length;i++){
   const line=lines[i];
   const corporateHeading=/(?:s\.?\s*r\.?\s*o\.?|a\.?\s*s\.?|hagard|dalno\s+trade|team\s+industries|cehatex|kobit|krauss|maffei|sanovo|univenta)/i.test(line);
   if(counterRe.test(line)&&(!line.includes(',')||corporateHeading))addStart(i);
  }
 }
 starts.sort((a,b)=>a.index-b.index);
 const rows=[];
 for(let si=0;si<starts.length;si++){
  const current=starts[si],nextStart=starts[si+1]?starts[si+1].index:lines.length;
  // The second row is deliberately skipped, regardless of its contents.
  // The third row is the only primary address row.
  const addressIndex=current.index+2;
  if(addressIndex>=nextStart||addressIndex>=lines.length){
   // A heading without its own third-row address is not an importable stop.
   continue;
  }
  let first=lines[addressIndex];
  let addressParts=[];
  if(isAddressLine(first)||isAddressLead(first))addressParts.push(first);
  // Optional fourth row: append only a plausible address continuation.
  const continuationIndex=current.index+3;
  if(addressParts.length&&continuationIndex<nextStart&&continuationIndex<lines.length){
   const fourth=lines[continuationIndex];
   if(!isLogistics(fourth)&&!isLikelyContactLine(fourth)&&
      (isAddressLine(fourth)||/^\d{1,5}[A-Za-z]?$/.test(fourth)||
       (isAddressLead(first)&&/\d/.test(fourth)))){
    addressParts.push(fourth);
   }
  }
  if(!addressParts.length){
   // A heading without its own third-row address is not an importable stop.
   continue;
  }
  let address=cleanAddressOCR(addressParts.join(' '));
  try{if(typeof cleanAddress==='function')address=cleanAddress(address)||address;}catch(e){}
  address=cleanAddressOCR(address);
  try{if(typeof correctKnownLocalityOCR==='function')address=correctKnownLocalityOCR(address)||address;}catch(e){}
  address=cleanAddressOCR(address);
  if(!current.name||!address||isNoise(current.name)||isNoise(address)){
   // A heading without its own third-row address is not an importable stop.
   continue;
  }
  const addressHasHouseNumber=/\b\d+[a-zA-Z]?(?:\/\d+[a-zA-Z]?)?\s*[.,;:)]*\s*$/.test(address);
  rows.push({id:typeof uid==='function'?uid():('tt-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8)),
   name:current.name,address,packages:'',hasCod:false,type:'dorucenie',done:false,retry:false,contact:'',
   addressStatus:addressHasHouseNumber?'ok':'check',needsAddressCheck:!addressHasHouseNumber});
 }
 // Merge only exact name + address duplicates. Same-name stops with different
 // addresses (e.g. DALNO TRADE) remain separate.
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
 const scores=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const rawLine=String(line&&line.text||'');
  // Keep the original Tesseract line index. The parser deliberately preserves
  // the scanner's comma-only contact row as an empty-row placeholder; skipping
  // it here shifts every later bold-heading index and can attach HAGARD to the
  // preceding customer's address.
  if(!cleanOCRLine(rawLine)&&!/^\s*[,，;:]+\s*$/.test(rawLine))continue;
  const currentTextIndex=i;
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
    const candidateLines=(candidate.data.lines||[]).map(l=>{const t=cleanOCRLine(l.text);return t||(/^\s*[,，;:]+\s*$/.test(String(l.text||''))?',':'');});
    const candidateText=candidateLines.join('\n');
    const candidateHints=detectBoldLineIndexes(candidate.data,variants[v]);
    const candidateRows=parseToptransOCR('### STRANA '+(i+1)+' ###\n'+candidateText,[candidateHints]);
    const confidence=Number(candidate.data.confidence)||0;
    const score=confidence+(Math.min(candidateRows.length,24)*1.8)+(Math.min(candidateLines.length,60)*0.08);
    if(score>bestScore){bestScore=score;bestResult=candidate;bestHints=candidateHints;}
   }
   const lines=(bestResult.data.lines||[]).map(l=>{const t=cleanOCRLine(l.text);return {text:t||(/^\s*[,，;:]+\s*$/.test(String(l.text||''))?',':'') ,y:l.bbox?l.bbox.y0:0};}).sort((a,b)=>a.y-b.y);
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
 })).filter(row=>row.name&&row.address);
}
global.ToptransOCR={
 version:'0.4.7', contractVersion:'1.0', source:'TOPTRANS',
 recognize:recognize,
 parse:parseToptransOCR,
 parseRecords:function(text){return toCanonicalRows(parseToptransOCR(text));},
 cleanLine:cleanOCRLine
};
})(window);
