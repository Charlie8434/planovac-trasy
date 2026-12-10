/* TOPTRANS OCR module extracted from Plánovač trás 2.1.16.
   Recognition and parsing logic intentionally preserved in this separation step.
   Dependencies used by the parser (uid, cleanAddress, correctKnownLocalityOCR)
   remain provided by the main application. */
(function(global){
'use strict';
async function loadTesseract(){
 if(window.Tesseract)return window.Tesseract;
 const sources=[
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
  'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
 ];
 let lastError=null;
 for(const url of sources){
  try{
   await new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.src=url;sc.async=true;
    sc.onload=resolve;
    sc.onerror=()=>{sc.remove();reject(new Error('Nepodarilo sa načítať skript: '+url))};
    document.head.appendChild(sc);
   });
   if(window.Tesseract)return window.Tesseract;
  }catch(e){lastError=e;console.warn('OCR zdroj zlyhal:',url,e)}
 }
 throw new Error('OCR knižnica sa nedá načítať z dostupných zdrojov. '+(lastError?lastError.message:''));
}
function cleanOCRLine(value){
 let s=String(value||'').normalize('NFKC').replace(/\s+/g,' ').trim();
 // Remove common OCR artifacts around text, including tilde-like marks and
 // stray control/icon characters, without stripping normal address punctuation.
 s=s.replace(/[~〜～^`´¨˙·•▪■□◆◇※©®™]+/g,' ');
 s=s.replace(/^[^A-Za-z0-9À-ž]+/u,'').replace(/[^A-Za-z0-9À-ž.,:/()\-+&'’"№\s]+$/u,'');
 s=s.replace(/[ \t]+([,.:])/g,'$1').replace(/([,.:]){2,}/g,'$1');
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
function parseToptransOCR(raw){
 const source=String(raw||'');
 // Each selected photo is an independent OCR input. A customer heading at the
 // bottom of one photo must never borrow an address from the next photo.
 const pageMarker=/^###\s*STRANA\s+\d+\s*###\s*$/im;
 if(pageMarker.test(source)){
  const chunks=source.split(/(?=^###\s*STRANA\s+\d+\s*###\s*$)/im);
  const combined=[],seen=new Set();
  for(const chunk of chunks){
   if(!/^###\s*STRANA\s+\d+\s*###/im.test(chunk))continue;
   const pageRows=parseToptransOCRPage(chunk.replace(/^###\s*STRANA\s+\d+\s*###\s*/im,''));
   for(const row of pageRows){
    const key=(row.name+'|'+row.address).toLocaleLowerCase('sk').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
    if(!seen.has(key)){seen.add(key);combined.push(row);}
   }
  }
  return combined;
 }
 return parseToptransOCRPage(source);
}
function parseToptransOCRPage(raw){
 const lines=String(raw||'').split(/\r?\n/).map(s=>cleanOCRLine(s.replace(/[|]/g,' '))).filter(Boolean);
 const rows=[],seen=new Set();
 const isPL=s=>/po[cč]et\s*pl\s*[:：]?\s*\d*/i.test(s);
 const plValue=s=>{const m=/po[cč]et\s*pl\s*[:：]?\s*(\d+)/i.exec(s);return m?m[1]:'1'};
 const isCOD=s=>/dobierk(?:y|a)?\s*[:：]?\s*(?:áno|ano|nie|yes|no)\b/i.test(s);
 const codValue=s=>{const m=/dobierk(?:y|a)?\s*[:：]?\s*(áno|ano|nie|yes|no)\b/i.exec(s);return m?(/^(?:áno|ano|yes)$/i.test(m[1])):null};
 const isEnd=s=>isPL(s)&&isCOD(s);
 const isBlank=s=>/^[,.;:\s\-–—]+$/.test(s);
 const isNoise=s=>/^(?:###\s*STRANA|strana\b|zoradi[tť]\s+pod[lľ]a|na\s+cest[eé]|sk[eé]novat|uzavrie[tť]|vytvoren[aá]|rs\d+|\d+\s+rs\d+|[\d:]+\s+\d{1,2}\.\d{1,2}\.\d{4}|\/\s*\d+\s*\/\s*\d+\s*\/\s*\d+)/i.test(s)
  || /rs\d{6,}/i.test(s)
  || (/\b\d{1,2}\.\d{1,2}\.\d{4}\b/.test(s)&&/(?:vytvoren|created|rs\d+)/i.test(s))
  || /^(?:[A-Z0-9]{1,3}\s+){2,}[A-Z0-9]{1,3}$/i.test(s)
  || /^[^a-zá-ž]*$/i.test(s)
  // OCR can turn scanner footer/date text into a fake customer heading.
  || /(?:vytvoren[aá]|created|28\.\s*11\.\s*2026|\d{1,2}\.\d{1,2}\.\d{4})/i.test(s)
  || /^\s*\d+\s*\/\s*\d+\s*\/\s*\d+\s*(?:\([^)]*\))?\s*$/i.test(s);
 const isCorruptCustomerName=s=>{
  const v=String(s||'').trim();
  if(/[\\\\|{}<>]/.test(v))return true;
  const tokens=v.split(/\s+/).filter(Boolean);
  // A string made mostly of one/two-letter OCR fragments is almost never a
  // customer/company name, but normal short names and company suffixes pass.
  const short=tokens.filter(t=>t.replace(/[^A-Za-zÀ-ž]/g,'').length<=2).length;
  if(tokens.length>=5&&short/tokens.length>=0.6&&!/(?:s\.?\s*r\.?\s*o\.?|a\.?\s*s\.?|spol\.?)/i.test(v))return true;
  return false;
 };
 const isAddress=s=>!startRe.test(s)&&/(?:doln[yý]\s*k[uú]b[ií]n|turany|veli[cč]n[aá]|va[nň]ovsk[aá]|aleja|slobody|ul(?:ica)?\.?\s|n[aá]m(?:estie)?\.?\s|cesta|are[aá]l|pd\s|priemyseln|obec|oravsk[aá]\s+poruba|p[aá]rnica|z[aá]zriv[aá]|v[yý]sn[yý]\s*k[uú]b[ií]n|(?:^|[\s,])[0-9]{1,5}(?:\/[0-9]+)?\b)/i.test(s);
 const startRe=/^(.*?)\s*[\[\(]?\s*\d+\s*\/\s*\d+(?:\s*\/\s*\d+)?\s*[\]\)]?\s*$/;
 const starts=[];
 const usedIndexes=new Set();
 // Strong starts: customer row with the scanner's parcel summary x/y/z.
 for(let i=0;i<lines.length;i++){
  const m=startRe.exec(lines[i]);
  if(!m)continue;
  const candidate=cleanOCRLine(m[1].replace(/^[«‹<c]+/i,'').replace(/[»›>]+$/,'').replace(/[\/\s]+$/,'').trim());
  if(candidate.length>=3&&!isNoise(candidate)&&!isCorruptCustomerName(candidate)&&!isAddress(candidate)&&!/^(?:zoradiť|počet|dobierky|na ceste)/i.test(candidate)){
   starts.push({index:i,name:candidate,strong:true});usedIndexes.add(i);
  }
 }
 // Fallback starts: OCR sometimes drops the x/y/z summary entirely. Accept a
 // plausible customer/name line only if a following address and COD marker are
 // present before the next known strong start. This keeps headers/contacts out.
 const nameLike=s=>{
  if(!s||s.length<3||s.length>90||isNoise(s)||isCorruptCustomerName(s)||isBlank(s)||isAddress(s)||isPL(s)||isCOD(s))return false;
  if(/^(?:po[cč]et|dobierk|zoradi[tť]|sk[eé]novat|uzavrie[tť]|strana|rs\d+)/i.test(s))return false;
  if(/[,;:]\s*$/.test(s))return false;
  if(!/[A-Za-zÀ-ž]{2}/u.test(s))return false;
  // Avoid common contact/address fragments; customer names commonly have at
  // least two words or a company suffix, while single fragments are weak.
  return /\s/.test(s)||/(?:s\.?r\.?o\.?|a\.?s\.?|spol\.?)/i.test(s);
 };
 for(let i=0;i<lines.length;i++){
  if(usedIndexes.has(i))continue;
  const candidate=cleanOCRLine(lines[i]);
  if(!nameLike(candidate))continue;
  const nextStrong=starts.filter(x=>x.index>i).reduce((m,x)=>Math.min(m,x.index),lines.length);
  let addressAt=-1,codAt=-1;
  for(let j=i+1;j<Math.min(nextStrong,i+7);j++){
   if(addressAt<0&&isAddress(lines[j]))addressAt=j;
   if(isCOD(lines[j]))codAt=j;
   if(addressAt>=0&&codAt>=0)break;
  }
  if(addressAt>=0&&codAt>addressAt){
   // A customer line is normally immediately before contact/address. Avoid
   // promoting a contact line if an earlier plausible name exists nearby.
   let earlierName=false;
   for(let k=Math.max(0,i-3);k<i;k++){
    if(usedIndexes.has(k)||!nameLike(lines[k]))continue;
    if(lines.slice(k+1,i).some(x=>isAddress(x)||isCOD(x)))continue;
    earlierName=true;break;
   }
   if(!earlierName){starts.push({index:i,name:candidate,strong:false});usedIndexes.add(i);}
  }
 }
 starts.sort((a,b)=>a.index-b.index);
 // If OCR generated a weak start inside a strong customer's block, discard it.
 const filteredStarts=starts.filter((st,idx)=>{
  if(st.strong)return true;
  const prev=starts.slice(0,idx).reverse().find(x=>x.strong);
  if(!prev)return true;
  const between=lines.slice(prev.index+1,st.index);
  return between.some(x=>isCOD(x)||isPL(x));
 });
 for(let si=0;si<filteredStarts.length;si++){
  const cur=filteredStarts[si],next=filteredStarts[si+1];
  const stop=next?next.index:lines.length;
  const block=lines.slice(cur.index+1,stop);
  // Find the address first, then accept a COD marker even if OCR lost the
  // package count or split the PL and COD labels into separate lines.
  const content=block.filter(s=>!isNoise(s)&&!isBlank(s)&&!isPL(s)&&!isCOD(s));
  const addrIdx=content.findIndex(isAddress);
  if(addrIdx<0)continue;
  let codLine='',codAt=-1;
  for(let j=0;j<block.length;j++){
   if(isCOD(block[j])){codLine=block[j];codAt=j;break;}
   if(/dobierk/i.test(block[j])){
    const nearby=block.slice(j,j+3).find(isCOD);
    if(nearby){codLine=nearby;codAt=block.indexOf(nearby,j);break;}
   }
  }
  if(codAt<0&&!cur.strong)continue;
  const cod=codAt<0?false:codValue(codLine);
  if(cod===null&&!cur.strong)continue;
  let addressParts=[content[addrIdx]];
  for(let k=addrIdx+1;k<content.length&&addressParts.length<3;k++){
   // Once the address already contains a numeric house/building number,
   // do not absorb following OCR noise that happens to contain digits.
   if(/[0-9]{1,5}(?:\/[0-9]+)?/.test(addressParts[addressParts.length-1]))break;
   if(isAddress(content[k]))addressParts.push(content[k]);
   else if(addressParts.length&&/[0-9]/.test(addressParts[addressParts.length-1]))break;
  }
  const address=correctKnownLocalityOCR(cleanAddress(cleanOCRLine(addressParts.join(' '))));
  if(!address)continue;
  const beforeAddress=content.slice(0,addrIdx);
  const isLowerNameContinuation=s=>!!s&&s===s.toLocaleLowerCase('sk')&&!s.includes(',')&&!isPL(s)&&!isCOD(s)&&!isAddress(s)&&s.length<65;
  let name=cleanOCRLine(cur.name.replace(/\s*[\[\(]?\s*\d+\s*\/\s*\d+(?:\s*\/\s*\d+)?\s*[\]\)]?\s*$/,'').replace(/\s+/g,' ').trim());
  if(cur.strong){
   let continuationCount=0;
   for(const s of block){
    if(continuationCount>=2)break;
    if(s===cur.name)continue;
    if(isNoise(s)||isBlank(s)||isPL(s)||isCOD(s)||isAddress(s))break;
    if(isLowerNameContinuation(s)){
     name=cleanOCRLine(name+' '+s);
     continuationCount++;
    }else break;
   }
  }
  const contactLine=beforeAddress.find(s=>!isAddress(s)&&!isLowerNameContinuation(s)&&/[a-zá-ž]{3,}/i.test(s)&&s.length<70);
  const contact=contactLine||'';
  if(!name||isAddress(name)||isNoise(name)||isCorruptCustomerName(name))continue;
  // Reject scanner footer/date text misread as an address, without requiring
  // a particular town or street (courier routes may contain any locality).
  if(/\b\d{1,2}\.\s*\d{1,2}\.\s*\d{4}\b/.test(address)
     || /^\s*\d+\s*\/\s*\d+\s*\/\s*\d+\b/.test(address)
     || /(?:vytvoren[aá]|created|\bso\b\s*$)/i.test(address))continue;
  const key=(name+'|'+address).toLocaleLowerCase('sk').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  if(seen.has(key))continue;seen.add(key);
  const packageLine=block.find(isPL)||'';
  rows.push({id:uid(),name,address,packages:plValue(packageLine),hasCod:!!cod,type:'dorucenie',done:false,retry:false,contact});
 }
 return rows;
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
 const all=[];
 try{
  for(let i=0;i<files.length;i++){
   global.__ocrPage=i+1;
   onProgress({status:'Rozpoznávam celú stranu '+(i+1)+'/'+files.length+'…'});
   const img=await loadOCRImage(files[i]);
   onProgress({status:'Pripravujem fotografiu '+(i+1)+'/'+files.length+' (orez a zvýraznenie textu)…'});
   const prepared=preprocessOCRImage(img);
   const result=await worker.recognize(prepared);
   const lines=(result.data.lines||[]).map(l=>({text:cleanOCRLine(l.text),y:l.bbox?l.bbox.y0:0})).filter(l=>l.text).sort((a,b)=>a.y-b.y);
   all.push('### STRANA '+(i+1)+' ###\n'+lines.map(l=>l.text).join('\n'));
  }
 }finally{
  await worker.terminate();
 }
 return {text:all.join('\n\n'),rows:parseToptransOCR(all.join('\n\n'))};
}
global.ToptransOCR={
 recognize:recognize,
 parse:parseToptransOCR,
 cleanLine:cleanOCRLine
};
})(window);
